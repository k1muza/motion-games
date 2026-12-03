const clamp = (value, minimum, maximum) =>
  Math.min(maximum, Math.max(minimum, value));
const mix = (from, to, amount) => from + (to - from) * amount;
const magnitude = (v) => Math.hypot(v.x, v.y, v.z);

const PROFILES = Object.freeze({
  little: Object.freeze({
    automatic: true,
    positionDeadZone: 0.15,
    positionRate: 0.24,
    minimumArcRad: 0.30,
    minimumGyroRadS: 0.75,
    minimumLinearSpeed: 0.20,
    minimumLinearActiveMs: 100,
    minimumDurationMs: 130,
    minimumPathM: 0.03,
    minimumTrajectoryConsistency: 0.16,
    accelerationStart: 0.38,
    accelerationActive: 0.30,
    velocityLeakSeconds: 0.48,
    releaseQuietMs: 80,
    maximumDurationMs: 1800,
    spinScale: Infinity,
    powerFloor: 0.38,
    powerWeights: [0.52, 0.25, 0.23],
  }),
  family: Object.freeze({
    automatic: true,
    positionDeadZone: 0.12,
    positionRate: 0.32,
    minimumArcRad: 0.40,
    minimumGyroRadS: 0.95,
    minimumLinearSpeed: 0.27,
    minimumLinearActiveMs: 110,
    minimumDurationMs: 150,
    minimumPathM: 0.04,
    minimumTrajectoryConsistency: 0.20,
    accelerationStart: 0.45,
    accelerationActive: 0.35,
    velocityLeakSeconds: 0.42,
    releaseQuietMs: 85,
    maximumDurationMs: 1800,
    spinScale: 1.5,
    powerFloor: 0.25,
    powerWeights: [0.50, 0.25, 0.25],
  }),
  pro: Object.freeze({
    automatic: false,
    positionDeadZone: 0.09,
    positionRate: 0.40,
    minimumArcRad: 0.55,
    minimumGyroRadS: 1.2,
    minimumLinearSpeed: 0.36,
    minimumLinearActiveMs: 120,
    minimumDurationMs: 170,
    minimumPathM: 0.05,
    minimumTrajectoryConsistency: 0.27,
    accelerationStart: 0.52,
    accelerationActive: 0.40,
    velocityLeakSeconds: 0.36,
    releaseQuietMs: 90,
    maximumDurationMs: 1600,
    spinScale: 0.85,
    powerFloor: 0.15,
    powerWeights: [0.48, 0.24, 0.28],
  }),
});

const normalizeQuaternion = (value) => {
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
};

const conjugate = (q) => ({x: -q.x, y: -q.y, z: -q.z, w: q.w});

function multiply(a, b) {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

function rotateVector(q, vector) {
  const point = {x: vector.x, y: vector.y, z: vector.z, w: 0};
  const rotated = multiply(multiply(q, point), conjugate(q));
  return {x: rotated.x, y: rotated.y, z: rotated.z};
}

const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));

function relativeAngles(reference, current) {
  if (!reference || !current) return {yaw: 0, pitch: 0, roll: 0};
  const relative = multiply(conjugate(reference), current);
  const {x, y, z, w} = relative;
  return {
    yaw: Math.atan2(2 * (w * y + x * z), 1 - 2 * (y * y + z * z)),
    pitch: Math.asin(clamp(2 * (w * x - z * y), -1, 1)),
    roll: Math.atan2(2 * (w * z + x * y), 1 - 2 * (x * x + z * z)),
  };
}

function quaternionArc(a, b) {
  if (!a || !b) return 0;
  const delta = multiply(conjugate(a), b);
  return 2 * Math.atan2(Math.hypot(delta.x, delta.y, delta.z), Math.abs(delta.w));
}

/**
 * Short-window bowling gesture recognizer. Orientation is used for stable controls and the
 * rotational path; gravity-compensated acceleration supplies independent evidence of travel.
 * Velocity is integrated only over an active gesture and is discarded at rest or interruption.
 */
