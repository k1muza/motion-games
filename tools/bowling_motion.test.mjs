import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

import {BowlingMotionRecognizer} from '../assets/display/bowling-motion-recognizer.mjs';
import {bowlingMotionProfiles} from '../assets/display/bowling-motion-recognizer.mjs';

const root = new URL('../', import.meta.url);
const page = await readFile(new URL('assets/display/pad.html', root), 'utf8');
const labSource = await readFile(new URL('assets/display/bowling-motion-lab.mjs', root), 'utf8');
const hostSource = await readFile(new URL('assets/display/display-core.js', root), 'utf8');
const gameSource = await readFile(new URL('assets/display/games/bowling/game.mjs', root), 'utf8');
const desktopSource = await readFile(new URL('lib/desktop/desktop_controller.dart', root), 'utf8');

const MS = 1_000_000;
const bias = {x: 0.01, y: -0.02, z: 0.005};
const identity = {x: 0, y: 0, z: 0, w: 1};

function multiply(a, b) {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

function axisQuaternion(axis, angle) {
  const half = angle / 2;
  const s = Math.sin(half);
  return axis === 'x' ? {x: s, y: 0, z: 0, w: Math.cos(half)}
    : axis === 'y' ? {x: 0, y: s, z: 0, w: Math.cos(half)}
      : {x: 0, y: 0, z: s, w: Math.cos(half)};
}

function conjugate(q) { return {x: -q.x, y: -q.y, z: -q.z, w: q.w}; }

function rotateVector(q, vector) {
  const v = {x: vector.x, y: vector.y, z: vector.z, w: 0};
  const rotated = multiply(multiply(q, v), conjugate(q));
  return {x: rotated.x, y: rotated.y, z: rotated.z};
}

function frame(recognizer, timestampNs, {
  orientation = identity,
  gyro = {x: 0, y: 0, z: 0},
  linear = {x: 0, y: 0, z: 0},
  raw = {x: 0, y: 0, z: 9.80665},
  queueAgeUs = 0,
} = {}) {
  const arrivalMs = timestampNs / MS;
  recognizer.addSample({sensor: 'orientation', timestampNs, ...orientation}, arrivalMs);
  recognizer.addSample({sensor: 'accelerometer', timestampNs, ...raw, queueAgeUs}, arrivalMs);
  recognizer.addSample({sensor: 'linearAcceleration', timestampNs, ...linear, queueAgeUs}, arrivalMs);
  return recognizer.addSample({
    sensor: 'gyroscope', timestampNs,
    x: gyro.x + bias.x, y: gyro.y + bias.y, z: gyro.z + bias.z, queueAgeUs,
  }, arrivalMs);
}

function calibratedRecognizer({profile = 'family', ready = true, epoch = 1} = {}) {
  const recognizer = new BowlingMotionRecognizer();
  recognizer.setGameContext({ready, epoch, mode: profile});
  recognizer.beginCalibration();
  for (let i = 0; i < 40; i++) {
    const timestampNs = i * 10 * MS;
    frame(recognizer, timestampNs, {
      gyro: {x: 0, y: 0, z: 0},
      linear: {x: 0, y: 0, z: 0},
    });
  }
  assert.equal(recognizer.finishCalibration(), true);
  return recognizer;
}

function motion(recognizer, {
  startMs = 1_000,
  durationMs = 360,
  angularSpeed = 3.1,
  angularAxis = 'x',
  linearAcceleration = 1.8,
  linearAxis = 'x',
  twistSpeed = 0,
  tiltYaw = 0,
} = {}) {
  let action = null;
  const steps = Math.round(durationMs / 10);
  for (let i = 1; i <= steps; i++) {
    const t = startMs + i * 10;
    const elapsed = i * 0.01;
    const mainAngle = angularSpeed * elapsed;
    const twistAngle = twistSpeed * elapsed;
    const q = multiply(axisQuaternion('y', tiltYaw),
      multiply(axisQuaternion('z', twistAngle), axisQuaternion(angularAxis, mainAngle)));
    const gyro = {x: 0, y: 0, z: 0};
    gyro[angularAxis] += angularSpeed;
    gyro.z += twistSpeed;
    const linear = {x: 0, y: 0, z: 0};
    linear[linearAxis] = linearAcceleration;
    action = frame(recognizer, t * MS, {orientation: q, gyro, linear}) || action;
  }
  const finalAngle = angularSpeed * steps * 0.01;
  const finalTwist = twistSpeed * steps * 0.01;
  const finalQ = multiply(axisQuaternion('y', tiltYaw),
    multiply(axisQuaternion('z', finalTwist), axisQuaternion(angularAxis, finalAngle)));
  for (let i = 1; i <= 24 && !action; i++) {
    const t = startMs + (steps + i) * 10;
    action = frame(recognizer, t * MS, {orientation: finalQ}) || action;
  }
  return action;
}

test('the paired page keeps the existing controller route and loads the shared recognizer lab', () => {
  const script = page.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  assert.match(page, /Keep hold of the phone\. Use a comfortable, controlled movement\./);
  assert.match(script, /Controller\.motion\.onBatch\(onMotionBatch\)/);
  assert.match(script, /bowlingMotion\.interrupt\('dropped_samples'/);
  assert.match(script, /new BowlingMotionLab/);
  assert.doesNotMatch(page, /\/controller\/bowling-motion/);
  assert.match(labSource, /new BowlingMotionRecognizer\(\)/);
  assert.match(labSource, /replay\.addSample\(sample, 0\)/);
  const withoutImports = script.replace(/^\s*import[^\n]*\r?\n/gm, '');
  assert.doesNotThrow(() => new Function(withoutImports));
});

test('game readiness and gesture progress flow through desktop and display bridges', () => {
  assert.match(gameSource, /tell\('bowling-state',\{state:value\}\)/);
  assert.match(gameSource, /motionEpoch\+\+/);
  assert.match(gameSource, /motionGestureProgress/);
  assert.match(hostSource, /bowling-state/);
  assert.match(desktopSource, /case 'bowlingState'/);
  assert.match(desktopSource, /'bowlingEpoch': epoch/);
});

test('calibration auto-readies child and family modes but leaves Pro manual', () => {
  for (const profile of ['little', 'family']) {
    const recognizer = calibratedRecognizer({profile});
    assert.equal(recognizer.calibrated, true);
    assert.equal(recognizer.armed, true);
    assert.equal(recognizer.autoArmed, true);
  }
  const pro = calibratedRecognizer({profile: 'pro'});
  assert.equal(pro.calibrated, true);
  assert.equal(pro.armed, false);
  assert.equal(pro.arm(), true);

  const waiting = calibratedRecognizer({profile: 'pro', ready: false});
  assert.equal(waiting.arm(), false);
  waiting.setGameContext({ready: true, epoch: 1, mode: 'pro'});
  assert.equal(waiting.arm(), true);
});

test('reports per-sensor sample rates instead of combining the sensor streams', () => {
  const recognizer = calibratedRecognizer();
  const status = recognizer.snapshot(405);
  for (const name of ['orientation', 'accelerometer', 'linearAcceleration', 'gyroscope']) {
    assert.ok(status.sensorRates[name], `${name} rate is present`);
    assert.ok(Math.abs(status.sensorRates[name].hz - 100) < 0.01, `${name} rate ${status.sensorRates[name].hz}`);
    assert.ok(Math.abs(status.sensorRates[name].intervalP95Ms - 10) < 0.01);
  }
});

test('uses linear acceleration as the motion source when raw accelerometer is also present', () => {
  const recognizer = calibratedRecognizer();
  for (let i = 1; i <= 80; i++) {
    const t = 400 + i * 10;
    frame(recognizer, t * MS, {
      orientation: axisQuaternion('y', 0.2),
      raw: {x: i % 2 ? 12 : -12, y: 3, z: 7},
      linear: {x: 0, y: 0, z: 0},
    });
  }
  assert.equal(recognizer.accelerationSource, 'linearAcceleration');
  assert.ok(Math.hypot(recognizer._filteredAcceleration.x, recognizer._filteredAcceleration.y,
    recognizer._filteredAcceleration.z) < 0.02);
  assert.equal(recognizer._velocity.x, 0);
});

test('raw accelerometer fallback compensates gravity while the phone rotates', () => {
  const recognizer = new BowlingMotionRecognizer();
  recognizer.setGameContext({ready: true, epoch: 1, mode: 'family'});
  recognizer.beginCalibration();
  for (let i = 0; i < 40; i++) {
    const timestampNs = i * 10 * MS;
    recognizer.addSample({sensor: 'orientation', timestampNs, ...identity}, i * 10);
    recognizer.addSample({sensor: 'accelerometer', timestampNs, x: 0, y: 0, z: 9.80665}, i * 10);
    recognizer.addSample({sensor: 'gyroscope', timestampNs, ...bias}, i * 10);
  }
  assert.equal(recognizer.finishCalibration(), true);
  assert.equal(recognizer.accelerationSource, 'accelerometer-high-pass');

  let action = null;
  for (let i = 1; i <= 50; i++) {
    const timestampNs = (400 + i * 10) * MS;
    const q = axisQuaternion('x', 0.5 * i / 50);
    const gravity = rotateVector(conjugate(q), {x: 0, y: 0, z: 9.80665});
    recognizer.addSample({sensor: 'orientation', timestampNs, ...q}, timestampNs / MS);
    recognizer.addSample({sensor: 'accelerometer', timestampNs, ...gravity}, timestampNs / MS);
    action = recognizer.addSample({
      sensor: 'gyroscope', timestampNs,
      x: 1.0 + bias.x, y: bias.y, z: bias.z,
    }, timestampNs / MS) || action;
  }
  const finalQ = axisQuaternion('x', 0.5);
  const finalGravity = rotateVector(conjugate(finalQ), {x: 0, y: 0, z: 9.80665});
  for (let i = 1; i <= 20; i++) {
    const timestampNs = (900 + i * 10) * MS;
    recognizer.addSample({sensor: 'orientation', timestampNs, ...finalQ}, timestampNs / MS);
    recognizer.addSample({sensor: 'accelerometer', timestampNs, ...finalGravity}, timestampNs / MS);
    action = recognizer.addSample({sensor: 'gyroscope', timestampNs, ...bias}, timestampNs / MS) || action;
  }
  assert.equal(action, null);
  assert.equal(recognizer.acceptances, 0);
  assert.ok(Math.hypot(recognizer._filteredAcceleration.x, recognizer._filteredAcceleration.y,
    recognizer._filteredAcceleration.z) < 0.08);
});

test('tilt-to-move responds to deliberate positioning, returns to neutral, and then stops', () => {
  const recognizer = calibratedRecognizer();
  let action = null;
  for (let i = 1; i <= 40; i++) {
    const angle = 0.38 * i / 40;
    action = frame(recognizer, (400 + i * 10) * MS, {
      orientation: axisQuaternion('y', angle),
      gyro: {x: 0, y: 0.95, z: 0},
    }) || action;
  }
  for (let i = 1; i <= 30; i++) {
    action = frame(recognizer, (800 + i * 10) * MS, {
      orientation: axisQuaternion('y', 0.38),
    }) || action;
  }
  assert.equal(action, null);
  assert.equal(recognizer.armed, true);
  const positioned = recognizer.position;
  assert.ok(positioned > 0.015, `position ${positioned}`);
  for (let i = 1; i <= 40; i++) {
    const angle = 0.38 * (1 - i / 40);
    action = frame(recognizer, (1_100 + i * 10) * MS, {
      orientation: axisQuaternion('y', angle),
      gyro: {x: 0, y: -0.95, z: 0},
    }) || action;
  }
  for (let i = 1; i <= 50; i++) {
    action = frame(recognizer, (1_500 + i * 10) * MS) || action;
  }
  assert.equal(action, null);
  const centeredPosition = recognizer.position;
  for (let i = 1; i <= 60; i++) frame(recognizer, (2_000 + i * 10) * MS);
  assert.ok(Math.abs(recognizer.position - centeredPosition) < 0.002);
});

test('one valid translation-and-rotation swing produces one bounded delivery', () => {
  const recognizer = calibratedRecognizer({profile: 'family'});
  const action = motion(recognizer, {linearAcceleration: 1.8, durationMs: 360});
  assert.ok(action, `rejected as ${recognizer.lastRejection}; ${JSON.stringify(recognizer.snapshot().gesture)}`);
  assert.ok(action.power >= 0.18 && action.power <= 1);
  assert.ok(action.position >= -0.43 && action.position <= 0.43);
  assert.ok(action.angle >= -0.065 && action.angle <= 0.065);
  assert.ok(action.spin >= -1 && action.spin <= 1);
  assert.ok(action.recognitionLatencyMs < 100);
  assert.equal(recognizer.armed, false);
  assert.equal(recognizer.acceptances, 1);
  assert.equal(motion(recognizer, {startMs: 2_000}), null);
  assert.equal(recognizer.acceptances, 1);
});

test('gentle swings work in Little Bowlers and stronger effort raises power', () => {
  const little = calibratedRecognizer({profile: 'little'});
  const gentle = motion(little, {
    startMs: 1_000,
    durationMs: 340,
    angularSpeed: 2.2,
    linearAcceleration: 1.15,
  });
  assert.ok(gentle, `Little Bowlers rejected the gentle trace as ${little.lastRejection}`);
  assert.equal(gentle.spin, 0);

  const family = calibratedRecognizer({profile: 'family'});
  const normal = motion(family, {linearAcceleration: 1.8, angularSpeed: 3.1});
  const strongRecognizer = calibratedRecognizer({profile: 'family'});
  const strong = motion(strongRecognizer, {
    linearAcceleration: 3.2,
    angularSpeed: 4.2,
    durationMs: 360,
  });
  assert.ok(normal && strong);
  assert.ok(strong.power > normal.power, `strong ${strong.power} <= normal ${normal.power}`);
});

test('rotation-only wrist flicks and fast phone turns do not deliver', () => {
  const flick = calibratedRecognizer();
  assert.equal(motion(flick, {
    durationMs: 70,
    angularSpeed: 3,
    linearAcceleration: 0,
  }), null);
  assert.equal(flick.lastRejection, 'short_motion');
  assert.equal(flick.armed, true);

  const rotation = calibratedRecognizer();
  assert.equal(motion(rotation, {
    durationMs: 280,
    angularSpeed: 5,
    linearAcceleration: 0,
  }), null);
  assert.equal(rotation.lastRejection, 'low_translation');
  assert.equal(rotation.armed, true);
});

test('an isolated linear acceleration spike cannot satisfy sustained travel', () => {
  const recognizer = calibratedRecognizer();
  frame(recognizer, 1_000 * MS, {linear: {x: 5, y: 0, z: 0}});
  for (let i = 1; i <= 30; i++) frame(recognizer, (1_000 + i * 10) * MS);
  assert.equal(recognizer.acceptances, 0);
  assert.equal(recognizer.armed, true);
  assert.ok(recognizer.rejections > 0);
});

test('candidate movement locks controls only after translation is confirmed', () => {
  const recognizer = calibratedRecognizer();
  let t = 1_000;
  const startPosition = recognizer.position;
  for (let i = 1; i <= 4; i++) {
    const angle = 3.2 * i * 0.01;
    frame(recognizer, (t + i * 10) * MS, {
      orientation: axisQuaternion('x', angle),
      gyro: {x: 3.2, y: 0, z: 0},
    });
    assert.equal(recognizer.locked, null, 'rotation alone keeps position and aim live');
  }
  for (let i = 5; i <= 12; i++) {
    const angle = 3.2 * i * 0.01;
    frame(recognizer, (t + i * 10) * MS, {
      orientation: axisQuaternion('x', angle),
      gyro: {x: 3.2, y: 0, z: 0},
      linear: {x: 2, y: 0, z: 0},
    });
  }
  assert.ok(recognizer.locked, 'sustained translation locks the pre-swing controls');
  const locked = {...recognizer.locked};
  const positionAtLock = recognizer.position;
  for (let i = 13; i <= 40; i++) {
    const angle = 3.2 * i * 0.01;
    const yaw = i > 20 ? 0.3 * (i - 20) / 20 : 0;
    frame(recognizer, (t + i * 10) * MS, {
      orientation: multiply(axisQuaternion('y', yaw), axisQuaternion('x', angle)),
      gyro: {x: 3.2, y: i > 20 ? 0.75 : 0, z: 0},
      linear: {x: 2, y: 0, z: 0},
    });
  }
  assert.equal(recognizer.position, positionAtLock);
  assert.ok(Math.abs(locked.x - startPosition) < 0.02);
});

test('backswing-like rotation without translation is rejected and can recover', () => {
  const recognizer = calibratedRecognizer({profile: 'little'});
  assert.equal(motion(recognizer, {
    durationMs: 300,
    angularSpeed: 2.5,
    angularAxis: 'x',
    linearAcceleration: 0,
  }), null);
  assert.equal(recognizer.lastRejection, 'low_translation');
  assert.equal(recognizer.armed, true);
  const accepted = motion(recognizer, {
    startMs: 2_000,
    durationMs: 340,
    angularSpeed: 2.4,
    linearAcceleration: 1.2,
  });
  assert.ok(accepted, `recovered movement rejected as ${recognizer.lastRejection}`);
});

test('a backswing followed by forward delivery remains one gesture across a short pause', () => {
  const recognizer = calibratedRecognizer({profile: 'family'});
  let action = null;
  for (let i = 1; i <= 16; i++) {
    const t = 1_000 + i * 10;
    const angle = 2 * i * 0.01;
    action = frame(recognizer, t * MS, {
      orientation: axisQuaternion('x', angle),
      gyro: {x: 2, y: 0, z: 0},
    }) || action;
  }
  for (let i = 1; i <= 5; i++) {
    action = frame(recognizer, (1_160 + i * 10) * MS, {
      orientation: axisQuaternion('x', 0.32),
    }) || action;
  }
  assert.equal(action, null, 'the backswing phase alone did not throw');
  assert.equal(recognizer.snapshot().phase, 'backswing');
  for (let i = 1; i <= 32; i++) {
    const t = 1_210 + i * 10;
    const angle = 0.32 - 3.2 * i * 0.01;
    action = frame(recognizer, t * MS, {
      orientation: axisQuaternion('x', angle),
      gyro: {x: -3.2, y: 0, z: 0},
      linear: {x: 1.8, y: 0, z: 0},
    }) || action;
  }
  for (let i = 1; i <= 18 && !action; i++) {
    action = frame(recognizer, (1_530 + i * 10) * MS, {
      orientation: axisQuaternion('x', -0.704),
    }) || action;
  }
  assert.ok(action, `forward delivery rejected as ${recognizer.lastRejection}`);
  assert.equal(recognizer.acceptances, 1);
  assert.equal(recognizer.armed, false);
});

test('stale sensor batches clear incomplete gestures without a phantom throw', () => {
  const recognizer = calibratedRecognizer();
  for (let i = 1; i <= 12; i++) {
    frame(recognizer, (1_000 + i * 10) * MS, {
      orientation: axisQuaternion('x', 3.1 * i * 0.01),
      gyro: {x: 3.1, y: 0, z: 0},
      linear: {x: 1.8, y: 0, z: 0},
    });
  }
  recognizer.addSample({
    sensor: 'gyroscope', timestampNs: 1_130 * MS,
    x: bias.x, y: bias.y, z: bias.z, queueAgeUs: 100_001,
  }, 1_130);
  assert.equal(recognizer.acceptances, 0);
  assert.equal(recognizer.droppedSamples, 1);
  assert.equal(recognizer.lastRejection, 'stale_sample');
  assert.ok(motion(recognizer, {startMs: 2_000}), 'a fresh complete gesture works after interruption');
  assert.equal(recognizer.acceptances, 1);
});

test('game epochs allow exactly one automatic delivery per shot cycle', () => {
  const recognizer = calibratedRecognizer({profile: 'family', epoch: 3});
  assert.ok(motion(recognizer));
  recognizer.setGameContext({ready: true, epoch: 3, mode: 'family'});
  assert.equal(recognizer.armed, false);
  assert.equal(motion(recognizer, {startMs: 2_000}), null);
  recognizer.setGameContext({ready: false, epoch: 3, mode: 'family'});
  recognizer.setGameContext({ready: true, epoch: 4, mode: 'family'});
  assert.equal(recognizer.armed, true);
  assert.ok(motion(recognizer, {startMs: 3_000}));
  assert.equal(recognizer.acceptances, 2);
});

test('Pro requires a deliberate lock and preserves locked direction through the swing', () => {
  const recognizer = calibratedRecognizer({profile: 'pro'});
  assert.equal(recognizer.armed, false);
  const t = 800;
  frame(recognizer, t * MS, {orientation: axisQuaternion('y', 0.18)});
  assert.equal(recognizer.arm(), true);
  const aimed = recognizer.aim();
  const action = motion(recognizer, {
    startMs: 1_000,
    durationMs: 420,
    angularSpeed: 3.5,
    linearAcceleration: 2.6,
  });
  assert.ok(action, `Pro rejected ${recognizer.lastRejection}`);
  assert.equal(action.position, aimed.x);
  assert.equal(action.angle, aimed.angle);
});

test('hook ignores preparation rotation and follows intentional release twist and handedness', () => {
  function withPrepAndSwing(handedness, releaseTwist) {
    const recognizer = calibratedRecognizer({profile: 'family'});
    recognizer.setHandedness(handedness);
    let action = null;
    // Preparation is outside the release window and must not create a large hook.
    for (let i = 1; i <= 16; i++) {
      const t = 1_000 + i * 10;
      const q = axisQuaternion('z', (handedness === 'left' ? -1 : 1) * i * 0.015);
      action = frame(recognizer, t * MS, {
        orientation: q,
        gyro: {x: 0, y: 0, z: handedness === 'left' ? -1.5 : 1.5},
      }) || action;
    }
    for (let i = 1; i <= 6; i++) {
      action = frame(recognizer, (1_160 + i * 10) * MS, {
        orientation: axisQuaternion('z', handedness === 'left' ? -0.24 : 0.24),
      }) || action;
    }
    const steps = 38, duration = steps * 10;
    for (let i = 1; i <= steps; i++) {
      const t = 1_220 + i * 10;
      const swingAngle = 2.8 * i * 0.01;
      const twistAngle = releaseTwist * Math.max(0, i - 16) * 0.01;
      const prepAngle = handedness === 'left' ? -0.24 : 0.24;
      const q = multiply(axisQuaternion('z', prepAngle + twistAngle),
        axisQuaternion('x', swingAngle));
      action = frame(recognizer, t * MS, {
        orientation: q,
        gyro: {x: 2.8, y: 0, z: i > 16 ? releaseTwist : 0},
        linear: {x: 2.2, y: 0, z: 0},
      }) || action;
    }
    for (let i = 1; i <= 22 && !action; i++) {
      action = frame(recognizer, (1_600 + i * 10) * MS, {
        orientation: multiply(axisQuaternion('z', (handedness === 'left' ? -0.24 : 0.24) + releaseTwist * 0.22),
          axisQuaternion('x', 2.8 * duration / 1000)),
      }) || action;
    }
    return action;
  }

  const prepOnly = withPrepAndSwing('right', 0);
  assert.ok(prepOnly);
  assert.ok(Math.abs(prepOnly.spin) < 0.1, `preparation created hook ${prepOnly.spin}`);
  const right = withPrepAndSwing('right', 1.6);
  const left = withPrepAndSwing('left', 1.6);
  assert.ok(right && left);
  assert.ok(right.spin > 0.1, `right release hook ${right.spin}`);
  assert.ok(left.spin < -0.1, `left release hook ${left.spin}`);
});

test('profiles change the full recognition and assistance envelope', () => {
  assert.equal(bowlingMotionProfiles.little.automatic, true);
  assert.equal(bowlingMotionProfiles.family.automatic, true);
  assert.equal(bowlingMotionProfiles.pro.automatic, false);
  assert.equal(bowlingMotionProfiles.little.spinScale, Infinity);
  assert.ok(bowlingMotionProfiles.little.minimumLinearSpeed < bowlingMotionProfiles.family.minimumLinearSpeed);
  assert.ok(bowlingMotionProfiles.pro.minimumArcRad > bowlingMotionProfiles.family.minimumArcRad);
  assert.ok(bowlingMotionProfiles.little.powerFloor > bowlingMotionProfiles.pro.powerFloor);
});
