# Adventure Golf motion controls

The original Adventure Golf project remains independent. The 26 streamed holes, terrain and ball are bundled under assets/display/games/golf. Use the Windows library and pair Player 1 through the Android Companion app; browser /pad provides a touch fallback. The legacy phone-host mode is not a golf host.

## Controller

Hold the phone securely with both hands, top pointing diagonally down and screen facing the TV. Start the hole from the overview, tap Ready once to start native motion sensors, and hold still. Relative yaw aims the shot; the first deliberate backward tilt locks the aim, with haptic feedback. Backswing magnitude predicts power live. The forward stroke must cross the neutral angular position; it generates exactly one putt for the current shot epoch. Actual contact velocity is recorded for later tuning. The next shot re-establishes the reference during a short stationary hold without asking for another calibration button.

Initial tuning: 3 degrees minimum backswing, 55 degrees full power, nonlinear amplitude curve power = clamp((backswing / 55 degrees)^1.6, 0, 1). This first version intentionally uses 100% amplitude for predictable family play. No double integration of acceleration or inferred centimetres. Translation-only strokes are not yet supported. All thresholds are provisional, pending real-device recordings.

## Offline playground

Android Companion -> Golf Motion Playground (offline). Select a movement label, start recording, make ten strokes at that strength, stop, and export the JSON. Record gentle, medium, strong, aim-only, and grip-adjustment sets. The lab provides aim, pitch, maximum backswing, power, angular contact velocity, count, haptic feedback and raw timestamped samples. It uses the same recognizer source as the phone controller (embedded inline for offline file WebView loading). Keep the two copies in sync.

## Verification

- node tools/golf-motion.test.mjs — synthetic yaw, five strengths, one-shot and interruption tests.
- python tools/golf_controller_smoke.py — local Chromium embedded controller test, all 26 holes, stale/duplicate shot rejection.
- flutter analyze and Android/Windows device builds still require the repository's Flutter dependencies to be installed.
- Real-phone calibration, latency, physical gesture recognition and TV performance remain to be tested.
