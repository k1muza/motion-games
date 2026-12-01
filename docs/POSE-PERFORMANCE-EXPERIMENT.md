# Pose throughput experiment

Baseline: Pixel 7 Pro, GPU, 8.8–9.8 delivered pose FPS, reported 50–51 ms inference, 7–29 ms TV RTT. Screenshots were taken during partial body tracking/calibration and with 8% battery. These are observations, not controlled measurements.

This branch preserves the game engines and adds a performance lab to the motion page. Defaults match the existing camera pipeline (GPU requested, front, 480×360 requested, preview bound, LIVE_STREAM, fixed 30 FPS requested). Actual CameraX resolution may differ from requested resolution.

## Protocol

Charge the device, turn off battery saver, use bright consistent lighting, place the phone on a stand with shoulders/hips/wrists visible, use the same game and location, and connect the TV. Allow calibration plus at least 10 seconds of warmup after each camera restart. Copy three consecutive five-second samples for each condition; repeat the baseline at the end to detect thermal drift. Use the same short sequence of stationary tracking, side steps and controlled swings. Keep sensitivity fixed.

| Run | Delegate | Requested resolution | Preview | MediaPipe mode | Fixed 30 |
|---|---|---|---|---|---|
| A | GPU | 480×360 | on | LIVE_STREAM | on |
| B | CPU | 480×360 | on | LIVE_STREAM | on |
| C | GPU | 480×360 | off | LIVE_STREAM | on |
| D | GPU | 320×240 | on | LIVE_STREAM | on |
| E | GPU | 640×480 | on | LIVE_STREAM | on |
| F | GPU | 480×360 | on | VIDEO | on |
| G | GPU | 480×360 | on | LIVE_STREAM | off |
| H | GPU | 480×360 | on | LIVE_STREAM | on |

Verify actual delegate and resolution in every sample. If a combination cannot bind or initialize, record the error, restore baseline. Test best candidate with preview off, then 10 minutes of gameplay to check sustained FPS, heat and gesture quality. Preview off unbinds the actual Preview use case, not just hides the image. Skeleton continues to render.

## Metric definitions

- Analyzer FPS: ImageAnalysis callbacks delivered by CameraX, not raw sensor FPS. CameraX may already discard frames.
- Submitted FPS: inputs passed to MediaPipe. Busy drops: frames explicitly skipped by the app's in-flight gate.
- Native result FPS: returned results including empty poses. Valid FPS: results containing landmarks, not necessarily all joints required for gameplay.
- Preparation: bitmap copy, rotation and MPImage construction in the analyzer, excluding CameraX's upstream RGBA conversion.
- Inference: time from submission timestamp until native result processing begins, not pure model compute. Mean and p95 of completed results per window.
- Dart FPS: pose events processed by Flutter's existing counter. TV RTT: round trip, not end-to-end visual latency. Compare native and Dart rates; no synchronized camera-to-TV timing is claimed.
- Five-second windows may have a small in-flight boundary mismatch. VIDEO mode blocks only the background analyzer executor; CameraX KEEP_ONLY_LATEST handles backpressure. The explicit busy-drop count is therefore not comparable with hidden CameraX drops in VIDEO mode.

Target at least 20 valid pose FPS sustained with accurate tracking, preferably 25–30, and lower p95 latency. No promise of target attainment. Do not add a second pose until the single-person baseline is adequate.

## Build / validation

From repository root: flutter pub get; flutter analyze; flutter test; flutter build apk --release --target-platform android-arm64 --dart-define=POSE_LAB=true. The performance lab panel is hidden in normal release builds; it appears in debug builds or when POSE_LAB=true is defined. Install on Pixel and run the matrix. The Android build compiles; no hardware benchmark is claimed yet. MoveNet is deferred until these controlled results identify MediaPipe as the limiting factor.

## Follow-up: oversized camera stream

Device sample from original diagnostic commit: requested 480×360, delivered 1080×1080, analyzer 26.2 FPS, submitted/native/landmark-bearing 9.1 FPS, preparation 21.8 ms, mean inference 48.9 ms, p95 69 ms, busy drops 87, errors 0. Battery 4%, no TV RTT shown. This is not a controlled warmed-up test.

Replace deprecated target resolution with a 4:3 ResolutionSelector preferring the closest lower resolution before higher fallback. Independently cap the long edge of the bitmap submitted to MediaPipe at the selected width (320, 480 or 640); rotation and resize use a single reused output bitmap. The camera frame may still be larger and upstream RGBA conversion/copy remain costs. Record both actual camera frame and actual MediaPipe bitmap dimensions. A square camera frame will stay square; it must not be stretched into 4:3. Compare the new default to the original sample, then run the preview-off and CPU/VIDEO comparisons. Confirm shoulder/hip/wrist visibility and preview landmark alignment before using any selected resolution for gameplay.

The new code has not been compiled or benchmarked on a device. No FPS improvement is claimed yet.