export class BowlingMotionRecognizer {
  constructor() {
    this.calibrated = false;
    this.armed = false;
    this.autoArmed = false;
    this.gameReady = false;
    this.gameEpoch = null;
    this.spentEpoch = null;
    this.profileName = 'family';
    this.profile = PROFILES.family;
    this.handedness = 'right';
    this.bias = {x: 0, y: 0, z: 0};
    this.noiseRms = 0;
    this.accelerationBias = {x: 0, y: 0, z: 0};
    this.accelerationNoise = 0;
    this.accelerationSource = 'unavailable';
    this._hasLinearAcceleration = false;
    this.referenceOrientation = null;
    this.latestOrientation = null;
    this._calibration = null;
    this._lastGyroTimestampNs = null;
    this._lastAccelerationTimestampNs = null;
    this._lastOrientationTimestampNs = null;
    this._latestGyro = {x: 0, y: 0, z: 0};
    this._latestRawAcceleration = null;
    this._latestLinearAcceleration = {x: 0, y: 0, z: 0};
    this._filteredAcceleration = {x: 0, y: 0, z: 0};
    this._velocity = {x: 0, y: 0, z: 0};
    this._rawGravity = null;
    this._gravityAgeSeconds = 0;
    this._previousOrientation = null;
    this._drift = {yaw: 0, pitch: 0, roll: 0};
    this._filteredTilt = {yaw: 0, pitch: 0, roll: 0};
    this._shownAngle = 0;
    this.position = 0;
    this._positionYawActive = false;
    this._aimHistory = [];
    this._gesture = null;
    this._candidateStartNs = null;
    this._lastSampleArrivalMs = null;
    this._lastQueueAgeMs = 0;
    this._lastNativeBatchAgeMs = 0;
    this._lastBridgeAgeMs = 0;
    this._sensorStats = new Map();
    this.sampleCount = 0;
    this.droppedSamples = 0;
    this.lastSpeed = 0;
    this.lastDisarmReason = null;
    this.lastRejection = null;
    this.lastAcceptance = null;
    this.rejections = 0;
    this.acceptances = 0;
    this.lastAction = null;
  }

  setProfile(value) {
    const name = Object.hasOwn(PROFILES, value) ? value : 'family';
    if (name === this.profileName) return;
    const wasAutomatic = this.profile.automatic;
    this.profileName = name;
    this.profile = PROFILES[name];
    if (wasAutomatic !== this.profile.automatic) this.disarm('profile_changed');
    if (this.gameReady && this.profile.automatic && this.calibrated &&
        this.spentEpoch !== this.gameEpoch) {
      this._setAutomaticReady();
    }
  }

  setHandedness(value) {
    this.handedness = value === 'left' ? 'left' : 'right';
  }

  /** Apply game phase updates. A new aim epoch is the only automatic re-arm signal. */
  setGameContext({ready = false, epoch = null, mode = this.profileName} = {}) {
    this.setProfile(mode);
    const wasReady = this.gameReady;
    this.gameReady = ready === true;
    if (Number.isFinite(epoch) && epoch !== this.gameEpoch) {
      this.gameEpoch = epoch;
      this.spentEpoch = null;
      this._resetDetection();
    }
    if (!this.gameReady) {
      if (this.armed) this.disarm('game_not_ready');
      this.autoArmed = false;
      return;
    }
    if (this.profile.automatic && this.calibrated &&
        (this.spentEpoch !== this.gameEpoch || (!wasReady && this.gameEpoch == null))) {
      this._setAutomaticReady();
    }
  }

  _setAutomaticReady() {
    this.armed = true;
    this.autoArmed = true;
    this.locked = null;
    this._resetDetection();
    this._phase = 'ready';
  }

  beginCalibration() {
    this.calibrated = false;
    this.disarm('calibration');
    this.bias = {x: 0, y: 0, z: 0};
    this.noiseRms = 0;
    this.accelerationBias = {x: 0, y: 0, z: 0};
    this.accelerationNoise = 0;
    this.accelerationSource = 'unavailable';
    this._hasLinearAcceleration = false;
    this.referenceOrientation = null;
    this._latestGyro = {x: 0, y: 0, z: 0};
    this._latestRawAcceleration = null;
    this._latestLinearAcceleration = {x: 0, y: 0, z: 0};
    this._filteredAcceleration = {x: 0, y: 0, z: 0};
    this._velocity = {x: 0, y: 0, z: 0};
    this._rawGravity = null;
    this._lastGyroTimestampNs = null;
    this._lastAccelerationTimestampNs = null;
    this._lastOrientationTimestampNs = null;
    this._calibration = {gyro: [], orientations: [], linear: []};
    this.position = 0;
    this._shownAngle = 0;
    this._filteredTilt = {yaw: 0, pitch: 0, roll: 0};
    this._aimHistory = [];
  }

