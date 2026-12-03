import {BowlingMotionRecognizer} from './bowling-motion-recognizer.mjs';

const STORE_KEY = 'motion-games:sunset-strike-motion-lab:v1';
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
    this._log('Calibration started. Hold the phone comfortably still.');
  }

  finishCalibration(success) {
    this.calibrating = false;
    if (success) {
      this.savedCalibration = this.calibrationSamples.map((sample) => ({...sample}));
      this._log(`Calibration saved (${this.savedCalibration.length} sensor samples).`);
    } else {
      this._log('Calibration rejected. Hold still and try again.');
    }
  }

  captureBatch(batch) {
    if (batch?.droppedSamples > 0) {
      this._log(`Sensor bridge dropped ${batch.droppedSamples} samples; the recognizer reset its active gesture.`);
    }
  }

  captureSample(sample) {
    if (!sample || !Number.isFinite(sample.timestampNs)) return;
    const snapshot = this.recognizer.snapshot();
    const entry = {
      ...sample,
      gameReady: snapshot.gameReady,
      gameEpoch: snapshot.gameEpoch,
      profile: snapshot.profile,
    };
    if (this.calibrating) this.calibrationSamples.push(entry);
    if (this.recording) {
      this.recording.samples.push(entry);
      this.recording.droppedSamples = snapshot.droppedSamples;
      if (this.recording.samples.length >= 60000) this.stopRecording('Stopped at the 60,000 sample safety limit.');
    }
    if (sample.sensor === 'gyroscope' || sample.sensor === 'linearAcceleration' || sample.sensor === 'accelerometer') {
      const gyro = this.recognizer._latestGyro;
      const linear = this.recognizer._latestLinearAcceleration;
      const velocity = this.recognizer._velocity;
      this.trace.push({
        gyro: vectorMagnitude(gyro),
        acceleration: vectorMagnitude(linear),
        velocity: vectorMagnitude(velocity),
      });
      if (this.trace.length > 320) this.trace.shift();
    }
    const now = performance.now();
    if (now - this.lastRender >= 80) {
      this.lastRender = now;
      this._render(snapshot);
    }
    if (snapshot.acceptanceCount > this.lastAcceptanceCount) {
      this.lastAcceptanceCount = snapshot.acceptanceCount;
      const action = this.recognizer.lastAction;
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
      version: 1,
      id: `sunset-motion-${Date.now()}`,
      label: this._el('labLabel').value,
      profile: snapshot.profile,
      handedness: this.recognizer.handedness,
      readyAtStart: snapshot.gameReady,
      epochAtStart: snapshot.gameEpoch,
      armedAtStart: snapshot.armed,
      calibrationSamples: this.savedCalibration.map((sample) => ({...sample})),
      samples: [],
      droppedSamples: 0,
      startedAt: new Date().toISOString(),
    };
    this._el('labRecord').textContent = 'Stop and save recording';
    this._log(`Recording “${this.recording.label}”. Perform one labeled movement, then stop.`);
  }

  stopRecording(message = 'Recording saved.') {
    if (!this.recording) return;
    const clip = this.recording;
    this.recording = null;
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
        if (clip?.version === 1 && Array.isArray(clip.samples) && Array.isArray(clip.calibrationSamples)) {
          this.dataset.push(clip);
          this.lastReplay = clip;
          imported++;
        }
      }
      if (!imported) throw new Error('The file did not contain a version 1 motion recording.');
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
      return;
    }
    const profile = this._el('labProfile').value;
    const replay = new BowlingMotionRecognizer();
    replay.setProfile(profile);
    replay.setHandedness(clip.handedness);
    replay.setGameContext({ready: clip.readyAtStart === true, epoch: clip.epochAtStart, mode: profile});
    replay.beginCalibration();
    for (const sample of clip.calibrationSamples) replay.addSample(sample, 0);
    if (!replay.finishCalibration()) {
      this._log('Replay failed: the saved calibration window is not usable.');
      return;
    }
    if (clip.armedAtStart && !replay.armed) replay.arm();
    const actions = [];
    for (const sample of clip.samples) {
      if (typeof sample.gameReady === 'boolean') {
        replay.setGameContext({
          ready: sample.gameReady,
          epoch: Number.isFinite(sample.gameEpoch) ? sample.gameEpoch : clip.epochAtStart,
          mode: profile,
        });
      }
      const action = replay.addSample(sample, 0);
      if (action) actions.push(action);
    }
    const expected = ACCEPT_LABELS.has(clip.label) ? 'accept' : 'reject';
    const actual = actions.length > 0 ? 'accept' : 'reject';
    const report = {
      clip: clip.label,
      profile,
      result: actual,
      expected,
      pass: actual === expected,
      throws: actions.length,
      rejections: replay.rejections,
      lastRejection: replay.lastRejection,
      latencyMs: actions.map((action) => action.recognitionLatencyMs),
      power: actions.map((action) => action.power),
      maxLinearSpeed: actions.map((action) => action.peakLinearSpeed),
      droppedSamples: clip.droppedSamples,
    };
    this.lastReplay = clip;
    this._log(`Replay ${report.pass ? 'PASS' : 'FAIL'} · ${clip.label} · ${actual}, expected ${expected} · ${actions.length} throw(s) · ${actions[0] ? norm(actions[0].recognitionLatencyMs) + ' ms' : replay.lastRejection || 'no candidate'}.`);
    return report;
  }

  exportLatest() {
    const clip = this.recording || this.lastReplay || this.dataset.at(-1);
    if (!clip) return this._log('There is no recording to export yet.');
    this._download(clip, `${clip.label || 'bowling-motion'}.json`);
  }

  exportDataset() {
    if (!this.dataset.length) return this._log('There are no saved recordings to export yet.');
    this._download({version: 1, clips: this.dataset}, 'sunset-strike-motion-dataset.json');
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
      const value = JSON.parse(localStorage.getItem(STORE_KEY) || '[]');
      return Array.isArray(value) ? value.filter((clip) => clip?.version === 1 && Array.isArray(clip.samples)) : [];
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
      ['Recordings', `${this.dataset.length} saved locally${this.recording ? ` · ${this.recording.samples.length} live samples` : ''}`],
    ];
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
