import {BowlingMotionRecognizer} from './bowling-motion-recognizer.mjs';

const STORE_KEY = 'motion-games:sunset-strike-motion-lab:v2';
const ACCEPT_LABELS = new Set([
  'gentle_bowling',
  'normal_bowling',
  'strong_bowling',
  'left_handed_bowling',
  'right_handed_bowling',
]);
const norm = (value) => Number.isFinite(value) ? value.toFixed(2) : '—';
const vector = (value) => value
  ? `${norm(value.x)}, ${norm(value.y)}, ${norm(value.z)}`
  : '—';
const vectorMagnitude = (value) => value ? Math.hypot(value.x, value.y, value.z) : 0;

function sampleArrival(sample, fallback = 0) {
  return Number.isFinite(sample?.arrivalOffsetMs)
    ? sample.arrivalOffsetMs
    : Number.isFinite(sample?.timestampNs) ? sample.timestampNs / 1e6 : fallback;
}

/** Replays a versioned clip through the production recognizer and requires its exact delivery count. */
export function replayMotionClip(clip, profile = clip?.profile) {
  if (!clip || ![1, 2].includes(clip.version) ||
      clip.version === 1 && !Array.isArray(clip.samples) ||
      clip.version === 2 && !Array.isArray(clip.events)) {
    throw new TypeError('Unsupported motion recording.');
  }
  const replay = new BowlingMotionRecognizer();
  const calibrationResults = [];
  replay.setProfile(profile);
  replay.setHandedness(clip.handedness);
  replay.setGameContext({ready: clip.readyAtStart === true, epoch: clip.epochAtStart, mode: profile});
  replay.beginCalibration();
  for (const sample of clip.calibrationSamples || []) replay.addSample(sample, sampleArrival(sample));
  const calibrationNow = Number.isFinite(clip.calibrationFinishedOffsetMs)
    ? clip.calibrationFinishedOffsetMs
    : (clip.calibrationSamples || []).reduce(
      (latest, sample) => Math.max(latest, sampleArrival(sample)), 0);
  const initialCalibrationSucceeded = replay.finishCalibration(calibrationNow);
  if (typeof clip.initialCalibrationSucceeded === 'boolean') {
    calibrationResults.push({expected: clip.initialCalibrationSucceeded, actual: initialCalibrationSucceeded});
  }
  if (!initialCalibrationSucceeded) {
    return {pass: false, error: 'calibration_unusable', actions: [], recognizer: replay};
  }
  if (clip.initialState) replay.restoreReplayState(clip.initialState);
  else if (clip.armedAtStart && !replay.armed) replay.arm();
  const actions = [];
  const events = clip.version === 1
    ? clip.samples.map((sample) => ({type: 'sample', sample}))
    : clip.events;
  for (const event of events) {
    switch (event.type) {
      case 'sample': {
        const sample = event.sample;
        if (clip.version === 1 && typeof sample.gameReady === 'boolean') {
          replay.setGameContext({
            ready: sample.gameReady,
            epoch: Number.isFinite(sample.gameEpoch) ? sample.gameEpoch : clip.epochAtStart,
            mode: profile,
          });
        }
        const action = replay.addSample(sample, sampleArrival(sample));
        if (action) actions.push(action);
        break;
      }
      case 'context': replay.setGameContext(event.context); break;
      case 'arm': replay.arm(); break;
      case 'disarm': replay.disarm(event.reason || 'cancel'); break;
      case 'interrupt': replay.interrupt(event.reason || 'sensor_interruption', event.count || 1); break;
      case 'calibration_begin': replay.beginCalibration(); break;
      case 'calibration_finish': {
        const actual = replay.finishCalibration(event.arrivalMs);
        if (typeof event.success === 'boolean') calibrationResults.push({expected: event.success, actual});
        break;
      }
    }
  }
  const expectedDeliveries = Number.isInteger(clip.expectedDeliveries)
    ? clip.expectedDeliveries
    : ACCEPT_LABELS.has(clip.label) ? 1 : 0;
  const live = Array.isArray(clip.liveDeliveries) ? clip.liveDeliveries : null;
  const replayed = actions.map(({power, position, angle, spin}) => ({power, position, angle, spin}));
  const equivalentToLive = !live || live.length === replayed.length &&
    live.every((item, index) => ['power', 'position', 'angle', 'spin'].every((key) =>
      Math.abs((item[key] || 0) - (replayed[index][key] || 0)) <= 0.015));
  const calibrationEquivalent = calibrationResults.every(({expected, actual}) => expected === actual);
  return {
    pass: actions.length === expectedDeliveries && equivalentToLive && calibrationEquivalent,
    expectedDeliveries,
    actions,
    replayedDeliveries: replayed,
    equivalentToLive,
    calibrationEquivalent,
    calibrationResults,
    legacy: clip.version === 1,
    rejections: replay.rejections,
    lastRejection: replay.lastRejection,
    recognizer: replay,
  };
}

