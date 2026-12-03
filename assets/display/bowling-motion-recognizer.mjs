const clamp = (value, minimum, maximum) =>
  Math.min(maximum, Math.max(minimum, value));

function normalizeQuaternion(value) {
  if (!value || ![value.x, value.y, value.z, value.w].every(Number.isFinite)) {
    return null;
  }
  const length = Math.hypot(value.x, value.y, value.z, value.w);
  if (length < 1e-6) return null;
  return {
    x: value.x / length,
    y: value.y / length,
    z: value.z / length,
    w: value.w / length,
  };
}

function multiply(a, b) {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));

// Aim is held inside these bands, so hand tremor and sensor noise do not move a steady aim.
const AIM_BAND_X = 0.012, AIM_BAND_ANGLE = 0.0015;
// Arming locks the aim from this long before the tap, so the tap's own jolt is not part of it.
const LOCK_BEFORE_NS = 150e6;
// What counts as a real bowling swing rather than a twitch, a tap or a jiggle. The phone must turn
// through a real arc (net rotation away from where the swing began, so shaking back and forth does
// not add up), reach a real swing speed, and keep moving long enough. A pause shorter than
// SWING_QUIET_MS (the top of a backswing) does not split a swing in two.
const SWING_MIN_ARC_RAD = 0.9;       // about 50 degrees
const SWING_MIN_PEAK_RAD_S = 2.5;    // a gentle arm swing; a wrist twitch stays well below
const SWING_MIN_MS = 150;
const SWING_QUIET_MS = 150;
const SWING_MAX_MS = 2500;

function relativeAngles(reference, current) {
  if (!reference || !current) return {yaw: 0, pitch: 0, roll: 0};
  const relative = multiply(
    {x: -reference.x, y: -reference.y, z: -reference.z, w: reference.w},
    current,
  );
  const {x, y, z, w} = relative;
  return {
    yaw: Math.atan2(2 * (w * y + x * z), 1 - 2 * (y * y + z * z)),
    pitch: Math.asin(clamp(2 * (w * x - z * y), -1, 1)),
    roll: Math.atan2(2 * (w * z + x * y), 1 - 2 * (x * x + z * z)),
  };
}

/// Short-window, game-specific swing estimator. It reports relative aim and a
/// calibrated gameplay estimate; it does not estimate absolute hand position.
export class BowlingMotionRecognizer {
  constructor() {
    this.calibrated = false;
    this.armed = false;
    this.bias = {x: 0, y: 0, z: 0};
    this.noiseRms = 0;
    this.threshold = 1.1;
    this.referenceOrientation = null;
    this.latestOrientation = null;
    this.handedness = 'right';
    this._calibration = null;
    this._lastGyroTimestampNs = null;
    this._candidateStartNs = null;
    this._candidateSamples = 0;
    this._gesture = null;
    this.lastSpeed = 0;
    /// Position and direction frozen while armed: the swing then only sets power (and hook).
    this.locked = null;
    /// Why the last arm ended: 'thrown' or 'cancel'. Nothing else unlocks the aim.
    this.lastDisarmReason = null;
    /// Movements that were not a swing while armed: 'small' (too little arc), 'gentle' (too slow)
    /// or 'long' (kept moving). [rejections] counts them so a page can react to each one.
    this.lastRejection = null;
    this.rejections = 0;
    this._latestGyroNs = null;
    this._clearAim();
  }

  _clearAim() {
    this._drift = {yaw: 0, pitch: 0, roll: 0};
    this._previousOrientation = null;
    this._shown = {x: 0, angle: 0};
    this._aimHistory = [];
  }

  /// Below this gyro speed (rad/s) the phone counts as still. Orientation changes while still are
  /// sensor drift: the game rotation vector has no compass, so its heading slowly wanders.
  _stillSpeed() {
    return Math.max(0.03, this.noiseRms * 4);
  }

  _minPeak() {
    return Math.max(SWING_MIN_PEAK_RAD_S, this.threshold * 1.12);
  }

  setHandedness(value) {
    this.handedness = value === 'left' ? 'left' : 'right';
  }

  beginCalibration() {
    this.calibrated = false;
    this.armed = false;
    this._gesture = null;
    this._lastGyroTimestampNs = null;
    this._candidateStartNs = null;
    this._candidateSamples = 0;
    this.referenceOrientation = null;
    this._clearAim();
    this._calibration = {gyro: [], orientations: []};
  }