  finishCalibration() {
    const calibration = this._calibration;
    this._calibration = null;
    if (!calibration || calibration.gyro.length < 20) return false;
    this.bias = this._mean(calibration.gyro);
    this.noiseRms = this._rmsResidual(calibration.gyro, this.bias);
    if (!Number.isFinite(this.noiseRms) || this.noiseRms > 1.5) return false;
    this.referenceOrientation = this._averageOrientation(calibration.orientations);
    if (calibration.linear.length > 8) {
      this.accelerationBias = this._mean(calibration.linear);
      this.accelerationNoise = this._rmsResidual(calibration.linear, this.accelerationBias);
      this.accelerationSource = 'linearAcceleration';
      this._hasLinearAcceleration = true;
    } else if (this._latestRawAcceleration) {
      this.accelerationSource = 'accelerometer-high-pass';
    }
    this.calibrated = true;
    this._resetDetection();
    if (this.gameReady && this.profile.automatic && this.spentEpoch !== this.gameEpoch) {
      this._setAutomaticReady();
    }
    return true;
  }

  _mean(values) {
    const result = {x: 0, y: 0, z: 0};
    for (const value of values) {
      result.x += value.x;
      result.y += value.y;
      result.z += value.z;
    }
    result.x /= values.length;
    result.y /= values.length;
    result.z /= values.length;
    return result;
  }

  _rmsResidual(values, mean) {
    let variance = 0;
    for (const value of values) {
      variance += (value.x - mean.x) ** 2;
      variance += (value.y - mean.y) ** 2;
      variance += (value.z - mean.z) ** 2;
    }
    return Math.sqrt(variance / (values.length * 3));
  }

  arm() {
    if (!this.calibrated || !this.gameReady) return false;
    const lock = this._latestGyroTimestampNs == null
      ? this.aim()
      : this._aimBefore(this._latestGyroTimestampNs - 120e6);
    this.locked = {x: lock.x, angle: lock.angle};
    this.armed = true;
    this.autoArmed = false;
    this._resetDetection();
    this._phase = 'ready';
    return true;
  }

  disarm(reason = 'cancel') {
    if (this.armed) this.lastDisarmReason = reason;
    this.armed = false;
    this.autoArmed = false;
    this.locked = null;
    this._resetDetection();
    this._phase = reason === 'thrown' ? 'recovery' : 'aiming';
  }

  /** Drop incomplete data after a sensor gap, bridge backlog, or app interruption. */
  interrupt(reason = 'sensor_interruption', count = 1) {
    this.droppedSamples += Math.max(1, Math.round(count));
    this._velocity = {x: 0, y: 0, z: 0};
    this._resetDetection();
    this.lastRejection = reason;
    this._phase = this.armed ? 'ready' : 'aiming';
  }

  tilt() {
    const raw = relativeAngles(this.referenceOrientation, this.latestOrientation);
    return {
      yaw: wrap(raw.yaw - this._drift.yaw),
      pitch: wrap(raw.pitch - this._drift.pitch),
      roll: wrap(raw.roll - this._drift.roll),
    };
  }

  aim() {
    if (this.locked) {
      return {x: this.locked.x, angle: this.locked.angle, power: 0.72, spin: 0};
    }
    const angle = clamp(this._shownAngle, -0.065, 0.065);
    return {x: clamp(this.position, -0.43, 0.43), angle, power: 0.72, spin: 0};
  }

  telemetry() {
    const phase = this._phase || (this.armed ? 'ready' : 'aiming');
    const gestureStage = ({preparation: 1, backswing: 2, forward: 3, release: 3, recovery: 4})[phase] || 0;
    return {
      ...this.tilt(),
      armed: this.armed ? 1 : 0,
      gestureStage,
      progress: this._gesture
        ? this._gestureProgress(this._gesture)
        : this.lastAction?.preparationProgress ?? 0,
      energy: this.calibrated
        ? clamp((this._gesture?.peakSpeed ?? this.lastSpeed) / this.profile.minimumGyroRadS, 0, 3)
        : 0,
    };
  }

