// Desktop game host (main thread). Owns the camera stream and pose worker, hosts the game iframe through
// the shared display core, and talks to the Flutter shell over the WebView2 message channel.
// Pose inference runs here, frame-synchronously, or in pose_worker.js (see pose_pipeline.js).
import {createDisplay} from '/display-core.js';
import {authorizePhoneBowlingAction} from '/bowling-authority.mjs';

const $ = id => document.getElementById(id);
const body = document.body, frame = $('game'), video = $('video'), canvas = $('skeleton'), ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
const native = window.chrome?.webview;
const outbox = [];
const abs = () => performance.timeOrigin + performance.now();

// ---------------------------------------------------------------- Flutter channel
function toShell(m) { if (native) native.postMessage(m); else { outbox.push(m); if (outbox.length > 500) outbox.shift(); } }

let settings = {game: 'fight', assisted: false, rightHand: true, swingSensitivity: 1, movementSensitivity: 1,
  movementControl: 'relative', relativeMode: 'shoulders', suppressMovement: true, pip: true, skeleton: true, diagnostics: false};
let view = 'idle', game = null, revision = 0, paused = false, gameReady = false, live = false, lastStatus = null;
const hostSession = Math.random().toString(16).slice(2) + Date.now().toString(16);
let bowlingState = null, hostDeliveryId = 0;

// ---------------------------------------------------------------- Game display (shared with the TV)
const display = createDisplay({frame, send: m => {
  if (m.type === 'telemetry') toShell({type: 'telemetry', data: m.data});
  if (m.type === 'golf-state') toShell({type: 'golfState', state: m.state});
  if (m.type === 'bowling-state') { bowlingState = m.state; toShell({type: 'bowlingState', state: m.state}); }
 },
  onReady: g => { gameReady = true; hookGameKeys(); toShell({type: 'gameReady', game: g}); sendPause(); },
  onWait: () => { bowlingState = null; }, query: () => gameQuery, syncDeliver: true,
  // Smash Tennis snapshots for a TV showing the match from Player 2's end (relayed by Flutter).
  onMirror: data => toShell({type: 'mirror', data})});
let gameQuery = params.get('quality') || '';
display.connected();
function hookGameKeys() {
  // The game iframe is same-origin: listen for shell keys there too, since it has focus during play.
  try { frame.contentWindow.addEventListener('keydown', onKey, true); } catch {}
}
// Casting (Google Cast from Windows): the game runs on the TV, loaded from the app's display server.
// This page keeps the camera and recognition; game-bound packets go to Flutter, which relays them.
let remote = false;
function toGame(p) { if (remote) toShell({type: 'tv', packet: p}); else display.packet(p); }
function deliverGame() { toGame({type: 'game', game, revision, hostSession}); }
function sendPause() { if (game) toGame({type: 'pause', game, paused: paused || view !== 'play'}); }

