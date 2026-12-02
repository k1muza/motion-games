# MediaPipe Tasks Vision runtime (vendored)

- Package: `@mediapipe/tasks-vision` 0.10.21 (npm), Apache License 2.0, © Google LLC — https://github.com/google-ai-edge/mediapipe
- Files: `vision_bundle.cjs` and the SIMD WebAssembly build (`wasm/vision_wasm_internal.{js,wasm}`). The non-SIMD build is omitted: every WebView2 runtime supports WebAssembly SIMD.
- Same version as the webcam pose playground (`tools/pose_playground.py`).

SHA-256:

    bf58c9b3f592304422947b51e1f7de360c67d4dfeaa900064352da0c5a7c9115  vision_bundle.cjs
    4a97e2520ba506c680ecd6ba6acfb146888afa0e2746d57f205352bc6ebb82eb  wasm/vision_wasm_internal.js
    f00ec4731faa23b3e714d00e88d4d10e2df5c0a427d3a2b4ae6e3526fdd14ef7  wasm/vision_wasm_internal.wasm

The pose model (`pose_landmarker_lite.task`) is not duplicated here; the Windows build copies it from `android/app/src/main/assets/`.