  snapshot(nowMs = performance.now()) {
    const sensorRates = {};
    for (const [name, stats] of this._sensorStats) {
      const sortedIntervals = [...stats.intervalsMs].sort((a, b) => a - b);
      const intervalP95Ms = sortedIntervals.length
        ? sortedIntervals[Math.floor((sortedIntervals.length - 1) * 0.95)]
        : null;
      sensorRates[name] = {
        samples: stats.samples,
        hz: intervalP95Ms && intervalP95Ms > 0 ? 1000 / intervalP95Ms : null,
        intervalP95Ms,
        ageMs: Math.max(0, nowMs - stats.arrivalMs + stats.queueAgeMs +
          stats.nativeBatchAgeMs + stats.bridgeAgeMs),
      };
    }
    const gyroRate = sensorRates.gyroscope;
    const sampleAgeMs = this._lastSampleArrivalMs == null
      ? null
      : Math.max(0, nowMs - this._lastSampleArrivalMs + this._lastQueueAgeMs + this._lastNativeBatchAgeMs + this._lastBridgeAgeMs);
    const gesture = this._gesture;
    return {
      calibrated: this.calibrated,
      armed: this.armed,
      autoArmed: this.autoArmed,
      gameReady: this.gameReady,
      gameEpoch: this.gameEpoch,
      profile: this.profileName,
      phase: this._phase || (this.armed ? 'ready' : 'aiming'),
      position: this.position,
      aim: this.aim(),
      rawAcceleration: this._latestRawAcceleration,
      linearAcceleration: this._latestLinearAcceleration,
      filteredAcceleration: this._filteredAcceleration,
      estimatedVelocity: this._velocity,
      gyroscope: this._latestGyro,
      orientation: this.latestOrientation,
      tilt: this.tilt(),
      accelerationSource: this.accelerationSource,
      samples: this.sampleCount,
      measuredHz: gyroRate?.hz ?? null,
      intervalP95Ms: gyroRate?.intervalP95Ms ?? null,
      sensorRates,
      sampleAgeMs,
      queueAgeMs: this._lastQueueAgeMs,
      nativeBatchAgeMs: this._lastNativeBatchAgeMs,
      bridgeAgeMs: this._lastBridgeAgeMs,
      droppedSamples: this.droppedSamples,
      noiseRms: this.noiseRms,
      accelerationNoise: this.accelerationNoise,
      progress: gesture ? this._gestureProgress(gesture) : 0,
      gesture: gesture ? this._gestureMetrics(gesture) : null,
      power: this.lastAction?.power ?? null,
      releaseDirection: this.lastAction?.angle ?? null,
      hook: this.lastAction?.spin ?? null,
      recognitionLatencyMs: this.lastAction?.recognitionLatencyMs ?? null,
      lastAcceptance: this.lastAcceptance,
      lastRejection: this.lastRejection,
      rejectionCount: this.rejections,
      acceptanceCount: this.acceptances,
    };
  }

  addSample(sample, arrivalMs = performance.now()) {
    if (!sample || typeof sample.sensor !== 'string') return null;
    if (!Number.isFinite(sample.timestampNs)) return null;
    this.sampleCount++;
    this._lastSampleArrivalMs = arrivalMs;
    this._lastQueueAgeMs = Math.max(0, (sample.queueAgeUs || 0) / 1000);
    this._lastNativeBatchAgeMs = Math.max(0, (sample.nativeBatchAgeUs || 0) / 1000);
    this._lastBridgeAgeMs = Math.max(0, (sample.bridgeAgeUs || 0) / 1000);
    const stats = this._sensorStats.get(sample.sensor) || {
      samples: 0,
      lastTimestampNs: null,
      arrivalMs,
      queueAgeMs: 0,
      nativeBatchAgeMs: 0,
      bridgeAgeMs: 0,
      intervalsMs: [],
    };
    if (stats.lastTimestampNs != null && sample.timestampNs > stats.lastTimestampNs) {
      stats.intervalsMs.push((sample.timestampNs - stats.lastTimestampNs) / 1e6);
      if (stats.intervalsMs.length > 128) stats.intervalsMs.shift();
    }
    stats.samples++;
    stats.lastTimestampNs = sample.timestampNs;
    stats.arrivalMs = arrivalMs;
    stats.queueAgeMs = this._lastQueueAgeMs;
    stats.nativeBatchAgeMs = this._lastNativeBatchAgeMs;
    stats.bridgeAgeMs = this._lastBridgeAgeMs;
    this._sensorStats.set(sample.sensor, stats);
    if (sample.queueAgeUs > 100000) {
      this.interrupt('stale_sample');
      return null;
    }
    if (sample.sensor === 'orientation') return this._addOrientation(sample);
    if (sample.sensor === 'linearAcceleration') return this._addAcceleration(sample, true);
    if (sample.sensor === 'accelerometer') return this._addAcceleration(sample, false);
    if (sample.sensor === 'gyroscope') return this._addGyroscope(sample);
    return null;
  }

