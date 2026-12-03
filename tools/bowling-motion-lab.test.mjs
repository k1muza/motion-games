import assert from 'node:assert/strict';
import test from 'node:test';

import {BowlingMotionLab} from '../assets/display/bowling-motion-lab.mjs';

test('motion lab exports its JSON through the paired native file bridge', async () => {
  const previousWindow = globalThis.window;
  const requests = [];
  const messages = [];
  globalThis.window = {
    Controller: {
      files: {
        exportJson: async (name, contents) => requests.push([name, contents]),
      },
    },
  };

  try {
    const lab = Object.create(BowlingMotionLab.prototype);
    lab._log = (message) => messages.push(message);
    await lab._download({version: 1, label: 'gentle_bowling'}, 'gentle_bowling.json');

    assert.deepEqual(requests, [[
      'gentle_bowling.json',
      '{"version":1,"label":"gentle_bowling"}',
    ]]);
    assert.match(messages[0], /Shared gentle_bowling\.json/);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test('motion lab reports native export errors without claiming success', async () => {
  const previousWindow = globalThis.window;
  const messages = [];
  globalThis.window = {
    Controller: {
      files: {
        exportJson: async () => {
          const error = new Error('share sheet unavailable');
          error.code = 'EXPORT_FAILED';
          throw error;
        },
      },
    },
  };

  try {
    const lab = Object.create(BowlingMotionLab.prototype);
    lab._log = (message) => messages.push(message);
    await lab._download({version: 1}, 'recording.json');

    assert.deepEqual(messages, ['Export failed: share sheet unavailable']);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});