// ---------------------------------------------------------------- Pose pipeline
// 'sync' (default): inference on this thread, once per new camera frame, interleaved with game rendering.
// 'worker': decoupled inference in pose_worker.js. Both run pose_pipeline.js; see that file for measurements.
const pipelineMode = params.get('pipeline') === 'worker' ? 'worker' : 'sync';
let model = 'loading', delegate = '—', backend = null;
function onPipeline(d) {
  switch (d.type) {
    case 'motion': inFlight = false; onMotion(d); break;
    case 'skipped': inFlight = false; break;
    case 'status': lastStatus = d; onStatus(d); break;
    case 'event': onEvent(d); break;
    case 'landmarks': drawSkeleton(d.points); break;
    case 'perf': posePerf = {...d, pipeline: pipelineMode}; toShell({type: 'perf', pose: posePerf, render: renderPerf, latency: latencyStats(), ...(settings.diagnostics ? {player: gameState()?.players?.[0]?.x} : {})}); updateHud(); break;
    case 'ready': model = 'ready'; delegate = d.delegate; toShell({type: 'model', state: 'ready', delegate: d.delegate, loadMs: d.loadMs, pipeline: pipelineMode}); break;
    case 'configured': if (d.result?.reset) calibrate(view === 'play' ? 2500 : 600); break;
    case 'error':
      toShell({type: 'error', stage: d.stage, message: d.message});
      if (d.stage === 'init') modelFailed(d.message);
      break;
    case 'log': console.warn(d.message); toShell({type: 'log', message: d.message}); break;
  }
}
function modelFailed(message) {
  model = 'error'; toShell({type: 'model', state: 'error', message});
  showFault('Motion tracking unavailable', 'The pose model could not start on this computer: ' + message);
}
const loadScript = src => new Promise((resolve, reject) => { const el = document.createElement('script'); el.src = src; el.onload = resolve; el.onerror = () => reject(Error('Could not load ' + src)); document.head.append(el); });
function createWorkerBackend() {
  const worker = new Worker('pose_worker.js');
  worker.onerror = e => modelFailed(e.message || 'Pose worker failed to start');
  worker.onmessage = e => onPipeline(e.data);
  const send = (m, t) => worker.postMessage(m, t || []);
  return {
    init: (base, d) => send({type: 'init', base, delegate: d}),
    configure: s => send({type: 'configure', settings: s}),
    calibrate: ms => send({type: 'calibrate', delayMs: ms}),
    setLandmarks: on => send({type: 'landmarks', enabled: on}),
    setPaused: p => send({type: 'pause', paused: p}),
    stopStream: () => send({type: 'stopStream'}),
    streamStarted: () => {},
    // One frame in flight: the worker answers every bitmap with 'motion' or 'skipped'.
    async frame() {
      if (inFlight && performance.now() - inFlightAt < 1000) return;
      inFlight = true; inFlightAt = performance.now();
      try { const bitmap = await createImageBitmap(video); send({type: 'bitmap', bitmap}, [bitmap]); } catch { inFlight = false; }
    },
  };
}
async function createSyncBackend() {
  window.exports = {}; window.module = {exports: window.exports};
  await loadScript('vendor/mediapipe/vision_bundle.js');
  await loadScript('motion_bridge.js');
  // dart2js runs main() from a timer after loading; wait until the bridge has registered itself.
  for (let i = 0; i < 100 && !window.motionProcess; i++) await new Promise(r => setTimeout(r, 10));
  await loadScript('pose_pipeline.js');
  const p = window.createPosePipeline(onPipeline);
  return {
    init: async (base, d) => { try { onPipeline({type: 'ready', ...(await p.init(base, d))}); } catch (e) { onPipeline({type: 'error', stage: 'init', message: String(e?.message || e)}); } },
    configure: s => onPipeline({type: 'configured', result: p.configure(s)}),
    calibrate: ms => p.calibrate(ms),
    setLandmarks: on => p.setLandmarks(on),
    setPaused: v => p.setPaused(v),
    stopStream: () => p.stopStream(),
    streamStarted: () => p.streamStarted(),
    // Runs inside requestVideoFrameCallback, before the game's animation frame, so the game acts on
    // this input in the same rendered frame.
    frame() { p.process(video, video.videoWidth, video.videoHeight); },
  };
}
const wantLandmarks = () => settings.skeleton && (view === 'setup' || (view === 'play' && (settings.pip || remote)));
let calibrateUntil = 0, backendQueue = [];
// Commands issued before the backend loads are replayed once it exists.
const pose = new Proxy({}, {get: (_, key) => (...args) => backend ? backend[key](...args) : backendQueue.push([key, args])});
(async () => {
  try { backend = pipelineMode === 'worker' ? createWorkerBackend() : await createSyncBackend(); }
  catch (e) { modelFailed(String(e?.message || e)); return; }
  for (const [key, args] of backendQueue) backend[key](...args);
  backendQueue = [];
  backend.init(new URL('./', location.href).href, params.get('delegate') || 'auto');
})();
function configureWorker() { pose.configure(settings); pose.setLandmarks(wantLandmarks()); }
configureWorker();
function calibrate(delayMs) { pose.calibrate(delayMs); live = false; calibrateUntil = performance.now() + delayMs; updateBanner(); }

function onMotion(d) {
  if (!game || view !== 'play') return;
  const {shot, ...p} = d.packet;
  live = p.tracked && p.calibrated;
  pose1 = p;
  if (gameHasDepth && typeof d.z === 'number') pose1.z = d.z;
  // With a phone controller for Player 1 the camera does not drive the game.
  if (padPlayers[0]) return;
  sendMotion(shot ? {shot} : {});
  deliverLag.push(abs() - d.t);
  if (deliverLag.length > 120) deliverLag.shift();
}
let gameHasDepth = false;