/** Live diagnostics and local record/replay for the production bowling recognizer. */
export class BowlingMotionLab {
  constructor({root, recognizer, onStart, onCalibrate, onContext, onArm, onClose}) {
    this.root = root;
    this.recognizer = recognizer;
    this.onStart = onStart;
    this.onCalibrate = onCalibrate;
    this.onContext = onContext;
    this.onArm = onArm;
    this.onClose = onClose;
    this.calibrating = false;
    this.calibrationSamples = [];
    this.savedCalibration = [];
    this.recording = null;
    this.dataset = this._load();
    this.lastRender = 0;
    this.trace = [];
    this.logs = [];
    this.lastAcceptanceCount = 0;
    this.lastRejectionCount = 0;
    this.lastReplay = null;
    this.calibrationStartMs = null;
    this.savedCalibrationFinishOffsetMs = null;
    this.recordingStartMs = null;
    this._wire();
    this._render(this.recognizer.snapshot());
  }

  _el(id) { return this.root.querySelector(`#${id}`); }

  _wire() {
    this._el('labClose').addEventListener('click', () => this.close());
    this._el('labStart').addEventListener('click', () => this.onStart?.());
    this._el('labCalibrate').addEventListener('click', () => this.onCalibrate?.());
    this._el('labArm').addEventListener('click', () => this.onArm?.());
    this._el('labProfile').addEventListener('change', () => this.onContext?.());
    this._el('labRecord').addEventListener('click', () => {
      if (this.recording) this.stopRecording();
      else this.startRecording();
    });
    this._el('labExport').addEventListener('click', () => this.exportLatest());
    this._el('labExportDataset').addEventListener('click', () => this.exportDataset());
    this._el('labImportButton').addEventListener('click', () => this._el('labImport').click());
    this._el('labImport').addEventListener('change', (event) => this.importFile(event));
    this._el('labReplay').addEventListener('click', () => this.replayLatest());
  }

  open() {
    this.root.hidden = false;
    this._render(this.recognizer.snapshot());
  }

  close() {
    if (this.recording) this.stopRecording();
    this.root.hidden = true;
    this.onClose?.();
  }

  setActive(active) {
    this._el('labStart').textContent = active ? 'Stop sensors' : 'Start sensors';
    this._el('labCalibrate').disabled = !active;
    this._render(this.recognizer.snapshot());
  }

  beginCalibration() {
    this.calibrating = true;
    this.calibrationSamples = [];
    this.calibrationStartMs = performance.now();
    if (this.recording) this.recording.events.push({type: 'calibration_begin'});
    this._log('Calibration started. Hold the phone comfortably still.');
  }

  finishCalibration(success) {
    this.calibrating = false;
    const finishOffsetMs = this.calibrationStartMs == null
      ? null
      : performance.now() - this.calibrationStartMs;
    if (this.recording) this.recording.events.push({
      type: 'calibration_finish',
      arrivalMs: this.recordingStartMs == null ? 0 : performance.now() - this.recordingStartMs,
      success: success === true,
    });
    if (success) {
      this.savedCalibration = this.calibrationSamples.map((sample) => ({...sample}));
      this.savedCalibrationFinishOffsetMs = finishOffsetMs;
      this._log(`Calibration saved (${this.savedCalibration.length} sensor samples).`);
    } else {
      this._log('Calibration rejected. Hold still and try again.');
    }
    this.calibrationStartMs = null;
  }

  captureBatch(batch) {
    if (batch?.droppedSamples > 0) {
      if (this.recording) this.recording.events.push({
        type: 'interrupt', reason: 'dropped_samples', count: batch.droppedSamples,
      });
      if (this.recording) this.recording.droppedSamples += batch.droppedSamples;
      this._log(`Sensor bridge dropped ${batch.droppedSamples} samples; the recognizer reset its active gesture.`);
    }
  }

  captureContext(context) {
    if (!this.recording) return;
    const events = this.recording.events;
    const last = events.at(-1);
    if (last?.type === 'context' && JSON.stringify(last.context) === JSON.stringify(context)) return;
    events.push({type: 'context', context: {...context}});
  }