  _addOrientation(sample) {
    const orientation = normalizeQuaternion(sample);
    if (!orientation) return null;
    const dt = this._lastOrientationTimestampNs == null
      ? 0.01
      : (sample.timestampNs - this._lastOrientationTimestampNs) / 1e9;
    this._lastOrientationTimestampNs = sample.timestampNs;
    if (this.calibrated && this._previousOrientation && this.lastSpeed < this._stillSpeed()) {
      const step = relativeAngles(this._previousOrientation, orientation);
      const alpha = 1 - Math.exp(-Math.max(0, dt) / 8);
      this._drift.yaw = mix(this._drift.yaw, this._drift.yaw + step.yaw, alpha);
      this._drift.pitch = mix(this._drift.pitch, this._drift.pitch + step.pitch, alpha);
      this._drift.roll = mix(this._drift.roll, this._drift.roll + step.roll, alpha);
    }
    this._previousOrientation = orientation;
    this.latestOrientation = orientation;
    if (this._calibration) this._calibration.orientations.push(orientation);
    if (!this.calibrated) return null;
    const raw = this.tilt();
    const filterAlpha = 1 - Math.exp(-clamp(dt, 0, 0.12) / (this._gesture ? 0.035 : 0.075));
    this._filteredTilt.yaw = mix(this._filteredTilt.yaw, raw.yaw, filterAlpha);
    this._filteredTilt.pitch = mix(this._filteredTilt.pitch, raw.pitch, filterAlpha);
    this._filteredTilt.roll = mix(this._filteredTilt.roll, raw.roll, filterAlpha);
    this._updatePosition(dt);
    const rawAngle = clamp(this._filteredTilt.pitch * 0.11, -0.065, 0.065);
    this._shownAngle = clamp(this._shownAngle, rawAngle - 0.0025, rawAngle + 0.0025);
    if (this.armed && !this.locked) this._recordAim(sample.timestampNs);
    return null;
  }

  _updatePosition(dt) {
    if (!(dt > 0) || dt > 0.12 || this.locked) return;
    const yaw = this._filteredTilt.yaw;
    const enter = this.profile.positionDeadZone;
    const exit = enter * 0.68;
    if (this._positionYawActive ? Math.abs(yaw) < exit : Math.abs(yaw) < enter) {
      this._positionYawActive = false;
      return;
    }
    this._positionYawActive = true;
    const excess = (Math.abs(yaw) - enter) / Math.max(0.16, 0.45 - enter);
    const velocity = Math.sign(yaw) * this.profile.positionRate * clamp(excess, 0, 1);
    this.position = clamp(this.position + velocity * Math.min(dt, 0.04), -0.43, 0.43);
  }

