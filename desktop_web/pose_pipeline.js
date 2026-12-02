// Pose pipeline: camera frame -> MediaPipe Pose Landmarker -> shared Dart recognizers (motion_bridge.js)
// -> small game-input packets. Classic script so the same code runs on the host page's main thread
// (default, frame-synchronous) and in pose_worker.js (decoupled mode). Requires vision_bundle.js and
// motion_bridge.js to be loaded first, with a CommonJS `exports` shim for the MediaPipe bundle.
//
// Why both modes: on integrated GPUs MediaPipe's synchronous GPU readback is delayed by every WebGL frame
// the game submits. Measured on Iris Xe (Edge/WebView2 158, fake 30 FPS camera, Little Knights running):
// worker 15 pose FPS / 66 ms with the game at 60 FPS; frame-synchronous main thread ~31 pose FPS / 29 ms
// with the game at ~31 FPS. See docs/WINDOWS-DESKTOP.md.
'use strict';
(function (global) {
  const KEY_JOINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24];

  global.createPosePipeline = function createPosePipeline(post) {
    const {PoseLandmarker} = global.exports;
    let landmarker = null, delegate = '—', lastTs = 0, allowCalibrationAt = 0, streamGen = 0;
    let wantLandmarks = false, lastLandmarks = 0, paused = false;
    let lastFrameAt = 0, trackedPrev = false, calibratedPrev = false, guardPrev = false, movePrev = 'neutral';
    let lastStatus = 0, shotId = 0, lostSent = true, width = 0, height = 0;
    const perf = {start: performance.now(), frames: 0, infer: [], recog: 0, maxGap: 0, prevRead: 0, total: 0, errors: 0};
    const now = () => performance.now();
    const abs = () => performance.timeOrigin + performance.now();

    async function init(base, preferred) {
      if (landmarker) return {delegate};
      const t0 = now();
      const fileset = {wasmLoaderPath: base + 'vendor/mediapipe/wasm/vision_wasm_internal.js',
        wasmBinaryPath: base + 'vendor/mediapipe/wasm/vision_wasm_internal.wasm'};
      const options = d => ({baseOptions: {modelAssetPath: base + 'pose_landmarker_lite.task', delegate: d}, runningMode: 'VIDEO',
        numPoses: 1, minPoseDetectionConfidence: .5, minPosePresenceConfidence: .5, minTrackingConfidence: .5, outputSegmentationMasks: false});
      if (preferred !== 'CPU') {
        try { landmarker = await PoseLandmarker.createFromOptions(fileset, options('GPU')); delegate = 'GPU'; }
        catch (e) { post({type: 'log', message: 'GPU delegate unavailable, using CPU: ' + (e?.message || e)}); }
      }
      if (!landmarker) { landmarker = await PoseLandmarker.createFromOptions(fileset, options('CPU')); delegate = 'CPU'; }
      return {delegate, loadMs: Math.round(now() - t0)};
    }

    function resetPerf() { Object.assign(perf, {start: now(), frames: 0, infer: [], recog: 0, maxGap: 0, prevRead: 0, total: 0, errors: 0}); }
    function flushPerf() {
      const t = now(), seconds = Math.max(.001, (t - perf.start) / 1000);
      const sorted = perf.infer.slice().sort((a, b) => a - b);
      const mean = sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : 0;
      post({type: 'perf', poseFps: perf.frames / seconds, inferMs: mean, inferP95: sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * .95))] : 0,
        recognitionMs: perf.frames ? perf.recog / perf.frames : 0, maxGapMs: perf.maxGap, delegate, width, height, errors: perf.errors, total: perf.total});
      perf.start = t; perf.frames = 0; perf.infer = []; perf.recog = 0; perf.maxGap = 0;
    }
    const perfTimer = setInterval(flushPerf, 1000);
    // No frames (camera stalled, unplugged, sleep) -> stop all motion, keep calibration.
    const watchdog = setInterval(() => {
      if (!lostSent && lastFrameAt && now() - lastFrameAt > 450) {
        lostSent = true; global.motionLost();
        post({type: 'motion', packet: {tracked: false, calibrated: false, x: 0, guard: false}, t: abs()});
        if (trackedPrev) { trackedPrev = false; post({type: 'event', kind: 'lost'}); }
        post({type: 'status', tracked: false, calibrated: calibratedPrev, progress: 0, reason: 'No camera frames', stalled: true});
      }
    }, 150);

    /** Runs inference on one frame (HTMLVideoElement, ImageBitmap or VideoFrame). Closes bitmaps and frames. */
    function process(source, fw, fh) {
      const closable = typeof source.close === 'function';
      if (!landmarker || paused) { if (closable) source.close(); post({type: 'skipped'}); return; }
      const readAt = now(), readAbs = abs();
      if (perf.prevRead) perf.maxGap = Math.max(perf.maxGap, readAt - perf.prevRead);
      perf.prevRead = readAt; lastFrameAt = readAt; lostSent = false;
      const ts = Math.max(lastTs + 1, Math.round(readAt)); lastTs = ts;
      width = fw; height = fh;
      let result;
      try { result = landmarker.detectForVideo(source, ts); }
      catch (e) { perf.errors++; if (closable) source.close(); post({type: 'skipped'}); if (perf.errors < 4) post({type: 'log', message: 'Inference error: ' + (e?.message || e)}); return; }
      if (closable) source.close();
      const inferMs = now() - readAt;
      const lm = result.landmarks[0];
      const points = new Array(lm ? lm.length * 4 : 0);
      if (lm) for (let i = 0; i < lm.length; i++) { const p = lm[i], o = i * 4; points[o] = p.x; points[o + 1] = p.y; points[o + 2] = p.z; points[o + 3] = p.visibility ?? 0; }
      const recogStart = now();
      const m = JSON.parse(global.motionProcess(points, ts, width, height, Math.round(inferMs), ts >= allowCalibrationAt));
      perf.frames++; perf.total++; perf.infer.push(inferMs); perf.recog += now() - recogStart;

      const packet = {tracked: m.tracked, calibrated: m.calibrated, x: m.x, guard: m.guard};
      if (m.move) packet.move = m.move;
      if (m.swing != null) packet.shot = {id: ++shotId, power: m.swing, stroke: 'auto', age: Math.max(0, m.swingLagMs)};
      post({type: 'motion', packet, z: m.z, t: readAbs, inferMs});

      // Edge-triggered gesture events for gesture tests, diagnostics and the play overlays.
      if (m.tracked !== trackedPrev) { trackedPrev = m.tracked; post({type: 'event', kind: m.tracked ? 'tracked' : 'lost'}); }
      if (m.calibrated !== calibratedPrev) { calibratedPrev = m.calibrated; if (m.calibrated) post({type: 'event', kind: 'calibrated'}); }
      if (m.swing != null) post({type: 'event', kind: 'attack', power: m.swing, detectMs: m.swingDetectMs, id: shotId, t: readAbs});
      if (m.blocked) post({type: 'event', kind: 'blocked'});
      if (m.guard !== guardPrev) { guardPrev = m.guard; post({type: 'event', kind: m.guard ? 'shield' : 'shieldDown'}); }
      const move = m.move || 'neutral';
      if (move !== movePrev) { movePrev = move; post({type: 'event', kind: move}); }

      if (wantLandmarks && readAt - lastLandmarks >= 30) {
        lastLandmarks = readAt;
        const copy = Float32Array.from(points);
        post({type: 'landmarks', points: copy, width, height}, [copy.buffer]);
      }
      if (readAt - lastStatus >= 160) {
        lastStatus = readAt;
        const visibility = {};
        for (const j of KEY_JOINTS) visibility[j] = lm && lm[j] ? +(lm[j].visibility ?? 0).toFixed(2) : 0;
        post({type: 'status', tracked: m.tracked, calibrated: m.calibrated, progress: m.progress, x: m.x, z: m.z,
          move, moveSignal: m.moveSignal ?? null, moveEntry: m.moveEntry ?? null, moveReason: m.moveReason ?? null,
          guard: m.guard, guardPending: m.guardPending, guardDecision: m.guardDecision,
          wristSpeed: m.wristSpeed, threshold: m.threshold, visibility,
          waiting: ts < allowCalibrationAt ? Math.ceil((allowCalibrationAt - ts) / 1000) : 0,
          decision: m.decision ?? null, armed: m.armed ?? null, samples: m.samples ?? null, travel: m.travel ?? null});
      }
    }

    // Decoupled mode alternative input: VideoFrames from a MediaStreamTrackProcessor.
    async function pump(readable) {
      const gen = ++streamGen, reader = readable.getReader();
      resetPerf(); lastFrameAt = 0; lostSent = true;
      try {
        while (gen === streamGen) {
          const {value: frame, done} = await reader.read();
          if (done) break;
          if (gen !== streamGen) { frame.close(); break; }
          process(frame, frame.displayWidth, frame.displayHeight);
        }
      } catch (e) {
        if (gen === streamGen) post({type: 'error', stage: 'camera', message: 'Camera stream ended: ' + (e?.message || e)});
      } finally { try { reader.releaseLock(); } catch {} try { readable.cancel(); } catch {} }
    }

    return {
      init, process, pump,
      configure: settings => JSON.parse(global.motionConfigure(JSON.stringify(settings))),
      streamStarted() { resetPerf(); lastFrameAt = 0; lostSent = true; },
      stopStream() { streamGen++; global.motionLost(); lastFrameAt = 0; lostSent = true; trackedPrev = false; },
      calibrate(delayMs) {
        global.motionReset(); trackedPrev = calibratedPrev = guardPrev = false; movePrev = 'neutral';
        allowCalibrationAt = Math.round(now() + (delayMs || 0));
      },
      setLandmarks(enabled) { wantLandmarks = enabled === true; },
      setPaused(value) { paused = value === true; if (paused) global.motionLost(); },
      close() { streamGen++; clearInterval(perfTimer); clearInterval(watchdog); landmarker?.close(); landmarker = null; },
      get delegate() { return delegate; },
      get ready() { return !!landmarker; },
    };
  };
})(self);
