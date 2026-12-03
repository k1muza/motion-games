import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('../assets/display/bowling-motion-recognizer.mjs', import.meta.url), 'utf8');
const page = await readFile(new URL('../assets/display/pad.html', import.meta.url), 'utf8');
const {BowlingMotionRecognizer} = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

test('existing pad page negotiates motion capabilities without a second controller route', () => {
  const script = page.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  assert.match(script, /Controller\.getCapabilities\(\)/);
  assert.match(script, /BowlingMotionRecognizer/);
  assert.doesNotMatch(page, /\/controller\/bowling-motion/);
  assert.match(page, /Keep hold of the phone\. Never release or throw it\./);
  const withoutImport = script.replace(/^\s*import \{BowlingMotionRecognizer\} from '[^']+';\r?\n/, '');
  assert.doesNotThrow(() => new Function(withoutImport));
});

function calibratedRecognizer() {
  const recognizer = new BowlingMotionRecognizer();
  recognizer.beginCalibration();
  for (let i = 0; i < 32; i++) {
    const timestampNs = i * 10_000_000;
    recognizer.addSample({sensor: 'orientation', timestampNs, x: 0, y: 0, z: 0, w: 1});
    recognizer.addSample({sensor: 'gyroscope', timestampNs, x: .01, y: -.02, z: .005, queueAgeUs: 0});
  }
  assert.equal(recognizer.finishCalibration(), true);
  return recognizer;
}

function gyro(timestampNs, x, y = 0, z = 0, queueAgeUs = 0) {
  return {sensor: 'gyroscope', timestampNs, x, y, z, queueAgeUs};
}

function swing(recognizer, startNs = 1_000_000_000, speed = 4) {
  assert.equal(recognizer.arm(), true);
  let result = null;
  for (let i = 0; i < 11; i++) {
    result = recognizer.addSample(gyro(startNs + i * 10_000_000, speed, .3, .2)) || result;
  }
  for (let i = 11; i < 15; i++) {
    result = recognizer.addSample(gyro(startNs + i * 10_000_000, .01, -.02, .005)) || result;
  }
  return result;
}

test('calibrates gyro bias and maps relative orientation to handed aim', () => {
  const recognizer = calibratedRecognizer();
  assert.equal(recognizer.calibrated, true);
  assert.ok(recognizer.noiseRms < .01);
  recognizer.addSample({sensor: 'orientation', timestampNs: 400_000_000, x: 0, y: Math.sin(.15), z: 0, w: Math.cos(.15)});
  const rightAim = recognizer.aim();
  assert.ok(rightAim.x > .15 && rightAim.x < .3);
  recognizer.setHandedness('left');
  assert.ok(recognizer.aim().x < 0);
});

test('a calibrated swing produces one bounded action and disarms', () => {
  const recognizer = calibratedRecognizer();
  const action = swing(recognizer);
  assert.ok(action);
  assert.ok(action.power > .15 && action.power <= 1);
  assert.ok(action.position >= -.43 && action.position <= .43);
  assert.ok(action.angle >= -.065 && action.angle <= .065);
  assert.ok(action.spin >= -1 && action.spin <= 1);
  assert.equal(recognizer.armed, false);
  for (let i = 0; i < 20; i++) {
    assert.equal(recognizer.addSample(gyro(1_200_000_000 + i * 10_000_000, 5)), null);
  }
});

test('sub-threshold movement does not commit a throw', () => {
  const recognizer = calibratedRecognizer();
  assert.equal(recognizer.arm(), true);
  for (let i = 0; i < 40; i++) {
    assert.equal(recognizer.addSample(gyro(1_000_000_000 + i * 10_000_000, .7, .1)), null);
  }
  assert.equal(recognizer.armed, true);
});

test('stale samples clear a candidate and cannot commit twice without re-arming', () => {
  const recognizer = calibratedRecognizer();
  assert.equal(recognizer.arm(), true);
  for (let i = 0; i < 8; i++) {
    assert.equal(recognizer.addSample(gyro(1_000_000_000 + i * 10_000_000, 4)), null);
  }
  assert.equal(recognizer.addSample(gyro(1_080_000_000, 4, 0, 0, 100_001)), null);
  for (let i = 9; i < 30; i++) {
    assert.equal(recognizer.addSample(gyro(1_000_000_000 + i * 10_000_000, .01)), null);
  }
  assert.equal(recognizer.armed, true);
  const action = swing(recognizer, 2_000_000_000);
  assert.ok(action);
  assert.equal(recognizer.armed, false);
});