  _addAcceleration(sample, isLinear) {
    if (![sample.x, sample.y, sample.z].every(Number.isFinite)) return null;
    const value = {x: sample.x, y: sample.y, z: sample.z};
    if (isLinear) {
      this._hasLinearAcceleration = true;
      this.accelerationSource = 'linearAcceleration';
      this._latestLinearAcceleration = value;
      if (this._calibration) this._calibration.linear.push(value);
    } else {
      this._latestRawAcceleration = value;
    }
    if (this._calibration) {
      if (!isLinear) {
        const dt = this._lastAccelerationTimestampNs == null
          ? 0.01
          : clamp((sample.timestampNs - this._lastAccelerationTimestampNs) / 1e9, 0, 0.12);
        this._lastAccelerationTimestampNs = sample.timestampNs;
        this._rawGravity = this._rawGravity == null
          ? {...value}
          : this._mixVector(this._rawGravity, value, 1 - Math.exp(-dt / 0.8));
      }
      return null;
    }
    // Android can provide raw, gravity-inclusive acceleration and a separate
    // gravity-compensated stream. Once the latter is available, keep raw data
    // for diagnostics and do not mix its high-pass estimate into that stream.
    if (!isLinear && this._hasLinearAcceleration) return null;
    const dt = this._lastAccelerationTimestampNs == null
      ? 0.01
      : (sample.timestampNs - this._lastAccelerationTimestampNs) / 1e9;
    this._lastAccelerationTimestampNs = sample.timestampNs;
    if (!(dt > 0) || dt > 0.12) {
      this._velocity = {x: 0, y: 0, z: 0};
      return null;
    }
    const relative = this.referenceOrientation && this.latestOrientation
      ? multiply(conjugate(this.referenceOrientation), this.latestOrientation)
      : null;
    let linear;
    let alreadyInHoldFrame = false;
    if (isLinear) {
      linear = {
        x: value.x - this.accelerationBias.x,
        y: value.y - this.accelerationBias.y,
        z: value.z - this.accelerationBias.z,
      };
    } else {
      const rawInHoldFrame = relative ? rotateVector(relative, value) : value;
      this._rawGravity = this._rawGravity == null
        ? {...rawInHoldFrame}
        : this._mixVector(this._rawGravity, rawInHoldFrame, 1 - Math.exp(-dt / 0.8));
      linear = {
        x: rawInHoldFrame.x - this._rawGravity.x,
        y: rawInHoldFrame.y - this._rawGravity.y,
        z: rawInHoldFrame.z - this._rawGravity.z,
      };
      this._latestLinearAcceleration = linear;
      this.accelerationSource = 'accelerometer-high-pass';
      alreadyInHoldFrame = true;
    }
    const inHoldFrame = relative && !alreadyInHoldFrame ? rotateVector(relative, linear) : linear;
    const alpha = 1 - Math.exp(-dt / 0.035);
    this._filteredAcceleration = this._mixVector(this._filteredAcceleration, inHoldFrame, alpha);
    const accelMagnitude = magnitude(this._filteredAcceleration);
    const leak = Math.exp(-dt / this.profile.velocityLeakSeconds);
    this._velocity = {
      x: this._velocity.x * leak + this._filteredAcceleration.x * dt,
      y: this._velocity.y * leak + this._filteredAcceleration.y * dt,
      z: this._velocity.z * leak + this._filteredAcceleration.z * dt,
    };
    const speed = magnitude(this._velocity);
    if (speed > 1.6) {
      const scale = 1.6 / speed;
      this._velocity.x *= scale;
      this._velocity.y *= scale;
      this._velocity.z *= scale;
    }
    this._gravityAgeSeconds += dt;
    if (this._gravityAgeSeconds > 0.2 && accelMagnitude < this.profile.accelerationActive * 0.45) {
      this._velocity = {
        x: this._velocity.x * Math.exp(-dt / 0.10),
        y: this._velocity.y * Math.exp(-dt / 0.10),
        z: this._velocity.z * Math.exp(-dt / 0.10),
      };
    }
    if (!this.armed) return null;
    const accelerationStart = Math.max(this.profile.accelerationStart, this.accelerationNoise * 5);
    const accelerationActive = Math.max(this.profile.accelerationActive, this.accelerationNoise * 3);
    if (!this._gesture && accelMagnitude >= accelerationStart) {
      this._startGesture(sample.timestampNs, 'acceleration');
    }
    if (this._gesture) {
      const gesture = this._gesture;
      if (accelMagnitude >= accelerationActive) {
        gesture.linearActiveMs += Math.min(dt * 1000, 40);
        gesture.lastMovementNs = sample.timestampNs;
        if (!this.locked && gesture.linearActiveMs >= 35) this._freezeControls(sample.timestampNs);
      }
      gesture.peakLinearSpeed = Math.max(gesture.peakLinearSpeed, magnitude(this._velocity));
      gesture.peakLinearAcceleration = Math.max(gesture.peakLinearAcceleration, accelMagnitude);
      gesture.pathM = Math.min(1.6, gesture.pathM + magnitude(this._velocity) * Math.min(dt, 0.04));
      gesture.lastNs = Math.max(gesture.lastNs, sample.timestampNs);
    }
    return null;
  }

  _mixVector(from, to, amount) {
    return {
      x: mix(from.x, to.x, amount),
      y: mix(from.y, to.y, amount),
      z: mix(from.z, to.z, amount),
    };
  }

