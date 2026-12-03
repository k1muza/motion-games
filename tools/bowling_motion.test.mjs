import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

import {BowlingMotionRecognizer} from '../assets/display/bowling-motion-recognizer.mjs';
import {SwingTrial} from '../assets/display/bowling-swing-playground.mjs';
import {bowlingMotionProfiles} from '../assets/display/bowling-motion-recognizer.mjs';
import {replayMotionClip} from '../assets/display/bowling-motion-lab.mjs';
import {selectBowlingController,isAuthorizedBowlingAction,authorizePhoneBowlingAction,acceptBowlingTurnOnce} from '../assets/display/bowling-authority.mjs';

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
  nativeBatchAgeUs = 0,
  bridgeAgeUs = 0,
  includeOrientation = true,
  includeLinear = true,
  includeRaw = true,
  onSample = null,
} = {}) {
  const arrivalMs = timestampNs / MS;
  const send = (sample) => { onSample?.(sample, arrivalMs); return recognizer.addSample(sample, arrivalMs); };
  if (includeOrientation) send({sensor: 'orientation', timestampNs, ...orientation, queueAgeUs, nativeBatchAgeUs, bridgeAgeUs});
  if (includeRaw) send({sensor: 'accelerometer', timestampNs, ...raw, queueAgeUs, nativeBatchAgeUs, bridgeAgeUs});
  if (includeLinear) send({sensor: 'linearAcceleration', timestampNs, ...linear, queueAgeUs, nativeBatchAgeUs, bridgeAgeUs});
  return send({
    sensor: 'gyroscope', timestampNs,
    x: gyro.x + bias.x, y: gyro.y + bias.y, z: gyro.z + bias.z,
    queueAgeUs, nativeBatchAgeUs, bridgeAgeUs,
  }, arrivalMs);
}

function calibratedRecognizer({profile = 'family', ready = true, epoch = 1,
  arm = profile !== 'pro'} = {}) {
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
  assert.equal(recognizer.finishCalibration(390), true);
  if (arm && ready) assert.equal(recognizer.arm(), true);
  return recognizer;
}

function motion(recognizer, {
  startMs = 1_000,
  durationMs = 360,
  angularSpeed = 3.1,
  angularAxis = 'x',
  linearAcceleration = 1.8,
  linearAxis = 'z',
  forward = true,
  twistSpeed = 0,
  tiltYaw = 0,
  repeatContext = false,
  onSample = null,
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
    linear[linearAxis] = (forward ? -1 : 1) * linearAcceleration;
    action = frame(recognizer, t * MS, {orientation: q, gyro, linear, onSample}) || action;
    if (repeatContext) recognizer.setGameContext({
      ready: recognizer.gameReady,
      epoch: recognizer.gameEpoch,
      mode: recognizer.profileName,
    });
  }
  const finalAngle = angularSpeed * steps * 0.01;
  const finalTwist = twistSpeed * steps * 0.01;
  const finalQ = multiply(axisQuaternion('y', tiltYaw),
    multiply(axisQuaternion('z', finalTwist), axisQuaternion(angularAxis, finalAngle)));
  for (let i = 1; i <= 24 && !action; i++) {
    const t = startMs + (steps + i) * 10;
    action = frame(recognizer, t * MS, {orientation: finalQ, onSample}) || action;
  }
  return action;
}