// ---------------------------------------------------------------- Phone controllers
// A player can use a browser phone controller (touch) instead of the webcam: Player 2 always, Player 1
// optionally. Flutter forwards each phone's held movement and guard, and each tap as a shot. A phone
// player is "tracked" while their phone is connected; Player 2's presence (`p2`) replaces the CPU.
let pose1 = {tracked: false, calibrated: false, x: 0};
let padPlayers = [false, false];
const defaultBowling = () => ({x: 0, angle: 0, power: .72, spin: 0, motion: 0, yaw: 0, pitch: 0, roll: 0, armed: 0, energy: 0, gestureStage: 0, progress: 0});
const padState = [0, 1].map(() => ({connected: false, move: 'neutral', guard: false, golf: null, bowling: defaultBowling()}));
function padPacket(i, shot, advance) {
  const s = padState[i];
  return {tracked: s.connected, calibrated: s.connected, pad: true, padSlot: i, controllerSlot: i,
    x: 0, move: s.move, guard: s.connected && s.guard, bowling: s.bowling, ...(game==='golf'?{golf:s.golf}:{}),
    ...(shot ? {shot} : {}), ...(advance ? {advance} : {})};
}
function sendMotion({shot = null, shot2 = null, advance = null, advance2 = null} = {}) {
  const phoneCount = padPlayers.filter(Boolean).length;
  const controllerMode = phoneCount > 1 ? 'separate' : phoneCount === 1 ? 'shared' : 'camera';
  const controllerSlot = phoneCount === 1 ? padPlayers.findIndex(Boolean) : -1;
  const context = bowlingState || {};
  const stampCamera = value => value && game === 'bowling' ? {
    ...value,
    id: ++hostDeliveryId,
    deliveryId: hostDeliveryId,
    matchEpoch: context.matchEpoch,
    player: context.player,
    turnEpoch: context.turnEpoch ?? context.epoch,
    source: 'camera',
  } : value;
  const primaryShot = padPlayers[0] ? shot : stampCamera(shot);
  const packet = {type: 'motion', game, revision,
    ...(game === 'bowling' ? {controllerMode, controllerSlot} : {}),
    ...(padPlayers[0] ? padPacket(0, shot, advance) : {...pose1,
      ...(primaryShot ? {shot: primaryShot} : {}), ...(advance ? {advance} : {})})};
  if (padPlayers[1]) packet.p2 = padPacket(1, shot2, advance2);
  if (paused) {
    packet.tracked = false; delete packet.shot; delete packet.advance;
    if (packet.p2) { packet.p2.tracked = false; delete packet.p2.shot; delete packet.p2.advance; }
  }
  toGame(packet);
}
function onPad(m) {
  const i = m.player;
  if (i !== 0 && i !== 1) return;
  const s = padState[i];
  Object.assign(s, {connected: m.connected === true, move: ['advance', 'retreat'].includes(m.move) ? m.move : 'neutral', guard: m.guard === true});
  if (game==='golf') s.golf=m.golf&&typeof m.golf==='object'?m.golf:null;
  if (m.bowling && typeof m.bowling === 'object') {
    const clamp = (value, min, max, fallback) => Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
    s.bowling = {
      x: clamp(m.bowling.x, -.43, .43, s.bowling.x),
      angle: clamp(m.bowling.angle, -.065, .065, s.bowling.angle),
      power: clamp(m.bowling.power, .12, 1, s.bowling.power),
      spin: clamp(m.bowling.spin, -1, 1, s.bowling.spin),
      // What the phone's motion sensors read, drawn by the game as a small phone.
      motion: clamp(m.bowling.motion, 0, 1, s.bowling.motion),
      yaw: clamp(m.bowling.yaw, -Math.PI, Math.PI, s.bowling.yaw),
      pitch: clamp(m.bowling.pitch, -Math.PI, Math.PI, s.bowling.pitch),
      roll: clamp(m.bowling.roll, -Math.PI, Math.PI, s.bowling.roll),
      armed: clamp(m.bowling.armed, 0, 1, s.bowling.armed),
      energy: clamp(m.bowling.energy, 0, 3, s.bowling.energy),
      gestureStage: Math.round(clamp(m.bowling.gestureStage, 0, 4, s.bowling.gestureStage)),
      progress: clamp(m.bowling.progress, 0, 1, s.bowling.progress),
    };
  }
  if (!game || view !== 'play' || !padPlayers[i]) return;
  let shot = m.shot && typeof m.shot === 'object' ? m.shot : null;
  let advance = m.advance && typeof m.advance === 'object' ? m.advance : null;
  if (game === 'bowling' && (shot || advance)) {
    const context = m.bowlingContext || bowlingState;
    const phoneCount = padPlayers.filter(Boolean).length;
    const expectedSlot = phoneCount > 1
      ? Number(context?.player) % 2
      : phoneCount === 1 ? padPlayers.findIndex(Boolean) : -1;
    shot = shot && authorizePhoneBowlingAction(shot, {
      context, slot: i, expectedSlot, kind: 'shot',
    });
    advance = advance && authorizePhoneBowlingAction(advance, {
      context, slot: i, expectedSlot, kind: 'advance',
    });
  }
  sendMotion(i === 0 ? {shot, advance} : {shot2: shot, advance2: advance});
}

