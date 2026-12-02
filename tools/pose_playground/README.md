# Little Knights webcam pose playground

From the repository root, with Python 3, Node.js/npm and Flutter's Dart on PATH:

    python tools/pose_playground.py

The launcher compiles the actual Dart pose/guard recognizers, downloads pinned MediaPipe Tasks Vision 0.10.21 via npm on first launch, copies the repository's Lite model, serves only build/pose-playground on 127.0.0.1:8765 and opens the browser. Subsequent runs reuse installed MediaPipe. Allow webcam permission and click Start webcam. No TV, Android build or game assets are required. Run the launcher again after Dart edits. Stop with Ctrl+C. Use --port 8766 if the port is occupied.

## Quick test

1. Choose Production and show shoulders, hips and both hands. Wait for calibration.
2. Make ten distinct sword-arm swings. Compare attack count to your attempts. Check the decision, candidate samples, wrist speed, cooldown and visibility if a swing is missed.
3. Raise the free hand near your chest to guard; verify the shield indicator, then lower it.
4. Side-step in both directions; verify the left/right indicators. Move toward/away from the camera to observe estimated depth (diagnostic only, not currently a Little Knights control).
5. Choose Upper-body swing experiment and sit closer, with shoulders and arms visible but hips out of view. Compare swing detection. Guard still uses the unmodified production hip-dependent recognizer.
6. Repeat with a 10 FPS cap and compare. The cap is frame sampling, not a simulation of Android inference/transport latency.
7. Stop the webcam and verify the camera light turns off. Closing the page also stops the stream.

The browser uses the same production Dart swing engine and guard engine; diagnostic instrumentation is opt-in and disabled in the Android game. The upper-body experiment is an existing alternate configuration, not a new production feature. The wrist speed, threshold, candidate state and re-arm timer are internal recognizer values. Elbow angle is an observational 2D measurement, not a production detection criterion. Movement arrows use a display-only 0.12 deadzone. Attack indicator stays lit 350 ms so it is visible to a tester. No webcam data is stored or uploaded by the playground.

Browser MediaPipe and native Android CameraX/MediaPipe differ, so webcam results do not establish phone performance. No combat simulation, animation, recording or TV networking is included.

## Validation

    flutter test test/pose_engine_test.dart test/guard_engine_test.dart
    python tools/pose_playground.py

The first launch needs internet access for npm dependencies. Browser build and real-webcam validation are required on the target computer.