test('the paired page keeps the existing controller route and loads the shared recognizer lab', () => {
  const script = page.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  assert.match(page, /Keep hold of the phone\. Use a comfortable, controlled movement\./);
  assert.match(script, /Controller\.motion\.onBatch\(onMotionBatch\)/);
  assert.match(script, /recognizer\.interrupt\('dropped_samples'/);
  assert.match(script, /new BowlingMotionLab/);
  assert.doesNotMatch(page, /\/controller\/bowling-motion/);
  assert.match(labSource, /new BowlingMotionRecognizer\(\)/);
  assert.match(labSource, /replay\.addSample\(sample, sampleArrival\(sample\)\)/);
  assert.match(labSource, /this\.root\.hidden \|\| arrivalMs - this\.lastRender < 80/);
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

test('bowling authority selects shared/separate controllers and rejects stale or duplicate actions', () => {
  const p1={tracked:true,calibrated:true,pad:true,controllerSlot:0};
  const p2={tracked:true,calibrated:true,pad:true,controllerSlot:1};
  const separate={...p1,p2,controllerMode:'separate',controllerSlot:-1};
  assert.equal(selectBowlingController(separate,1).source,p2);
  const shared={...p1,p2,controllerMode:'shared',controllerSlot:1};
  assert.equal(selectBowlingController(shared,0).source,p2);
  const action={id:10,source:'phone',controllerSlot:1,deliveryId:10,matchEpoch:4,player:1,turnEpoch:12};
  const valid={packetSource:p2,action,mode:'separate',controllerSlot:-1,player:1,matchEpoch:4,turnEpoch:12,phase:'aim',expectedPhase:'aim'};
  assert.equal(isAuthorizedBowlingAction(valid),true);
  assert.equal(isAuthorizedBowlingAction({...valid,packetSource:p1}),false);
  assert.equal(isAuthorizedBowlingAction({...valid,action:{...action,player:0}}),false);
  assert.equal(isAuthorizedBowlingAction({...valid,action:{...action,matchEpoch:3}}),false);
  assert.equal(isAuthorizedBowlingAction({...valid,action:{...action,turnEpoch:11}}),false);
  assert.equal(isAuthorizedBowlingAction({...valid,phase:'result'}),false);
  const camera={tracked:true,calibrated:true,pad:false};
  const cameraAction={...action,source:'camera',controllerSlot:-1};
  assert.equal(isAuthorizedBowlingAction({...valid,packetSource:camera,action:cameraAction,mode:'camera'}),true);
  const ledger=new Set(),turn={matchEpoch:4,turnEpoch:12,player:1};
  assert.equal(acceptBowlingTurnOnce(ledger,turn),true);
  assert.equal(acceptBowlingTurnOnce(ledger,turn),false);
  assert.equal(acceptBowlingTurnOnce(ledger,{...turn,turnEpoch:13}),true);
});

test('host authorizes phone commands against their original context and supplies the Pro delivery alias', () => {
  const context={phase:'result',mode:'pro',player:2,matchEpoch:91,turnEpoch:34,ready:false};
  const advance={id:504,deliveryId:504,matchEpoch:91,player:2,turnEpoch:34,controllerSlot:1};
  const authorized=authorizePhoneBowlingAction(advance,{context,slot:1,expectedSlot:1,kind:'advance'});
  assert.deepEqual(authorized,{...advance,source:'phone'});
  assert.equal(authorizePhoneBowlingAction({...advance,deliveryId:undefined},{context,slot:1,expectedSlot:1,kind:'advance'}),null);
  assert.equal(authorizePhoneBowlingAction({...advance,turnEpoch:33},{context,slot:1,expectedSlot:1,kind:'advance'}),null);
  assert.equal(authorizePhoneBowlingAction(advance,{context,slot:1,expectedSlot:0,kind:'advance'}),null);
  assert.equal(authorizePhoneBowlingAction(advance,{context:{...context,phase:'aim'},slot:1,expectedSlot:1,kind:'advance'}),null);
});

test('all motion modes require an explicit ready tap after calibration', () => {
  for (const profile of ['little', 'family']) {
    const recognizer = calibratedRecognizer({profile, arm: false});
    assert.equal(recognizer.calibrated, true);
    assert.equal(recognizer.armed, false);
    assert.equal(recognizer.arm(), true);
  }
  const pro = calibratedRecognizer({profile: 'pro', arm: false});
  assert.equal(pro.calibrated, true);
  assert.equal(pro.armed, false);
  assert.equal(pro.arm(), true);

  const waiting = calibratedRecognizer({profile: 'pro', ready: false});
  assert.equal(waiting.arm(), false);
  waiting.setGameContext({ready: true, epoch: 1, mode: 'pro'});
  assert.equal(waiting.arm(), true);
});

test('calibration rejects missing or moving essential sensor data', () => {
  const missingOrientation = new BowlingMotionRecognizer();
  missingOrientation.setGameContext({ready:true,epoch:1,mode:'family'});
  missingOrientation.beginCalibration();
  for(let i=0;i<40;i++){
    const timestampNs=i*10*MS;
    missingOrientation.addSample({sensor:'gyroscope',timestampNs,...bias},i*10);
    missingOrientation.addSample({sensor:'linearAcceleration',timestampNs,x:0,y:0,z:0},i*10);
  }
  assert.equal(missingOrientation.finishCalibration(390),false);
  assert.equal(missingOrientation.calibrationFailureReason,'orientation_samples_missing');

  const moving = new BowlingMotionRecognizer();
  moving.setGameContext({ready:true,epoch:1,mode:'family'});
  moving.beginCalibration();
  for(let i=0;i<40;i++){
    const timestampNs=i*10*MS;
    moving.addSample({sensor:'orientation',timestampNs,...identity},i*10);
    moving.addSample({sensor:'linearAcceleration',timestampNs,x:.7,y:0,z:0},i*10);
    moving.addSample({sensor:'gyroscope',timestampNs,...bias},i*10);
  }
  assert.equal(moving.finishCalibration(390),false);
  assert.equal(moving.calibrationFailureReason,'acceleration_motion_detected');
  assert.equal(moving.armed,false);
});

test('calibration rejects a dropped batch or sensor gap instead of succeeding with mixed windows', () => {
  const recognizer = new BowlingMotionRecognizer();
  recognizer.setGameContext({ready:true,epoch:1,mode:'family'});
  recognizer.beginCalibration();
  for(let i=0;i<20;i++)frame(recognizer,i*10*MS);
  recognizer.interrupt('dropped_samples',4);
  for(let i=20;i<40;i++)frame(recognizer,i*10*MS);
  assert.equal(recognizer.finishCalibration(390),false);
  assert.equal(recognizer.calibrationFailureReason,'calibration_interrupted');
  assert.equal(recognizer.armed,false);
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
  assert.equal(recognizer.finishCalibration(390), true);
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
  const recognizer = calibratedRecognizer({arm:false});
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
  assert.equal(recognizer.armed, false);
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

test('unarmed yaw and lateral acceleration stay positioning, never swing recognition', () => {
  const recognizer = calibratedRecognizer({profile: 'family',arm:false});
  const targetYaw = 25 * Math.PI / 180;
  const yawRate = targetYaw / 0.6;
  for (let i = 1; i <= 60; i++) {
    const orientation = axisQuaternion('y', targetYaw * i / 60);
    frame(recognizer, (400 + i * 10) * MS, {
      orientation,
      gyro: {x: 0, y: yawRate, z: 0},
      linear: i <= 15
        ? rotateVector(conjugate(orientation), {x: 0.65, y: 0, z: 0})
        : {x: 0, y: 0, z: 0},
    });
  }
  for (let i = 1; i <= 90; i++) {
    frame(recognizer, (1_000 + i * 10) * MS, {
      orientation: axisQuaternion('y', targetYaw),
    });
  }

  assert.equal(recognizer.locked, null, 'lateral positioning is not a swing lock');
  assert.equal(recognizer.acceptances, 0, 'positioning does not deliver a ball');
  assert.equal(recognizer.telemetry().gestureStage, 0,
    'yaw plus lateral acceleration is not shown as swing preparation');
  assert.ok(recognizer.position > 0.10, `position ${recognizer.position}`);
  assert.ok(Math.abs(recognizer._positionNeutralYaw) < 0.05,
    'a rejected positioning candidate must not rebase the yaw neutral');
});

test('tilt changes while the game is not ready establish a fresh aim baseline', () => {
  const recognizer = calibratedRecognizer({ready:false});
  for(let i=1;i<=50;i++)frame(recognizer,(400+i*10)*MS,{
    orientation:axisQuaternion('y',.42),
    gyro:{x:0,y:.84,z:0},
  });
  assert.equal(recognizer.position,0);
  assert.equal(recognizer.arm(),false);
  recognizer.setGameContext({ready:true,epoch:1,mode:'family'});
  const before=recognizer.aim();
  for(let i=1;i<=40;i++)frame(recognizer,(900+i*10)*MS,{
    orientation:axisQuaternion('y',.42),
  });
  assert.ok(Math.abs(recognizer.position-before.x)<.002);
  assert.ok(Math.abs(recognizer.aim().angle-before.angle)<.002);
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

test('the same reversed angular and translational trace is not a delivery', () => {
  const recognizer = calibratedRecognizer({profile: 'family'});
  const action = motion(recognizer, {
    angularSpeed: -3.1,
    linearAcceleration: 1.8,
    forward: false,
  });
  assert.equal(action, null);
  assert.equal(recognizer.acceptances, 0);
  assert.ok(['wrong_direction', 'insufficient_forward_travel'].includes(recognizer.lastRejection));
  assert.equal(recognizer.armed, true);
});

test('a lateral body move with rotation is rejected as non-delivery motion', () => {
  const recognizer = calibratedRecognizer({profile: 'little'});
  assert.equal(motion(recognizer, {
    durationMs: 360,
    angularSpeed: 2.4,
    linearAxis: 'x',
    linearAcceleration: 1.4,
  }), null);
  assert.equal(recognizer.acceptances, 0);
  assert.ok(['low_translation', 'wrong_direction', 'insufficient_forward_travel'].includes(recognizer.lastRejection));
  assert.equal(recognizer.armed, true);
});

test('a short wrist flick with real forward acceleration still does not deliver', () => {
  const recognizer = calibratedRecognizer({profile:'little'});
  assert.equal(motion(recognizer,{durationMs:70,angularSpeed:3,linearAcceleration:1.8}),null);
  assert.equal(recognizer.acceptances,0);
  assert.equal(recognizer.armed,true);
});

test('redundant readiness messages throughout a gesture preserve recognition and aim', () => {
  const recognizer = calibratedRecognizer({profile: 'family'});
  const action = motion(recognizer, {repeatContext: true});
  assert.ok(action, `idempotent context update interrupted it: ${recognizer.lastRejection}`);
  assert.equal(recognizer.acceptances, 1);
  assert.equal(recognizer.armed, false);
});

test('version 2 motion clips replay with live-equivalent results and enforce exact delivery counts', () => {
  const live = new BowlingMotionRecognizer();
  live.setGameContext({ready: true, epoch: 1, mode: 'family'});
  live.beginCalibration();
  const calibrationSamples = [];
  for (let i = 0; i < 40; i++) {
    frame(live, i * 10 * MS, {onSample: (sample, arrivalMs) =>
      calibrationSamples.push({...sample, arrivalOffsetMs: arrivalMs})});
  }
  assert.equal(live.finishCalibration(390), true);
  const initialState = live.exportReplayState();
  assert.equal(live.arm(),true);
  const events = [{type:'arm'}];
  const action = motion(live, {startMs:400,onSample: (sample, arrivalMs) => events.push({
    type: 'sample',
    sample: {...sample, arrivalOffsetMs: arrivalMs - 400},
  })});
  assert.ok(action);
  const clip = {
    version: 2,
    label: 'normal_bowling',
    profile: 'family',
    handedness: 'right',
    readyAtStart: true,
    epochAtStart: 1,
    initialState,
    calibrationSamples,
    calibrationFinishedOffsetMs:390,
    initialCalibrationSucceeded:true,
    events,
    expectedDeliveries: 1,
    liveDeliveries: [{power: action.power, position: action.position, angle: action.angle, spin: action.spin}],
  };
  const replay = replayMotionClip(clip);
  assert.equal(replay.pass, true, replay.lastRejection || 'live/replay mismatch');
  assert.equal(replay.actions.length, 1);
  assert.equal(replay.equivalentToLive, true);
  const transitioned=replayMotionClip({...clip,events:[
    {type:'context',context:{ready:false,epoch:1,mode:'family'}},
    {type:'context',context:{ready:true,epoch:2,mode:'family'}},
    {type:'disarm',reason:'cancel'},
    {type:'arm'},
    ...events,
  ]});
  assert.equal(transitioned.pass,true,transitioned.lastRejection||'context and arm replay diverged');
  assert.equal(transitioned.actions.length,1);
  assert.equal(transitioned.calibrationEquivalent,true);

  const interruptedEvents=[...events.slice(0,80),
    {type:'interrupt',reason:'dropped_samples',count:5},...events.slice(80)];
  const interrupted=replayMotionClip({...clip,label:'interrupted_motion',expectedDeliveries:0,
    liveDeliveries:[],events:interruptedEvents});
  assert.equal(interrupted.pass,true,interrupted.lastRejection||'interruption replay diverged');
  assert.equal(interrupted.actions.length,0);
  assert.equal(interrupted.recognizer.droppedSamples,5);

  const staleCalibration=replayMotionClip({...clip,calibrationFinishedOffsetMs:600});
  assert.equal(staleCalibration.error,'calibration_unusable');

  const duplicateEvents = events.map((event) => event.type !== 'sample' ? event : ({
    type:event.type,
    sample:{...event.sample,timestampNs:event.sample.timestampNs+2_000*MS,
      arrivalOffsetMs:event.sample.arrivalOffsetMs+2_000},
  }));
  const duplicate = replayMotionClip({...clip, events:[...events,
    {type:'context', context:{ready:true, epoch:2, mode:'family'}}, ...duplicateEvents]});
  assert.equal(duplicate.actions.length, 2);
  assert.equal(duplicate.pass, false, 'two deliveries cannot pass a one-delivery recording');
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

test('an isolated lateral acceleration spike cannot satisfy forward travel', () => {
  const recognizer = calibratedRecognizer();
  frame(recognizer, 1_000 * MS, {linear: {x: 5, y: 0, z: 0}});
  for (let i = 1; i <= 30; i++) frame(recognizer, (1_000 + i * 10) * MS);
  assert.equal(recognizer.acceptances, 0);
  assert.equal(recognizer.armed, true);
  assert.equal(recognizer.lastAction, null);
});

test('positioning stays responsive before ready and the ready tap locks it for the swing', () => {
  const recognizer = calibratedRecognizer({arm:false});
  for(let i=1;i<=40;i++)frame(recognizer,(400+i*10)*MS,{
    orientation:axisQuaternion('y',.38*i/40),gyro:{x:0,y:.95,z:0},
  });
  for(let i=1;i<=30;i++)frame(recognizer,(800+i*10)*MS,{
    orientation:axisQuaternion('y',.38),
  });
  const selected=recognizer.aim();
  assert.ok(selected.x>.015);
  assert.equal(recognizer.locked,null);
  assert.equal(recognizer.arm(),true);
  assert.deepEqual(recognizer.locked,{x:selected.x,angle:selected.angle});
  const locked={...recognizer.locked};
  const action=motion(recognizer,{startMs:1_200,tiltYaw:.3});
  assert.ok(action,`ready swing rejected as ${recognizer.lastRejection}`);
  assert.equal(action.position,locked.x);
  assert.equal(action.angle,locked.angle);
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
      linear: {x: 0, y: 0, z: 0.8},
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
      linear: {x: 0, y: 0, z: -1.8},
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
      linear: {x: 0, y: 0, z: -1.8},
    });
  }
  recognizer.addSample({
    sensor: 'gyroscope', timestampNs: 1_130 * MS,
    x: bias.x, y: bias.y, z: bias.z, queueAgeUs: 200_001,
  }, 1_130);
  assert.equal(recognizer.acceptances, 0);
  assert.ok(recognizer.droppedSamples >= 1);
  assert.equal(recognizer.lastRejection, 'stale_sample');
  assert.ok(motion(recognizer, {startMs: 2_000}), 'a fresh complete gesture works after interruption');
  assert.equal(recognizer.acceptances, 1);
});

test('native batch and bridge age both reject stale input before it can complete a gesture', () => {
  for (const age of [{nativeBatchAgeUs: 200_000}, {bridgeAgeUs: 500_000}]) {
    const recognizer = calibratedRecognizer();
    const action = frame(recognizer, 1_000 * MS, {
      orientation: axisQuaternion('x', 0.35),
      gyro: {x: 3.1, y: 0, z: 0},
      linear: {x: 0, y: 0, z: -1.8},
      ...age,
    });
    assert.equal(action, null);
    assert.equal(recognizer.acceptances, 0);
    assert.equal(recognizer.lastRejection, 'stale_sample');
  }
});

test('missing orientation or acceleration interrupts the active sensor window', () => {
  for (const missing of ['orientation', 'acceleration']) {
    const recognizer = calibratedRecognizer();
    let action = null;
    for (let i = 1; i <= 22 && !action; i++) {
      action = frame(recognizer, (390 + i * 10) * MS, {
        gyro: {x: 3.1, y: 0, z: 0},
        linear: {x: 0, y: 0, z: -1.8},
        includeOrientation: missing !== 'orientation',
        includeLinear: missing !== 'acceleration',
        includeRaw: missing !== 'acceleration',
      });
    }
    assert.equal(action, null);
    assert.equal(recognizer.acceptances, 0);
    assert.ok(['missing_sensor_data', 'sensor_gap'].includes(recognizer.lastRejection));
  }
});

test('a fresh raw accelerometer cannot hide a missing calibrated linear-acceleration stream', () => {
  const recognizer=calibratedRecognizer();
  let action=null;
  for(let i=1;i<=24&&!action;i++)action=frame(recognizer,(390+i*10)*MS,{
    orientation:axisQuaternion('x',.25+i*.025),
    gyro:{x:3.1,y:0,z:0},
    linear:{x:0,y:0,z:-1.8},
    includeLinear:false,
    includeRaw:true,
  });
  assert.equal(action,null);
  assert.equal(recognizer.acceptances,0);
  assert.equal(recognizer.lastRejection,'missing_sensor_data');
});

test('an interruption drops a partial swing and preserves the ready aim for retry', () => {
  const recognizer=calibratedRecognizer();
  for(let i=1;i<=12;i++)frame(recognizer,(1000+i*10)*MS,{
    orientation:axisQuaternion('x',3.1*i*.01),gyro:{x:3.1,y:0,z:0},
    linear:{x:0,y:0,z:-1.8},
  });
  assert.ok(recognizer.locked);
  const before=recognizer.position,locked={...recognizer.locked};
  recognizer.interrupt('app_interruption');
  assert.deepEqual(recognizer.locked,locked);
  assert.equal(recognizer.snapshot().gesture,null);
  assert.equal(recognizer.position,locked.x);
  assert.ok(Math.abs(recognizer.position-before)<0.02);
  assert.equal(recognizer.armed,true);
});

test('each shot cycle requires one deliberate ready tap and cannot rearm in the same epoch', () => {
  const recognizer = calibratedRecognizer({profile: 'family', epoch: 3, arm: false});
  assert.equal(recognizer.armed, false);
  assert.equal(recognizer.arm(), true);
  assert.ok(motion(recognizer));
  recognizer.setGameContext({ready: true, epoch: 3, mode: 'family'});
  assert.equal(recognizer.armed, false);
  assert.equal(recognizer.arm(), false);
  assert.equal(motion(recognizer, {startMs: 2_000}), null);
  recognizer.setGameContext({ready: false, epoch: 3, mode: 'family'});
  recognizer.setGameContext({ready: true, epoch: 4, mode: 'family'});
  assert.equal(recognizer.armed, false);
  assert.equal(recognizer.arm(), true);
  assert.ok(motion(recognizer, {startMs: 3_000}));
  assert.equal(recognizer.acceptances, 2);
});

test('manual Pro arming cannot create a second delivery in the same turn epoch', () => {
  const recognizer = calibratedRecognizer({profile: 'pro', epoch: 9});
  assert.equal(recognizer.arm(), true);
  assert.ok(motion(recognizer));
  assert.equal(recognizer.arm(), false);
  recognizer.setGameContext({ready: false, epoch: 9, mode: 'pro'});
  recognizer.setGameContext({ready: true, epoch: 9, mode: 'pro'});
  assert.equal(recognizer.arm(), false);
  recognizer.setGameContext({ready: true, epoch: 10, mode: 'pro'});
  assert.equal(recognizer.arm(), true);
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
        linear: {x: 0, y: 0, z: -2.2},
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
  assert.equal(bowlingMotionProfiles.little.spinScale, Infinity);
  assert.ok(bowlingMotionProfiles.little.minimumLinearSpeed < bowlingMotionProfiles.family.minimumLinearSpeed);
  assert.ok(bowlingMotionProfiles.pro.minimumArcRad > bowlingMotionProfiles.family.minimumArcRad);
  assert.ok(bowlingMotionProfiles.little.powerFloor > bowlingMotionProfiles.pro.powerFloor);
  assert.ok(bowlingMotionProfiles.little.positionDeadZone > bowlingMotionProfiles.family.positionDeadZone);
  assert.ok(bowlingMotionProfiles.family.positionDeadZone > bowlingMotionProfiles.pro.positionDeadZone);
  assert.ok(bowlingMotionProfiles.little.positionRate < bowlingMotionProfiles.family.positionRate);
  assert.ok(bowlingMotionProfiles.family.positionRate < bowlingMotionProfiles.pro.positionRate);
});


test('swing playground captures physical-test evidence without a live game context', () => {
  const trial = new SwingTrial();
  const sink = {addSample: (sample, now) => trial.sample(sample, now)};
  trial.beginCalibration(0, 'little');
  for(let i=0;i<130;i++) frame(sink,i*10*MS);
  assert.equal(trial.finishCalibration(1300),true);
  assert.equal(trial.begin('normal',1310),true);
  const action = motion(sink,{startMs:1320});
  assert.ok(action,'synthetic swing recognized through the capture harness');
  for(let i=200;i<=530;i++) frame(sink,i*10*MS,{orientation:axisQuaternion('x',3.1*.36)});
  const result=trial.finish(5310);
  assert.equal(result.outcome,'pass');
  assert.equal(result.actions.length,1);
  assert.ok(result.samples.length>100);
  assert.ok(result.actions[0].power>0);
  assert.equal(trial.begin('idle',5320),true);
  for(let i=532;i<=931;i++) frame(sink,i*10*MS,{orientation:axisQuaternion('x',3.1*.36)});
  assert.equal(trial.finish(9320).outcome,'pass');
  assert.equal(trial.begin('normal',9330),true);
  assert.equal(trial.finish(13330).outcome,'inconclusive');
  assert.equal(trial.dataset().attempts.length,3);
  assert.equal(trial.dataset().attempts[0].calibration.success,true);
});

test('swing playground retains failed calibration and unarmed raw samples',()=>{
  const trial=new SwingTrial();
  trial.beginCalibration(0,'little');
  assert.equal(trial.finishCalibration(1300),false);
  assert.equal(trial.begin('gentle',1310),true);
  trial.sample({sensor:'gyroscope',timestampNs:1320*MS,x:1,y:0,z:0},1320);
  const attempt=trial.finish(5310);
  assert.equal(attempt.outcome,'inconclusive');
  assert.equal(attempt.armedAtStart,false);
  assert.equal(attempt.samples.length,1);
  assert.equal(trial.dataset().calibration.success,false);
});