  _addGyroscope(sample) {
    if (![sample.x, sample.y, sample.z].every(Number.isFinite)) return null;
    const gyro = {
      x: sample.x - this.bias.x,
      y: sample.y - this.bias.y,
      z: sample.z - this.bias.z,
    };
    const timestampNs = sample.timestampNs;
    const dt = this._lastGyroTimestampNs == null
      ? 0.01
      : (timestampNs - this._lastGyroTimestampNs) / 1e9;
    if (this._lastGyroTimestampNs != null && (!(dt > 0) || dt > 0.12)) {
      this.interrupt('sensor_gap');
      this._lastGyroTimestampNs = timestampNs;
      return null;
    }
    this._lastGyroTimestampNs = timestampNs;
    this._latestGyro = gyro;
    this.lastSpeed = magnitude(gyro);
    if (this._calibration) {
      this._calibration.gyro.push({x: sample.x, y: sample.y, z: sample.z});
      return null;
    }
    if (!this.calibrated || !this.armed) return null;
    const accelMagnitude = magnitude(this._filteredAcceleration);
    const startThreshold = Math.max(0.18, this.noiseRms * 5);
    if (!this._gesture && this.lastSpeed >= startThreshold) {
      this._startGesture(timestampNs, 'rotation');
    }
    const gesture = this._gesture;
    if (!gesture) return null;
    const boundedDt = clamp(dt, 0, 0.05);
    const relative = this.referenceOrientation && this.latestOrientation
      ? multiply(conjugate(this.referenceOrientation), this.latestOrientation)
      : null;
    const gyroHoldFrame = relative ? rotateVector(relative, gyro) : gyro;
    gesture.integral.x += gyroHoldFrame.x * boundedDt;
    gesture.integral.y += gyroHoldFrame.y * boundedDt;
    gesture.integral.z += gyroHoldFrame.z * boundedDt;
    gesture.twistSamples.push({timestampNs, delta: gyroHoldFrame.z * boundedDt});
    while (gesture.twistSamples.length &&
        gesture.twistSamples[0].timestampNs < timestampNs - 1.8e9) {
      gesture.twistSamples.shift();
    }
    gesture.angularPath += this.lastSpeed * boundedDt;
    const arc = quaternionArc(gesture.startOrientation, this.latestOrientation);
    gesture.peakArc = Math.max(gesture.peakArc, arc, magnitude(gesture.integral));
    gesture.peakSpeed = Math.max(gesture.peakSpeed, this.lastSpeed);
    gesture.lastNs = Math.max(gesture.lastNs, timestampNs);
    if (this.lastSpeed >= Math.max(startThreshold * 0.45, this.noiseRms * 3) ||
        accelMagnitude >= Math.max(this.profile.accelerationActive, this.accelerationNoise * 3)) {
      gesture.lastMovementNs = timestampNs;
    }
    if ((timestampNs - gesture.startNs) / 1e6 > this.profile.maximumDurationMs) {
      return this._reject('long_motion');
    }
    const quietMs = (timestampNs - gesture.lastMovementNs) / 1e6;
    if (quietMs < this.profile.releaseQuietMs) {
      this._phase = this._gesturePhase(gesture);
      return null;
    }
    return this._completeGesture(timestampNs);
  }

  _startGesture(timestampNs, trigger) {
    if (!this.armed || this._gesture) return;
    this._gesture = {
      startNs: timestampNs,
      lastNs: timestampNs,
      lastMovementNs: timestampNs,
      startOrientation: this.latestOrientation,
      trigger,
      integral: {x: 0, y: 0, z: 0},
      twistSamples: [],
      peakArc: 0,
      angularPath: 0,
      peakSpeed: 0,
      peakLinearSpeed: magnitude(this._velocity),
      peakLinearAcceleration: magnitude(this._filteredAcceleration),
      linearActiveMs: 0,
      pathM: 0,
      controlsFrozen: false,
    };
    this._phase = 'preparation';
  }

  _freezeControls(timestampNs) {
    if (!this._gesture || this.locked) return;
    const controls = this._aimBefore(timestampNs - 120e6);
    this.locked = {x: controls.x, angle: controls.angle};
    this._gesture.controlsFrozen = true;
  }

  _gesturePhase(gesture) {
    const elapsedMs = (gesture.lastNs - gesture.startNs) / 1e6;
    if (elapsedMs < 100 && gesture.peakArc < this.profile.minimumArcRad * 0.55) return 'preparation';
    if (gesture.peakArc < this.profile.minimumArcRad) return 'backswing';
    return 'forward';
  }

  _gestureMetrics(gesture) {
    return {
      durationMs: Math.max(0, (gesture.lastNs - gesture.startNs) / 1e6),
      angularPathRad: gesture.angularPath,
      arcRad: gesture.peakArc,
      peakAngularSpeed: gesture.peakSpeed,
      peakLinearSpeed: gesture.peakLinearSpeed,
      peakLinearAcceleration: gesture.peakLinearAcceleration,
      linearActiveMs: gesture.linearActiveMs,
      pathM: gesture.pathM,
      trajectoryConsistency: gesture.angularPath > 1e-5
        ? Math.min(1, gesture.peakArc / gesture.angularPath)
        : 0,
      trigger: gesture.trigger,
    };
  }