// ---------------------------------------------------------------- Camera
let stream = null, cameraId = null, cameraWanted = false, restartTimer = 0, cameraGen = 0;
async function listDevices() {
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    const cams = all.filter(d => d.kind === 'videoinput').map((d, i) => ({id: d.deviceId, label: d.label || 'Camera ' + (i + 1)}));
    toShell({type: 'devices', devices: cams, current: cameraId});
    return cams;
  } catch (e) { toShell({type: 'devices', devices: [], error: String(e)}); return []; }
}
navigator.mediaDevices?.addEventListener?.('devicechange', async () => {
  const cams = await listDevices();
  // A camera came back (USB re-plug, wake from sleep): resume automatically.
  if (cameraWanted && !stream && cams.length) scheduleRestart(300);
});
async function startCamera(deviceId) {
  cameraWanted = true; clearTimeout(restartTimer);
  if (deviceId !== undefined) cameraId = deviceId || null;
  const gen = ++cameraGen;
  stopStream();
  $('placeholder').hidden = false; $('placeholder').textContent = 'Starting camera…';
  toShell({type: 'camera', state: 'starting'});
  if (!navigator.mediaDevices?.getUserMedia) return cameraFailed('unsupported', 'This system does not provide camera access.');
  try {
    const constraints = {audio: false, video: {width: {ideal: 640}, height: {ideal: 480}, frameRate: {ideal: 30}}};
    if (cameraId) constraints.video.deviceId = {exact: cameraId};
    let s;
    try { s = await navigator.mediaDevices.getUserMedia(constraints); }
    catch (e) {
      // The saved camera may be gone: fall back to any camera rather than failing.
      if (cameraId && (e.name === 'OverconstrainedError' || e.name === 'NotFoundError')) { delete constraints.video.deviceId; s = await navigator.mediaDevices.getUserMedia(constraints); }
      else throw e;
    }
    if (gen !== cameraGen) { s.getTracks().forEach(t => t.stop()); return; }
    stream = s;
    const track = s.getVideoTracks()[0], st = track.getSettings();
    cameraId = st.deviceId || cameraId;
    track.addEventListener('ended', () => { if (stream === s) { stopStream(); toShell({type: 'camera', state: 'lost', message: 'The camera was disconnected or is in use by another app.'}); scheduleRestart(1500); } });
    video.srcObject = s;
    video.play().catch(() => {});
    startFramePump(s);
    $('placeholder').hidden = true; hideFault();
    toShell({type: 'camera', state: 'running', id: cameraId, label: track.label, width: st.width, height: st.height, fps: st.frameRate});
    listDevices();
    calibrate(view === 'play' ? 3000 : 800);
  } catch (e) {
    if (gen !== cameraGen) return;
    const name = e?.name || '';
    if (name === 'NotAllowedError' || name === 'SecurityError') cameraFailed('denied', 'Camera access is blocked. Allow camera access for desktop apps in Windows Settings › Privacy & security › Camera, then try again.');
    else if (name === 'NotFoundError' || name === 'OverconstrainedError') cameraFailed('missing', 'No camera was found. Connect a webcam, then try again.');
    else if (name === 'NotReadableError' || name === 'AbortError') { cameraFailed('busy', 'The camera is in use by another app. Close it, then try again.'); scheduleRestart(3000); }
    else cameraFailed('error', 'The camera could not start: ' + (e?.message || e));
  }
}
// Feeds each new preview frame to the pose pipeline (sync: inline; worker: when it is free).
let pumpGen = 0, inFlight = false, inFlightAt = 0;
function startFramePump(s) {
  const gen = ++pumpGen; inFlight = false;
  pose.streamStarted();
  const onFrame = () => {
    if (gen !== pumpGen || stream !== s) return;
    video.requestVideoFrameCallback(onFrame);
    if (model !== 'ready' || !backend || !video.videoWidth || paused) return;
    backend.frame();
  };
  video.requestVideoFrameCallback(onFrame);
}
function scheduleRestart(ms) { clearTimeout(restartTimer); restartTimer = setTimeout(() => { if (cameraWanted && !stream) startCamera(); }, ms); }
function cameraFailed(code, message) {
  $('placeholder').hidden = false; $('placeholder').textContent = message;
  toShell({type: 'camera', state: 'error', code, message});
  if (view === 'play') showFault('Camera unavailable', message);
}
function stopStream() {
  pumpGen++; inFlight = false;
  pose.stopStream();
  if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
  video.srcObject = null; ctx.clearRect(0, 0, canvas.width, canvas.height);
}
function stopCamera() { cameraWanted = false; clearTimeout(restartTimer); cameraGen++; stopStream(); $('placeholder').hidden = false; $('placeholder').textContent = 'Camera off'; toShell({type: 'camera', state: 'stopped'}); }