  captureArm(armed, reason = 'cancel') {
    if (!this.recording) return;
    this.recording.events.push(armed ? {type: 'arm'} : {type: 'disarm', reason});
  }

  captureInterruption(reason, count = 1) {
    if (this.recording) this.recording.events.push({type: 'interrupt', reason, count});
  }

  captureSample(sample, arrivalMs = performance.now(), recognizer = this.recognizer) {
    if (!sample || !Number.isFinite(sample.timestampNs)) return;
    if (this.root.hidden && !this.recording && !this.calibrating) return;
    const entry = {...sample};
    if (this.calibrating) entry.arrivalOffsetMs = arrivalMs - (this.calibrationStartMs ?? arrivalMs);
    if (this.calibrating) this.calibrationSamples.push(entry);
    if (this.recording) {
      entry.arrivalOffsetMs = arrivalMs - (this.recordingStartMs ?? arrivalMs);
      this.recording.events.push({type: 'sample', sample: entry});
      this.recording.sampleCount++;
      if (recognizer.acceptances > this.recording.liveAcceptanceCount) {
        const {power, position, angle, spin} = recognizer.lastAction;
        this.recording.liveDeliveries.push({power, position, angle, spin});
        this.recording.liveAcceptanceCount = recognizer.acceptances;
      }
      if (this.recording.sampleCount >= 60000) this.stopRecording('Stopped at the 60,000 sample safety limit.');
    }
    if (this.root.hidden || arrivalMs - this.lastRender < 80) return;
    const snapshot = recognizer.snapshot(arrivalMs);
    if (sample.sensor === 'gyroscope' || sample.sensor === 'linearAcceleration' || sample.sensor === 'accelerometer') {
      const gyro = recognizer._latestGyro;
      const linear = recognizer._latestLinearAcceleration;
      const velocity = recognizer._velocity;
      this.trace.push({
        gyro: vectorMagnitude(gyro),
        acceleration: vectorMagnitude(linear),
        velocity: vectorMagnitude(velocity),
      });
      if (this.trace.length > 320) this.trace.shift();
    }
    this.lastRender = arrivalMs;
    this._render(snapshot);
    if (snapshot.acceptanceCount > this.lastAcceptanceCount) {
      this.lastAcceptanceCount = snapshot.acceptanceCount;
      const action = recognizer.lastAction;
      this._log(`Accepted · power ${norm(action?.power)} · speed ${norm(action?.peakLinearSpeed)} m/s · latency ${norm(action?.recognitionLatencyMs)} ms.`);
    }
    if (snapshot.rejectionCount > this.lastRejectionCount) {
      this.lastRejectionCount = snapshot.rejectionCount;
      this._log(`Rejected · ${snapshot.lastRejection || 'unknown reason'}.`);
    }
  }

  startRecording() {
    if (!this.recognizer.calibrated || this.savedCalibration.length < 20) {
      this._log('Calibrate before recording so replay can use the same baseline.');
      return;
    }
    const snapshot = this.recognizer.snapshot();
    this.recording = {
      version: 2,
      id: `sunset-motion-${Date.now()}`,
      label: this._el('labLabel').value,
      profile: snapshot.profile,
      handedness: this.recognizer.handedness,
      readyAtStart: snapshot.gameReady,
      epochAtStart: snapshot.gameEpoch,
      armedAtStart: snapshot.armed,
      initialState: this.recognizer.exportReplayState(),
      calibrationSamples: this.savedCalibration.map((sample) => ({...sample})),
      calibrationFinishedOffsetMs: this.savedCalibrationFinishOffsetMs,
      initialCalibrationSucceeded: snapshot.calibrated,
      expectedDeliveries: ACCEPT_LABELS.has(this._el('labLabel').value) ? 1 : 0,
      events: [],
      sampleCount: 0,
      liveDeliveries: [],
      liveAcceptanceCount: this.recognizer.acceptances,
      droppedSamples: 0,
      startedAt: new Date().toISOString(),
    };
    this.recordingStartMs = performance.now();
    this._el('labRecord').textContent = 'Stop and save recording';
    this._log(`Recording “${this.recording.label}”. Perform one labeled movement, then stop.`);
  }

  stopRecording(message = 'Recording saved.') {
    if (!this.recording) return;
    const clip = this.recording;
    this.recording = null;
    this.recordingStartMs = null;
    delete clip.sampleCount;
    delete clip.liveAcceptanceCount;
    Object.defineProperty(clip, 'samples', {
      value: {length: clip.events.filter((event) => event.type === 'sample').length},
      enumerable: false,
    });
    clip.endedAt = new Date().toISOString();
    this.dataset.push(clip);
    this.lastReplay = clip;
    this._el('labRecord').textContent = 'Record labeled movement';
    this._save();
    this._log(`${message} “${clip.label}”: ${clip.samples.length} movement samples, ${clip.droppedSamples} dropped.`);
    this._render(this.recognizer.snapshot());
  }

