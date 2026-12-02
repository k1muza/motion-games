# Little Knights webcam pose playground

From the repository root, with Python 3, Node.js/npm and Flutter's Dart on PATH:

    python tools/pose_playground.py

The launcher compiles the actual Dart pose/guard recognizers, downloads pinned MediaPipe Tasks Vision 0.10.21 via npm on first launch, copies the repository's Lite model, serves only build/pose-playground on 127.0.0.1:8765 and opens the browser. Subsequent runs reuse installed MediaPipe. Allow webcam permission and click Start webcam. No TV, Android build or game assets are required. The launcher watches source files and refreshes the browser automatically. Stop with Ctrl+C. Use --port 8766 if the port is occupied.

## Quick test

1. Choose Production and show shoulders, hips and both hands. Wait for calibration.
2. Make ten distinct sword-arm swings. Compare attack count to your attempts. Check the decision, candidate samples, wrist speed, cooldown and visibility if a swing is missed.
3. Raise the free hand near your chest to guard; verify the shield indicator, then lower it.
4. Side-step in both directions; verify the left/right indicators. Move toward/away from the camera to observe estimated depth (diagnostic only, not currently a Little Knights control).
5. Choose Upper-body swing experiment and sit closer, with shoulders and arms visible but hips out of view. Compare swing detection. The default experimental shield mode uses shoulder scale and the free hand without requiring hip visibility. Select Original hip-dependent shield for comparison.
6. Repeat with a 10 FPS cap and compare. The cap is frame sampling, not a simulation of Android inference/transport latency.
7. Stop the webcam and verify the camera light turns off. Closing the page also stops the stream.

The browser uses the same production Dart swing engine and guard engine; diagnostic instrumentation is opt-in and disabled in the Android game. The upper-body swing experiment is an existing alternate configuration. The default experimental recovery and upper-body shield modes are opt-in engine settings, enabled in the playground only. The game retains its previous defaults. The wrist speed, threshold, candidate state and re-arm timer are internal recognizer values. Elbow angle is an observational 2D measurement, not a production detection criterion. Movement arrows use a display-only 0.12 deadzone. Attack indicator stays lit 350 ms. Independent attack and shield toasts stay visible for 1.8 seconds. Each shield raise counts once until lowered; both counters can be cleared without recalibration. No webcam data is stored or uploaded by the playground.

Browser MediaPipe and native Android CameraX/MediaPipe differ, so webcam results do not establish phone performance. No combat simulation, animation, recording or TV networking is included.

## Validation

    flutter test test/pose_engine_test.dart test/guard_engine_test.dart
    python tools/pose_playground.py

The first launch needs internet access for npm dependencies. Browser build and real-webcam validation are required on the target computer.

## Recovery and shield experiments (UI v4)

A confirmed swing locks the experimental recognizer until at least 250 ms have elapsed since the attack and the observed wrist speed remains below 1.0 normalized torso lengths/sec for 110 ms. No automatic 600 ms re-arm occurs in this mode. This is a deliberate conservative baseline: fast uninterrupted combinations may be missed. Compare against Original timeout (600 ms). Try ten single swings including follow-through, then ten distinct swings with a brief pause, and compare counts.

For the shield, raise the non-sword hand toward the chest or shoulder with wrist above elbow and hold for 100 ms; lower it to release. The blue toast and count are separate from the attack feedback. Try holding for several seconds, lowering and raising again, then guarding while swinging. Expected: one count per held guard, and independent attack events. Shield visibility loss clears guard. Browser and physical validation are still required.

## Sustained performance and combat rules (UI v5)

The default Shield blocks attacks rule counts a recognised swing as blocked if guard is active on its confirmation frame; blocked swings are never queued. The allowed and blocked counts together represent recognised swings. Select Allow both for the previous behaviour. This is a playground-only combat policy; the actual game has not been changed.

Run with the same camera framing, FPS cap and overlay settings for at least five minutes. Note first versus latest five-second FPS and mean inference latency, recognition/UI work, longest processed-frame gap and model delegate. The first two seconds are excluded from window comparisons. Turn off the skeleton overlay for an A/B run; changing overlay or FPS cap restarts performance measurements. Stop/start recreates the MediaPipe model and clears the session statistics. Compare CPU/GPU usage and temperature externally if inference deteriorates; these are not measured by the page. The diagnostic panel measures synchronous main-thread work, not complete rendering or camera latency.

## Automatic reload (UI v6)

The same launch command now enables live reload by default:

    python tools/pose_playground.py

Save index.html to refresh the browser without recompiling Dart. Changes to bridge.dart or Dart files under lib/ trigger a Dart-to-JavaScript rebuild. Changes to the versioned Lite model copy the updated model. The watcher polls at 400 ms and debounces edits for 500 ms. Generated build files and node_modules are excluded. The browser polls the local revision endpoint once per second; it reloads only after successful publishing. Compilation errors leave the last successful page running and are reported in the terminal; saving a fix retries the build. Settings are restored across automatic reloads and an active webcam is restarted, subject to browser permissions. Counters, calibration and performance statistics reset. To disable watching:

    python tools/pose_playground.py --no-watch

Changes to the Python launcher itself require restarting it. No additional Python dependencies are required.
