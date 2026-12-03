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

function relativeAngles(reference, current) {
  if (!reference || !current) return {yaw: 0, pitch: 0};
  const relative = multiply(
    {x: -reference.x, y: -reference.y, z: -reference.z, w: reference.w},
    current,
  );
  const {x, y, z, w} = relative;
  return {
    yaw: Math.atan2(2 * (w * y + x * z), 1 - 2 * (y * y + z * z)),
    pitch: Math.asin(clamp(2 * (w * x - z * y), -1, 1)),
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
    this.armed = true;
    this._gesture = null;
    this._lastGyroTimestampNs = null;
    this._candidateStartNs = null;
    this._candidateSamples = 0;
    return true;
  }

  disarm() {
    this.armed = false;
    this._gesture = null;
    this._candidateStartNs = null;
    this._candidateSamples = 0;
  }

  aim() {
    const {yaw, pitch} = relativeAngles(
      this.referenceOrientation,
      this.latestOrientation,
    );
    const handedness = this.handedness === 'left' ? -1 : 1;
    return {
      x: clamp(yaw * handedness * (0.43 / 0.65), -0.43, 0.43),
      angle: clamp(pitch * 0.11, -0.065, 0.065),
      power: 0.72,
      spin: 0,
    };
  }

  addSample(sample) {
    if (!sample || typeof sample.sensor !== 'string') return null;
    if (sample.sensor === 'orientation') {
      const orientation = normalizeQuaternion(sample);
      if (!orientation) return null;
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
        peakSpeed: speed,
        peakVector: gyro,
        integralX: 0,
        integralY: 0,
        integralZ: 0,
        quietSamples: 0,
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
    if (speed > gesture.peakSpeed) {
      gesture.peakSpeed = speed;
      gesture.peakVector = gyro;
    }
    gesture.quietSamples = speed < this.threshold * 0.55
      ? gesture.quietSamples + 1
      : 0;

    const durationMs = (timestampNs - gesture.startNs) / 1e6;
    if (durationMs > 900) {
      this.disarm();
      return null;
    }
    if (durationMs < 80 || gesture.quietSamples < 3) return null;
    if (gesture.peakSpeed < this.threshold * 1.12) {
      this._gesture = null;
      this._candidateStartNs = null;
      this._candidateSamples = 0;
      return null;
    }

    const {yaw, pitch} = relativeAngles(
      this.referenceOrientation,
      this.latestOrientation,
    );
    const handedness = this.handedness === 'left' ? -1 : 1;
    const action = {
      direction: Math.sign(gesture.integralX || gesture.peakVector.x),
      position: clamp(yaw * handedness * (0.43 / 0.65), -0.43, 0.43),
      angle: clamp(pitch * 0.11, -0.065, 0.065),
      power: clamp(0.15 + (gesture.peakSpeed - this.threshold) / 5.5, 0.15, 1),
      spin: clamp(gesture.integralZ * handedness / 1.1, -1, 1),
      peakAngularSpeed: gesture.peakSpeed,
      durationMs,
    };
    this.disarm();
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

  _resetDetection() {
    this._gesture = null;
    this._candidateStartNs = null;
    this._candidateSamples = 0;
    this._lastGyroTimestampNs = null;
  }
}