  finishCalibration() {
    const calibration = this._calibration;
    this._calibration = null;
    if (!calibration || calibration.gyro.length < 20) return false;
    const means = {x: 0, y: 0, z: 0};
    for (const sample of calibration.gyro) {
      means.x += sample.x;
      means.y += sample.y;
      means.z += sample.z;
    }
    means.x /= calibration.gyro.length;
    means.y /= calibration.gyro.length;
    means.z /= calibration.gyro.length;
    let variance = 0;
    for (const sample of calibration.gyro) {
      variance += (sample.x - means.x) ** 2;
      variance += (sample.y - means.y) ** 2;
      variance += (sample.z - means.z) ** 2;
    }
    this.noiseRms = Math.sqrt(variance / (calibration.gyro.length * 3));
    if (!Number.isFinite(this.noiseRms) || this.noiseRms > 1.5) return false;
    this.bias = means;
    this.threshold = clamp(Math.max(1.1, this.noiseRms * 6), 1.1, 2.6);
    this.referenceOrientation = this._averageOrientation(
      calibration.orientations,
    );
    this.calibrated = true;
    return true;
  }

  arm() {
    if (!this.calibrated) return false;
    const lock = this._latestGyroNs == null ? this.aim() : this._aimBefore(this._latestGyroNs - LOCK_BEFORE_NS);
    this.locked = {x: lock.x, angle: lock.angle};
    this.armed = true;
    this._gesture = null;
    this._lastGyroTimestampNs = null;
    this._candidateStartNs = null;
    this._candidateSamples = 0;
    return true;
  }

  disarm(reason = 'cancel') {
    if (this.armed) this.lastDisarmReason = reason;
    this.armed = false;
    this.locked = null;
    this._gesture = null;
    this._candidateStartNs = null;
    this._candidateSamples = 0;
  }

  /// Orientation relative to the calibrated hold, without the drift gathered while still.
  tilt() {
    const r = relativeAngles(this.referenceOrientation, this.latestOrientation);
    const drift = this._drift;
    return {
      yaw: wrap(r.yaw - drift.yaw),
      pitch: wrap(r.pitch - drift.pitch),
      roll: wrap(r.roll - drift.roll),
    };
  }

  aim() {
    if (this.armed && this.locked) {
      return {x: this.locked.x, angle: this.locked.angle, power: 0.72, spin: 0};
    }
    const {yaw, pitch} = this.tilt();
    const handedness = this.handedness === 'left' ? -1 : 1;
    const x = clamp(yaw * handedness * (0.43 / 0.65), -0.43, 0.43);
    const angle = clamp(pitch * 0.11, -0.065, 0.065);
    const shown = this._shown;
    shown.x = clamp(shown.x, x - AIM_BAND_X, x + AIM_BAND_X);
    shown.angle = clamp(shown.angle, angle - AIM_BAND_ANGLE, angle + AIM_BAND_ANGLE);
    return {x: shown.x, angle: shown.angle, power: 0.72, spin: 0};
  }

  /// What the screen draws so players can see detection working: tilt (rad), armed, and swing
  /// strength where 1 is the swing threshold.
  telemetry() {
    return {
      ...this.tilt(),
      armed: this.armed ? 1 : 0,
      energy: this.calibrated ? clamp(this.lastSpeed / this._minPeak(), 0, 3) : 0,
    };
  }

  _aimBefore(timestampNs) {
    let pick = this._aimHistory[0];
    for (const entry of this._aimHistory) {
      if (entry.t > timestampNs) break;
      pick = entry;
    }
    return pick ?? this.aim();
  }

