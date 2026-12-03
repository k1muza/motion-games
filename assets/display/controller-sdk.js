/* Universal controller page API. Keep this file game-neutral. */
(() => {
  'use strict';

  const VERSION = 1;
  const pending = new Map();
  const listeners = new Map();
  let nextId = 0;
  const channel = window.ControllerNative;

  function makeError(code, message) {
    const error = new Error(message || code);
    error.code = code;
    return error;
  }

  function request(method, params = {}) {
    if (!channel || typeof channel.postMessage !== 'function') {
      return Promise.reject(makeError('NATIVE_BRIDGE_UNAVAILABLE', 'Open this controller in the companion app.'));
    }
    const id = `c${++nextId}`;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        pending.delete(id);
        reject(makeError('REQUEST_TIMEOUT', `The ${method} request timed out.`));
      }, 8000);
      pending.set(id, {resolve, reject, timeout});
      try {
        channel.postMessage(JSON.stringify({v: VERSION, id, method, params}));
      } catch (error) {
        clearTimeout(timeout);
        pending.delete(id);
        reject(makeError('BRIDGE_SEND_FAILED', String(error)));
      }
    });
  }

  function listen(type, callback) {
    if (typeof callback !== 'function') throw new TypeError('A listener function is required.');
    const set = listeners.get(type) || new Set();
    set.add(callback);
    listeners.set(type, set);
    return () => {
      set.delete(callback);
      if (set.size === 0) listeners.delete(type);
    };
  }

  function receive(message) {
    if (message && typeof message.id === 'string') {
      const operation = pending.get(message.id);
      if (!operation) return;
      pending.delete(message.id);
      clearTimeout(operation.timeout);
      if (message.ok === true) operation.resolve(message.value);
      else operation.reject(makeError(message.error?.code || 'NATIVE_ERROR', message.error?.message));
      return;
    }
    if (!message || typeof message.type !== 'string') return;
    for (const callback of [...(listeners.get(message.type) || [])]) {
      try { callback(message.payload); } catch (error) { setTimeout(() => { throw error; }); }
    }
  }

  const unavailable = Object.freeze({
    native: false,
    bridgeVersion: VERSION,
    platform: 'browser',
    capabilities: [],
  });

  const api = Object.freeze({
    bridgeVersion: VERSION,
    getCapabilities: () => channel ? request('capabilities.get') : Promise.resolve(unavailable),
    on: listen,
    motion: Object.freeze({
      start: options => request('motion.start', options || {}),
      stop: () => request('motion.stop'),
      onSample: callback => listen('motion.sample', batch => {
        for (const sample of batch?.samples || []) callback(sample);
      }),
      onBatch: callback => listen('motion.sample', callback),
    }),
    haptics: Object.freeze({
      trigger: (effect = 'light') => request('haptics.trigger', {effect}),
    }),
    screen: Object.freeze({
      setKeepAwake: enabled => request('screen.keepAwake', {enabled: enabled === true}),
    }),
    files: Object.freeze({
      exportJson: (name, contents) => request('files.exportJson', {name, contents}),
    }),
  });

  Object.defineProperty(window, 'Controller', {value: api, configurable: false, writable: false});
  Object.defineProperty(window, '__ControllerBridge', {value: Object.freeze({receive}), configurable: false});
  window.dispatchEvent(new Event('controllerready'));
})();