// ---------------------------------------------------------------- Skeleton overlay
const EDGES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [24, 26], [25, 27], [26, 28]];
const JOINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24];
function drawSkeleton(points) {
  const r = canvas.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
  const w = Math.max(2, Math.round(r.width * dpr)), h = Math.max(2, Math.round(r.height * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  ctx.clearRect(0, 0, w, h);
  if (!points.length || !video.videoWidth) return;
  // Match the video's object-fit so dots line up with the image.
  const vw = video.videoWidth, vh = video.videoHeight, cover = view !== 'setup';
  const s = cover ? Math.max(w / vw, h / vh) : Math.min(w / vw, h / vh), ox = (w - vw * s) / 2, oy = (h - vh * s) / 2;
  const X = i => ox + points[i * 4] * vw * s, Y = i => oy + points[i * 4 + 1] * vh * s, V = i => points[i * 4 + 3];
  ctx.lineCap = 'round'; ctx.lineWidth = Math.max(3, w / 160);
  for (const [a, b] of EDGES) {
    if (V(a) < .5 || V(b) < .5) continue;
    ctx.strokeStyle = a >= 23 || b >= 23 ? 'rgba(255,205,31,.9)' : 'rgba(56,200,255,.95)';
    ctx.beginPath(); ctx.moveTo(X(a), Y(a)); ctx.lineTo(X(b), Y(b)); ctx.stroke();
  }
  for (const j of JOINTS) {
    ctx.fillStyle = V(j) >= .55 ? '#4ade80' : '#ff7a7a';
    ctx.beginPath(); ctx.arc(X(j), Y(j), Math.max(4, w / 110), 0, Math.PI * 2); ctx.fill();
  }
}

// ---------------------------------------------------------------- Status, events, overlays
let lostSince = 0;
function onStatus(d) {
  if (view === 'setup') {
    const chip = $('guideChip');
    const text = !d.tracked ? (d.stalled ? 'Waiting for camera frames…' : 'Step into view · show your shoulders') : d.waiting > 0 ? 'Get into position · ' + d.waiting : !d.calibrated ? 'Hold still · calibrating ' + Math.round(d.progress * 100) + '%' : 'Ready · try a move';
    chip.textContent = text; chip.classList.toggle('good', d.tracked && d.calibrated);
  }
  if (!d.tracked) lostSince ||= performance.now(); else lostSince = 0;
  $('camTag').textContent = d.tracked && d.calibrated ? 'TRACKING' : d.tracked ? 'CALIBRATING' : 'NOT TRACKED';
  $('camTag').classList.toggle('live', d.tracked && d.calibrated);
  updateBanner();
  toShell({type: 'status', ...d});
}
function onEvent(d) {
  toShell({type: 'event', ...d});
  if (d.kind === 'attack' && settings.diagnostics) {
    if (pendingAttack) toShell({type: 'event', kind: 'gameIgnored', id: pendingAttack.id, reason: 'superseded'});
    const p = gameState()?.players?.[0];
    pendingAttack = {t: d.t, id: d.id, swinging: SWINGS.has(p?.state), clipTime: p?.animationTime ?? 0};
  }
  if (d.kind === 'calibrated' && view === 'play') toast('Calibrated · let’s go!');
}
function updateBanner() {
  const s = lastStatus, b = $('banner');
  if (view !== 'play' || paused || !gameReady || !$('fault').hidden || !stream) { b.hidden = true; return; }
  const wait = Math.max(0, Math.ceil((calibrateUntil - performance.now()) / 1000));
  let title = '', text = '', ring = '', p = 0;
  if (wait > 0) { title = 'Get into position'; text = 'Stand where you will play, facing the screen'; ring = wait; p = 100 - wait / 3 * 100; }
  else if (!s || !s.tracked) { if (!lostSince || performance.now() - lostSince < 350) { b.hidden = true; return; } title = 'Step back into view'; text = settings.game === 'tennis' && !settings.assisted ? 'Show your shoulders and hips' : 'Show your head, shoulders and both hands'; ring = '!'; p = 0; }
  else if (!s.calibrated) { title = 'Hold still'; text = 'Calibrating your neutral position'; p = Math.round(s.progress * 100); ring = p + '%'; }
  else { b.hidden = true; return; }
  $('bannerTitle').textContent = title; $('bannerText').textContent = text; $('ring').textContent = ring; $('ring').style.setProperty('--p', p);
  b.hidden = false;
}
setInterval(updateBanner, 250);
let toastTimer = 0;
function toast(text) { const t = $('toast'); t.textContent = text; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, 1800); }
function showFault(title, text) { $('faultTitle').textContent = title; $('faultText').textContent = text; if (view === 'play') { $('fault').hidden = false; $('retry').focus(); } updateBanner(); }
function hideFault() { $('fault').hidden = true; }

function setPaused(value, reason) {
  if (!game || view !== 'play') value = false;
  if (paused === value) return;
  paused = value;
  $('pause').hidden = !paused;
  if (reason) $('pauseText').textContent = reason; else $('pauseText').textContent = 'Take a breather. Press Esc or choose Resume when you are ready.';
  sendPause();
  applyAudioActive();
  if (paused) $('resume').focus(); else focusGame();
  toShell({type: 'paused', paused});
  updateBanner();
}
// One audio renderer per session: while a TV showing Player 2's view has working audio, it plays the
// match's sound and this page stays silent (the TV falls back to here if its audio cannot start).
let audioOnTv = false;
function applyAudioActive() { display.audio.setActive(!paused && !audioOnTv && !document.hidden); }
document.addEventListener('visibilitychange', applyAudioActive);
function focusGame() { if (!remote) try { frame.contentWindow.focus(); } catch {} }
$('resume').onclick = () => setPaused(false);
$('restart').onclick = () => { toGame({type: 'restart', game, revision}); setPaused(false); };
$('recalibrate').onclick = () => { setPaused(false); calibrate(3000); };
$('exit').onclick = () => toShell({type: 'exit'});
$('faultExit').onclick = () => toShell({type: 'exit'});
$('resetSession').onclick = $('faultResetSession').onclick = () => toShell({type: 'resetSession'});
$('retry').onclick = () => { hideFault(); startCamera(); };
function onKey(e) {
  if (e.key === 'F11') { e.preventDefault(); toShell({type: 'toggleFullscreen'}); return; }
  if (view !== 'play') return;
  if (e.key === 'Escape' || e.key === 'p' && !e.repeat && paused === false && e.target === document.body) { e.preventDefault(); e.stopPropagation(); if (!$('fault').hidden) return; setPaused(!paused); return; }
  if (paused && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    e.preventDefault(); const items = [...document.querySelectorAll('#pause .btn')];
    const i = items.indexOf(document.activeElement); items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus();
  }
}
addEventListener('keydown', onKey, true);
// Losing window focus (Alt+Tab, another monitor) pauses the match so nobody is hit while away.
// Not while the game is on a TV: this page is then only a preview beside the app's own controls.
addEventListener('blur', () => { setTimeout(() => { if (view === 'play' && !remote && !document.hasFocus() && settings.pauseOnBlur) setPaused(true, 'Paused while the window was in the background.'); }, 50); });

// ---------------------------------------------------------------- Performance
let posePerf = null, renderPerf = {fps: 0, longFrames: 0, worstMs: 0}, frames = 0, longFrames = 0, worst = 0, lastRaf = 0, perfStart = performance.now();
const deliverLag = [], attackLatency = [];
let pendingAttack = null;
function raf(t) {
  if (lastRaf) { const dt = t - lastRaf; worst = Math.max(worst, dt); if (dt > 25) longFrames++; }
  lastRaf = t; frames++;
  if (t - perfStart >= 1000) { renderPerf = {fps: frames * 1000 / (t - perfStart), longFrames, worstMs: worst}; frames = 0; longFrames = 0; worst = 0; perfStart = t; }
  if (pendingAttack) measureAttack();
  requestAnimationFrame(raf);
}
requestAnimationFrame(raf);
// Diagnostics only: time from the camera frame reaching the worker to the knight's attack animation starting.
// Also reports each outcome to the shell (perf log), so scripted runs can tell recognised attacks
// that the knight acted on from ones the game ignored (already mid-swing, between rounds).
const SWINGS = new Set(['attack', 'punchA', 'punchB', 'kick']);
function gameState() {
  try { const w = frame.contentWindow; return game === 'fight' ? w.fightController?.state() : game === 'brawl' ? w.brawl?.state() : null; } catch { return null; }
}
function measureAttack() {
  const age = abs() - pendingAttack.t, st = gameState(), p = st?.players?.[0];
  if (age > 800) { toShell({type: 'event', kind: 'gameIgnored', id: pendingAttack.id, phase: st?.phase, state: p?.state, cpu: st?.cpu}); pendingAttack = null; return; }
  if (!p) { pendingAttack = null; return; }
  // A new swing: the knight was not swinging when the attack was recognised, or the clip restarted.
  if (SWINGS.has(p.state) && (!pendingAttack.swinging || (p.animationTime ?? 0) < pendingAttack.clipTime)) {
    attackLatency.push(age); if (attackLatency.length > 50) attackLatency.shift();
    toShell({type: 'event', kind: 'gameAttack', id: pendingAttack.id, ms: Math.round(age), cpu: st.cpu, p2: st.players[1]?.state});
    pendingAttack = null;
  }
}
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
function latencyStats() { return {deliverMs: mean(deliverLag), attackMs: mean(attackLatency), attackSamples: attackLatency.length, heapMb: performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null}; }
function updateHud() {
  const hud = $('hud'); hud.hidden = !settings.diagnostics;
  if (hud.hidden || !posePerf) return;
  const l = latencyStats(), f = v => v == null ? '—' : v.toFixed(1);
  hud.textContent = `pose ${f(posePerf.poseFps)} fps  ${posePerf.delegate} ${posePerf.width}×${posePerf.height}\ninfer ${f(posePerf.inferMs)} ms (p95 ${f(posePerf.inferP95)})  recog ${posePerf.recognitionMs.toFixed(2)} ms\ngap max ${f(posePerf.maxGapMs)} ms  render ${f(renderPerf.fps)} fps  long ${renderPerf.longFrames}  worst ${f(renderPerf.worstMs)} ms\nworker→game ${f(l.deliverMs)} ms  attack→anim ${f(l.attackMs)} ms (${l.attackSamples})  heap ${f(l.heapMb)} MB`;
}

// ---------------------------------------------------------------- Views and commands from the shell
// Without a camera driving the game, phone players' state is re-sent a few times a second: the display
// treats input that stops arriving as stale and pauses.
setInterval(() => { if (game && view === 'play' && padPlayers.some(Boolean) && (padPlayers[0] || !pose1.tracked)) sendMotion(); }, 250);
function setView(v) {
  view = v; body.dataset.view = v;
  if (v !== 'play') { $('pause').hidden = true; $('fault').hidden = true; paused = false; }
  pose.setLandmarks(wantLandmarks());
  if (!wantLandmarks()) ctx.clearRect(0, 0, canvas.width, canvas.height);
  sendPause(); updateBanner();
  if (v === 'play') focusGame();
}
function applySettings(s) {
  const before = settings;
  settings = {...settings, ...s};
  body.dataset.pip = settings.pip ? 'on' : 'off';
  if (typeof s.music === 'boolean') display.audio.setMusic(s.music);
  if (typeof s.effects === 'boolean') display.audio.setEffects(s.effects);
  if (typeof s.volume === 'number' && display.audio.setVolume) display.audio.setVolume(s.volume);
  configureWorker(); updateHud();
  return before;
}
function play(g, options, opts = {}) {
  if (game && (game !== g || remote !== !!opts.remote)) { toGame({type: 'game', game: null, revision: ++revision, hostSession}); }
  if (game !== g) bowlingState = null;
  remote = !!opts.remote; body.dataset.remote = remote ? 'on' : 'off';
  game = g; gameReady = remote; paused = false; $('pause').hidden = true;
  if (remote) toShell({type: 'gameReady', game: g});
  gameHasDepth = !!opts.depth;
  padPlayers = Array.isArray(opts.pads) ? [opts.pads[0] === true, opts.pads[1] === true] : [false, false];
  $('recalibrate').hidden = padPlayers[0]; // Nothing to calibrate without the webcam.
  pose1 = {tracked: false, calibrated: false, x: 0};
  revision++; deliverGame();
  // After the game packet: a new host session makes display-core drop options stored before it.
  if (options) toGame({type: 'options', game: g, options});
  setView('play');
  calibrate(opts.calibrateMs ?? 3000);
}
function exitGame() {
  if (game) toGame({type: 'game', game: null, revision: ++revision, hostSession});
  game = null; gameReady = false; paused = false; remote = false; body.dataset.remote = 'off'; padPlayers = [false, false];
  audioOnTv = false; applyAudioActive();
  setView(view === 'play' ? 'idle' : view);
}
function handle(m) {
  if (!m || typeof m !== 'object') return;
  switch (m.type) {
    case 'configure': applySettings(m.settings || {}); break;
    case 'camera': if (m.action === 'start') startCamera(m.deviceId); else if (m.action === 'stop') stopCamera(); break;
    case 'devices': listDevices(); break;
    case 'view': setView(m.view); break;
    case 'play': applySettings(m.settings || {}); if (typeof m.quality === 'string') gameQuery = m.quality; play(m.game, m.options, m); break;
    case 'quality': if (typeof m.query === 'string') gameQuery = m.query; break;
    case 'options': if (m.game) toGame({type: 'options', game: m.game, options: m.options}); break;
    case 'exitGame': exitGame(); break;
    case 'calibrate': calibrate(m.delayMs ?? 800); break;
    case 'pause': setPaused(m.paused === true, m.reason); break;
    case 'restart': if (game) toGame({type: 'restart', game, revision}); break;
    case 'audio': display.activate(); break;
    case 'pad': onPad(m); break;
    case 'audioOwner': audioOnTv = m.tv === true; applyAudioActive(); break;
  }
}
native?.addEventListener('message', e => handle(e.data));
window.motionHost = {handle, outbox, state: () => ({view, game, paused, gameReady, live, model, delegate, camera: !!stream, posePerf, renderPerf, latency: latencyStats(), status: lastStatus})};
toShell({type: 'hostReady'});
listDevices();
// Standalone (browser) testing: ?standalone&game=fight starts the camera and a match without the Flutter shell.
if (params.has('standalone')) {
  applySettings({diagnostics: params.has('diag'), pip: true});
  startCamera();
  if (params.get('game')) play(params.get('game'), null, {calibrateMs: 1500});
  else setView('setup');
}
