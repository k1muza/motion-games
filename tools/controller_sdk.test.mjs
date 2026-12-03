import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const sdk = await readFile(new URL('../assets/display/controller-sdk.js', import.meta.url), 'utf8');

function createPage(withNative = true) {
  const sent = [];
  const window = {
    ControllerNative: withNative ? {postMessage: value => sent.push(JSON.parse(value))} : undefined,
    dispatchEvent() {},
    samples: [],
  };
  const context = {window, Event, setTimeout, clearTimeout};
  vm.runInNewContext(sdk, context, {filename: 'controller-sdk.js'});
  return {context, window, sent};
}

test('browser pages discover no native capabilities without changing touch compatibility', async () => {
  const {context} = createPage(false);
  const value = await vm.runInContext('window.Controller.getCapabilities()', context);
  assert.equal(value.native, false);
  assert.equal(value.platform, 'browser');
  await assert.rejects(vm.runInContext('window.Controller.motion.start({})', context), error => error.code === 'NATIVE_BRIDGE_UNAVAILABLE');
});

test('SDK requests carry bridge version and resolve through the native response channel', async () => {
  const {context, window, sent} = createPage();
  const pending = vm.runInContext('window.Controller.getCapabilities()', context);
  assert.deepEqual(sent[0], {v: 1, id: 'c1', method: 'capabilities.get', params: {}});
  window.__ControllerBridge.receive({id: sent[0].id, ok: true, value: {native: true, bridgeVersion: 1}});
  const result = await pending;
  assert.equal(result.native, true);
  assert.equal(result.bridgeVersion, 1);
});

test('sample listeners receive native batches expanded into individual records', () => {
  const {context, window} = createPage();
  vm.runInContext('window.Controller.motion.onSample(sample => window.samples.push(sample.sensor))', context);
  window.__ControllerBridge.receive({type: 'motion.sample', payload: {samples: [{sensor: 'accelerometer'}, {sensor: 'gyroscope'}]}});
  assert.deepEqual(window.samples, ['accelerometer', 'gyroscope']);
});