  _gestureProgress(gesture) {
    const arcPart = clamp(gesture.peakArc / (this.profile.minimumArcRad * 1.4), 0, 1);
    const travelPart = clamp(gesture.peakLinearSpeed / (this.profile.minimumLinearSpeed * 1.7), 0, 1);
    return clamp(0.55 * arcPart + 0.45 * travelPart, 0, 1);
  }

  _completeGesture(timestampNs) {
    const gesture = this._gesture;
    if (!gesture) return null;
    const metrics = this._gestureMetrics(gesture);
    const durationMs = (gesture.lastMovementNs - gesture.startNs) / 1e6;
    let reason = null;
    if (durationMs < this.profile.minimumDurationMs) reason = 'short_motion';
    else if (gesture.peakArc < this.profile.minimumArcRad) reason = 'small_arc';
    else if (gesture.peakSpeed < this.profile.minimumGyroRadS) reason = 'low_angular_motion';
    else if (gesture.peakLinearSpeed < this.profile.minimumLinearSpeed ||
        gesture.linearActiveMs < this.profile.minimumLinearActiveMs ||
        gesture.pathM < this.profile.minimumPathM) reason = 'low_translation';
    else if (metrics.trajectoryConsistency < this.profile.minimumTrajectoryConsistency) {
      reason = 'inconsistent_path';
    }
    if (reason) return this._reject(reason);

    const linearEffort = clamp(
      (gesture.peakLinearSpeed - this.profile.minimumLinearSpeed) / 0.9,
      0,
      1,
    );
    const arcEffort = clamp(gesture.peakArc / 1.7, 0, 1);
    const rotationEffort = clamp(
      (gesture.peakSpeed - this.profile.minimumGyroRadS) / 5.5,
      0,
      1,
    );
    const weights = this.profile.powerWeights;
    const effort = linearEffort * weights[0] + arcEffort * weights[1] + rotationEffort * weights[2];
    const power = clamp(this.profile.powerFloor + (1 - this.profile.powerFloor) * effort, 0.18, 1);
    const handedness = this.handedness === 'left' ? -1 : 1;
    const hook = this.profile.spinScale === Infinity
      ? 0
      : clamp(gesture.twistSamples
        .filter((sample) => sample.timestampNs >= gesture.lastMovementNs - 240e6)
        .reduce((sum, sample) => sum + sample.delta, 0) * handedness / this.profile.spinScale, -1, 1);
    const controls = this.locked || this.aim();
    const quietMs = (timestampNs - gesture.lastMovementNs) / 1e6;
    const action = {
      position: controls.x,
      angle: controls.angle,
      power,
      spin: hook,
      peakAngularSpeed: gesture.peakSpeed,
      peakLinearSpeed: gesture.peakLinearSpeed,
      peakLinearAcceleration: gesture.peakLinearAcceleration,
      arcRad: gesture.peakArc,
      durationMs,
      recognitionLatencyMs: quietMs,
      preparationProgress: this._gestureProgress(gesture),
      trigger: gesture.trigger,
      metrics,
    };
    this.lastAction = action;
    this.lastAcceptance = {timestampNs, ...metrics, power, spin: hook, recognitionLatencyMs: quietMs};
    this.acceptances++;
    if (this.autoArmed && this.gameEpoch != null) this.spentEpoch = this.gameEpoch;
    this.disarm('thrown');
    return action;
  }

  _recordAim(timestampNs) {
    const aim = this.aim();
    this._aimHistory.push({t: timestampNs, x: aim.x, angle: aim.angle});
    while (this._aimHistory.length > 1 && this._aimHistory[0].t < timestampNs - 1e9) {
      this._aimHistory.shift();
    }
  }

  _aimBefore(timestampNs) {
    let pick = this._aimHistory[0];
    for (const entry of this._aimHistory) {
      if (entry.t > timestampNs) break;
      pick = entry;
    }
    return pick ?? this.aim();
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

  _stillSpeed() {
    return Math.max(0.035, this.noiseRms * 4);
  }

  _reject(reason) {
    this.lastRejection = reason;
    this.rejections++;
    this._gesture = null;
    this.locked = null;
    this._velocity = {x: 0, y: 0, z: 0};
    this._phase = this.armed ? 'ready' : 'aiming';
    return null;
  }

  _resetDetection() {
    this._gesture = null;
    this._candidateStartNs = null;
    this._lastGyroTimestampNs = null;
    this._lastAccelerationTimestampNs = null;
    this._velocity = {x: 0, y: 0, z: 0};
  }
}

export const bowlingMotionProfiles = PROFILES;
