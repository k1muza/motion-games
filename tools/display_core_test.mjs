// display-core: per-game options must survive the start of a new host session, which is how the
// desktop host starts its first game (a regression: Player 2 / fighter / tennis settings were lost).
import test from 'node:test';
import assert from 'node:assert/strict';

const listeners = [];
globalThis.addEventListener = (type, fn) => { if (type === 'message') listeners.push(fn); };
globalThis.location = {origin: 'https://motiongames.example'};
// display-core's tracking watchdog must not keep the test process alive.
const setIntervalNode = globalThis.setInterval;
globalThis.setInterval = (...a) => setIntervalNode(...a).unref();
const {createDisplay} = await import('../assets/display/display-core.js');

function harness() {
  const delivered = [];
  const sent = [];
  const game = {postMessage: p => delivered.push(p.packet), dispatchEvent: e => { delivered.push(e.data.packet); return true; }};
  const frame = {src: '', contentWindow: game};
  const display = createDisplay({frame, send: message => sent.push(message), audioEnabled: false, syncDeliver: true});
  const ready = name => listeners.forEach(fn => fn({source: game, origin: location.origin, data: {channel: 'motion-games', game: name, type: 'ready'}}));
  const report = (name, type, data = {}) => listeners.forEach(fn => fn({
    source: game,
    origin: location.origin,
    data: {channel: 'motion-games', game: name, type, ...data},
  }));
  return {display, delivered, sent, frame, ready, report};
}

test('options sent after the game packet of a new session reach the game when it is ready', () => {
  const h = harness();
  h.display.packet({type: 'game', game: 'fight', revision: 0, hostSession: 'a'});
  h.display.packet({type: 'options', game: 'fight', options: {cpu: false}});
  assert.match(h.frame.src, /fight/);
  h.ready('fight');
  assert.deepEqual(h.delivered.find(p => p.type === 'options'), {type: 'options', options: {cpu: false}});
});

test('options sent before a new session are dropped (so hosts must send them after the game)', () => {
  const h = harness();
  h.display.packet({type: 'options', game: 'fight', options: {cpu: false}});
  h.display.packet({type: 'game', game: 'fight', revision: 0, hostSession: 'b'});
  h.ready('fight');
  assert.equal(h.delivered.find(p => p.type === 'options'), undefined);
});

test('options changed during play are delivered at once', () => {
  const h = harness();
  h.display.packet({type: 'game', game: 'brawl', revision: 0, hostSession: 'c'});
  h.ready('brawl');
  h.display.packet({type: 'options', game: 'brawl', options: {cpu: true, player1: 'Knight'}});
  assert.deepEqual(h.delivered.filter(p => p.type === 'options').at(-1), {type: 'options', options: {cpu: true, player1: 'Knight'}});
});

test('bowling aim-phase readiness returns to the active host with its revision', () => {
  const h = harness();
  h.display.packet({type: 'game', game: 'bowling', revision: 8, hostSession: 'motion'});
  h.report('bowling', 'bowling-state', {
    state: {phase: 'aim', mode: 'little', player: 0, epoch: 12, ready: true},
  });
  assert.deepEqual(h.sent.at(-1), {
    type: 'bowling-state',
    game: 'bowling',
    revision: 8,
    state: {phase: 'aim', mode: 'little', player: 0, epoch: 12, ready: true},
  });
});

// Regression: Sunset Strike was in the app but had no route, so the desktop and TV showed only the
// host's blank background (with the home music) instead of the game.
test('every game the app offers has a page to load', async () => {
  const {readFile} = await import('node:fs/promises');
  const {routes} = await import('../assets/display/display-core.js');
  const dart = await readFile(new URL('../lib/games.dart', import.meta.url), 'utf8');
  const ids = [...dart.matchAll(/\bid: '([a-z]+)'/g)].map(m => m[1]);
  assert.ok(ids.includes('bowling'));
  for (const id of ids) {
    assert.ok(routes[id], `no route for ${id}`);
    await readFile(new URL('../assets/display' + routes[id], import.meta.url));
    const h = harness();
    h.display.packet({type: 'game', game: id, revision: 0, hostSession: 'r-' + id});
    assert.equal(h.frame.src.split('?')[0], routes[id]);
  }
});