  async importFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const value = JSON.parse(await file.text());
      const clips = Array.isArray(value) ? value : Array.isArray(value.clips) ? value.clips : [value];
      let imported = 0;
      for (const clip of clips) {
        if ((clip?.version === 1 && Array.isArray(clip.samples) ||
            clip?.version === 2 && Array.isArray(clip.events)) &&
            Array.isArray(clip.calibrationSamples)) {
          this.dataset.push(clip);
          this.lastReplay = clip;
          imported++;
        }
      }
      if (!imported) throw new Error('The file did not contain a supported motion recording.');
      this._save();
      this._log(`Imported ${imported} recording${imported === 1 ? '' : 's'}.`);
    } catch (error) {
      this._log(`Import failed: ${error.message}`);
    }
  }

  async replayLatest() {
    const clip = this.lastReplay || this.dataset.at(-1);
    if (!clip) {
      this._log('Record or import a labeled movement first.');
      return null;
    }
    const report = replayMotionClip(clip, this._el('labProfile').value);
    if (report.error === 'calibration_unusable') {
      this._log('Replay failed: the saved calibration window is not usable.');
      return report;
    }
    const live = report.equivalentToLive ? 'matches live recognition' : 'differs from live recognition';
    const legacy = report.legacy ? ' (legacy clip; event transitions were not recorded)' : '';
    this._log('Replay ' + (report.pass ? 'PASS' : 'FAIL') + ' | ' + clip.label + ' | ' +
      report.actions.length + ' delivery(s), expected exactly ' + report.expectedDeliveries +
      ' | ' + live + legacy + ' | ' + (report.lastRejection || 'candidate accepted'));
    return report;
  }

  exportLatest() {
    const clip = this.recording || this.lastReplay || this.dataset.at(-1);
    if (!clip) return this._log('There is no recording to export yet.');
    this._download(clip, `${clip.label || 'bowling-motion'}.json`);
  }

  exportDataset() {
    if (!this.dataset.length) return this._log('There are no saved recordings to export yet.');
    this._download({version: 2, clips: this.dataset}, 'sunset-strike-motion-dataset.json');
  }

  async _download(value, name) {
    const contents = JSON.stringify(value);
    if (window.Controller?.files?.exportJson) {
      try {
        await window.Controller.files.exportJson(name, contents);
        this._log(`Shared ${name} with Android's export chooser.`);
        return;
      } catch (error) {
        if (error?.code !== 'NATIVE_BRIDGE_UNAVAILABLE') {
          this._log(`Export failed: ${error.message || 'native file sharing is unavailable.'}`);
          return;
        }
      }
    }
    const blob = new Blob([contents], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = name;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this._log(`Downloaded ${name}.`);
  }

  _load() {
    try {
      const value = JSON.parse(localStorage.getItem(STORE_KEY) ||
        localStorage.getItem('motion-games:sunset-strike-motion-lab:v1') || '[]');
      return Array.isArray(value) ? value.filter((clip) =>
        clip?.version === 1 && Array.isArray(clip.samples) ||
        clip?.version === 2 && Array.isArray(clip.events)) : [];
    } catch {
      return [];
    }
  }

  _save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(this.dataset));
    } catch {
      this._log('Local storage is full. Export the dataset, then clear old clips before recording more.');
    }
  }

  _log(message) {
    const time = new Date().toLocaleTimeString();
    this.logs.push(`${time}  ${message}`);
    if (this.logs.length > 50) this.logs.shift();
    this._el('labLog').textContent = this.logs.join('\n');
    this._el('labSummary').textContent = message;
  }

  _render(snapshot) {
    if (!this.root || this.root.hidden) return;
    this._el('labArm').textContent = snapshot.armed ? 'Disarm test gesture' : 'Arm test gesture';
    this._el('labRecord').textContent = this.recording ? 'Stop and save recording' : 'Record labeled movement';
    this._el('labArm').disabled = !snapshot.calibrated;
    this._el('labProgress').style.width = `${Math.round(snapshot.progress * 100)}%`;
    const metrics = [
      ['Sensor rates', Object.entries(snapshot.sensorRates || {}).map(([name, rate]) =>
        `${name} ${norm(rate.hz)} Hz · P95 ${norm(rate.intervalP95Ms)} ms · age ${norm(rate.ageMs)} ms`)
        .join(' · ') || 'waiting for samples'],
      ['Age stages', `estimated ${norm(snapshot.sampleAgeMs)} ms · native queue ${norm(snapshot.queueAgeMs)} ms · native batch ${norm(snapshot.nativeBatchAgeMs)} ms · bridge queue ${norm(snapshot.bridgeAgeMs)} ms`],
      ['Dropped', `${snapshot.droppedSamples} (native and bridge)`],
      ['Calibration', `${snapshot.calibrated ? 'ready' : 'needed'} · gyro noise ${norm(snapshot.noiseRms)} · accel noise ${norm(snapshot.accelerationNoise)}`],
      ['Raw acceleration', vector(snapshot.rawAcceleration)],
      ['Linear acceleration', `${vector(snapshot.linearAcceleration)} m/s² (${snapshot.accelerationSource})`],
      ['Filtered accel / speed', `${vector(snapshot.filteredAcceleration)} m/s² · ${norm(vectorMagnitude(snapshot.estimatedVelocity))} m/s`],
      ['Gyroscope', `${vector(snapshot.gyroscope)} rad/s`],
      ['Orientation', snapshot.orientation ? `${norm(snapshot.orientation.x)}, ${norm(snapshot.orientation.y)}, ${norm(snapshot.orientation.z)}, ${norm(snapshot.orientation.w)}` : '—'],
      ['State / progress', `${snapshot.phase} · ${Math.round(snapshot.progress * 100)}% · epoch ${snapshot.gameEpoch ?? '—'}`],
      ['Position / aim', `${norm(snapshot.aim.x)} · ${norm(snapshot.aim.angle)} rad · ${snapshot.armed ? 'locked' : 'live'}`],
      ['Gesture', snapshot.gesture ? `arc ${norm(snapshot.gesture.arcRad)} rad · angular ${norm(snapshot.gesture.peakAngularSpeed)} rad/s · travel ${norm(snapshot.gesture.peakLinearSpeed)} m/s · active ${norm(snapshot.gesture.linearActiveMs)} ms · consistency ${norm(snapshot.gesture.trajectoryConsistency)}` : '—'],
      ['Estimate', `power ${norm(snapshot.power)} · direction ${norm(snapshot.releaseDirection)} rad · hook ${norm(snapshot.hook)} · latency ${norm(snapshot.recognitionLatencyMs)} ms`],
      ['Last decision', snapshot.lastAcceptance ? 'accepted' : snapshot.lastRejection || 'waiting'],
      ['Recordings', `${this.dataset.length} saved locally${this.recording ? ` · ${this.recording.sampleCount} live samples` : ''}`],
    ];
    metrics.push(['Release timing', snapshot.lastAcceptance
      ? `estimated release-to-recognition ${norm(snapshot.lastAcceptance.estimatedReleaseAgeMs)} ms · quiet-window wait ${norm(snapshot.lastAcceptance.recognitionLatencyMs)} ms`
      : 'waiting for an accepted delivery']);
    const target = this._el('labMetrics');
    target.replaceChildren(...metrics.map(([label, value]) => {
      const row = document.createElement('div');
      const name = document.createElement('strong');
      name.textContent = `${label}: `;
      row.append(name, document.createTextNode(value));
      return row;
    }));
    this._drawGraph();
  }

  _drawGraph() {
    const canvas = this._el('labGraph');
    const context = canvas.getContext('2d');
    if (!context) return;
    const {width, height} = canvas;
    context.clearRect(0, 0, width, height);
    context.strokeStyle = 'rgba(255,255,255,.12)';
    context.lineWidth = 1;
    for (let row = 0; row <= 4; row++) {
      const y = height * row / 4;
      context.beginPath(); context.moveTo(0, y); context.lineTo(width, y); context.stroke();
    }
    const series = [
      ['gyro', '#69a8ff', 8],
      ['acceleration', '#3ee6b8', 6],
      ['velocity', '#ffbd59', 1],
    ];
    for (const [key, color, scale] of series) {
      context.strokeStyle = color;
      context.lineWidth = 2;
      context.beginPath();
      this.trace.forEach((sample, index) => {
        const x = width * index / Math.max(1, this.trace.length - 1);
        const y = height * (0.95 - Math.min(1, sample[key] / scale) * 0.9);
        if (index === 0) context.moveTo(x, y); else context.lineTo(x, y);
      });
      context.stroke();
    }
  }
}
