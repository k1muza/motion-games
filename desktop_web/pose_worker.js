// Decoupled pose pipeline: runs pose_pipeline.js in a Web Worker. Rendering is never blocked by inference,
// but on integrated GPUs inference slows while the game renders (see pose_pipeline.js). Selected with the
// "decoupled" pipeline setting; the default runs the same pipeline frame-synchronously on the host page.
'use strict';
self.exports = {};
self.module = {exports: self.exports};
importScripts('vendor/mediapipe/vision_bundle.js', 'motion_bridge.js', 'pose_pipeline.js');
const pipeline = self.createPosePipeline((m, transfer) => self.postMessage(m, transfer || []));

self.onmessage = async e => {
  const d = e.data;
  try {
    switch (d.type) {
      case 'init': self.postMessage({type: 'ready', ...(await pipeline.init(d.base, d.delegate))}); break;
      case 'configure': self.postMessage({type: 'configured', result: pipeline.configure(d.settings)}); break;
      // One ImageBitmap of the preview video at a time: the host sends the next after 'motion'/'skipped'.
      case 'bitmap': pipeline.process(d.bitmap, d.bitmap.width, d.bitmap.height); break;
      case 'stream': pipeline.pump(d.readable); break;
      case 'stopStream': pipeline.stopStream(); break;
      case 'calibrate': pipeline.calibrate(d.delayMs); break;
      case 'landmarks': pipeline.setLandmarks(d.enabled); break;
      case 'pause': pipeline.setPaused(d.paused); break;
      case 'close': pipeline.close(); self.close(); break;
    }
  } catch (err) {
    self.postMessage({type: 'error', stage: d.type, message: String(err?.message || err)});
  }
};