  addSample(sample) {
    if (!sample || typeof sample.sensor !== 'string') return null;
    if (sample.sensor === 'orientation') {
      const orientation = normalizeQuaternion(sample);
      if (!orientation) return null;
      if (this.calibrated && this._previousOrientation &&
          this.lastSpeed < this._stillSpeed()) {
        const step = relativeAngles(this._previousOrientation, orientation);
        this._drift.yaw += step.yaw;
        this._drift.pitch += step.pitch;
        this._drift.roll += step.roll;
      }
      this._previousOrientation = orientation;
      this.latestOrientation = orientation;
      if (this._calibration) {
        this._calibration.orientations.push(orientation);
      }
      return null;
    }
    if (sample.sensor !== 'gyroscope') return null;
    if (![sample.x, sample.y, sample.z, sample.timestampNs].every(Number.isFinite)) {
      return null;
    }
    if (sample.queueAgeUs > 100000) {
      this._resetDetection();
      return null;
    }
    if (this._calibration) {
      this._calibration.gyro.push({x: sample.x, y: sample.y, z: sample.z});
      return null;
    }
    this._latestGyroNs = sample.timestampNs;
    if (this.calibrated) {
      this.lastSpeed = Math.hypot(
        sample.x - this.bias.x,
        sample.y - this.bias.y,
        sample.z - this.bias.z,
      );
      if (!this._gesture) {
        const aim = this.aim();
        this._aimHistory.push({t: sample.timestampNs, x: aim.x, angle: aim.angle});
        while (this._aimHistory.length > 1 &&
            this._aimHistory[0].t < sample.timestampNs - 1e9) {
          this._aimHistory.shift();
        }
      }
    }
    if (!this.calibrated || !this.armed) return null;

    const timestampNs = sample.timestampNs;
    const elapsedSeconds = this._lastGyroTimestampNs == null
      ? 0.01
      : (timestampNs - this._lastGyroTimestampNs) / 1e9;
    this._lastGyroTimestampNs = timestampNs;
    if (!(elapsedSeconds > 0) || elapsedSeconds > 0.12) {
      this._resetDetection();
      this._lastGyroTimestampNs = timestampNs;
      return null;
    }
    const gyro = {
      x: sample.x - this.bias.x,
      y: sample.y - this.bias.y,
      z: sample.z - this.bias.z,
    };
    const speed = Math.hypot(gyro.x, gyro.y, gyro.z);
    if (!this._gesture) {
      if (speed < this.threshold) {
        this._candidateStartNs = null;
        this._candidateSamples = 0;
        return null;
      }
      this._candidateStartNs ??= timestampNs;
      this._candidateSamples++;
      if (this._candidateSamples < 2) return null;
      this._gesture = {
        startNs: this._candidateStartNs,
        lastNs: timestampNs,
        lastMovingNs: timestampNs,
        peakSpeed: speed,
        peakVector: gyro,
        integralX: 0,
        integralY: 0,
        integralZ: 0,
        arc: 0,
      };
      this._candidateStartNs = null;
      this._candidateSamples = 0;
      return null;
    }

    const gesture = this._gesture;
    const dt = clamp((timestampNs - gesture.lastNs) / 1e9, 0, 0.05);
    gesture.lastNs = timestampNs;
    gesture.integralX += gyro.x * dt;
    gesture.integralY += gyro.y * dt;
    gesture.integralZ += gyro.z * dt;
    gesture.arc = Math.max(
      gesture.arc,
      Math.hypot(gesture.integralX, gesture.integralY, gesture.integralZ),
    );
    if (speed > gesture.peakSpeed) {
      gesture.peakSpeed = speed;
      gesture.peakVector = gyro;
    }
    if (speed >= this.threshold * 0.55) gesture.lastMovingNs = timestampNs;

    const durationMs = (gesture.lastMovingNs - gesture.startNs) / 1e6;
    if ((timestampNs - gesture.startNs) / 1e6 > SWING_MAX_MS) {
      return this._reject('long');
    }
    // Not finished until the phone has settled: a short pause (top of the backswing) continues it.
    if ((timestampNs - gesture.lastMovingNs) / 1e6 < SWING_QUIET_MS) return null;
    if (gesture.arc < SWING_MIN_ARC_RAD || durationMs < SWING_MIN_MS) {
      return this._reject('small');
    }
    if (gesture.peakSpeed < this._minPeak()) return this._reject('gentle');

    const handedness = this.handedness === 'left' ? -1 : 1;
    const locked = this.locked ?? this.aim();
    const action = {
      direction: Math.sign(gesture.integralX || gesture.peakVector.x),
      position: locked.x,
      angle: locked.angle,
      power: clamp(0.15 + (gesture.peakSpeed - this._minPeak()) / 5, 0.15, 1),
      spin: clamp(gesture.integralZ * handedness / 1.1, -1, 1),
      peakAngularSpeed: gesture.peakSpeed,
      arcRad: gesture.arc,
      durationMs,
    };
    this.disarm('thrown');
    return action;
  }

  _averageOrientation(values) {
    if (values.length === 0) return null;
    const reference = values[0];
    const sum = {x: 0, y: 0, z: 0, w: 0};
    for (const value of values) {
      const sign = value.x * reference.x + value.y * reference.y +
        value.z * reference.z + value.w * reference.w < 0 ? -1 : 1;
      sum.x += value.x * sign;
      sum.y += value.y * sign;
      sum.z += value.z * sign;
      sum.w += value.w * sign;
    }
    return normalizeQuaternion(sum);
  }

  /// A movement that was not a swing: forget it and stay armed. The aim stays locked.
  _reject(reason) {
    this.lastRejection = reason;
    this.rejections++;
    this._gesture = null;
    this._candidateStartNs = null;
    this._candidateSamples = 0;
    return null;
  }

  _resetDetection() {
    this._gesture = null;
    this._candidateStartNs = null;
    this._candidateSamples = 0;
    this._lastGyroTimestampNs = null;
  }
}
