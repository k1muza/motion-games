# Architecture

- lib/main.dart: app entry point and the only platform branch (Windows → desktop shell, otherwise the phone controller).
- lib/motion/: platform-neutral recognition shared by phone and desktop — per-game `MotionProfile`, `MotionInterpreter` (swing + guard + movement) and the opponent-relative `RelativeMovement` recognizer. Pure Dart; compiled to JavaScript for the desktop pose pipeline.
- lib/desktop/ and windows/runner/: Windows desktop shell and native WebView2 game host — see [WINDOWS-DESKTOP.md](WINDOWS-DESKTOP.md).
- desktop_web/: desktop game host page, pose pipeline (MediaPipe + Dart recognizers) and vendored MediaPipe runtime.
- assets/display/display-core.js: game hosting shared by the TV shell and the desktop host (iframe, options, audio, packets).
- lib/app_controller.dart: shared state; display server, camera/motion input and touch input (only one drives the TV at a time).
- lib/games.dart: per-game UI metadata and position ranges.
- lib/ui/: home page (game, TV connection, play mode), motion page (camera + gesture settings), touch page (landscape on-screen controller).
- lib/pose_engine.dart and lib/guard_engine.dart: body movement, swing and defensive gesture interpretation.
- lib/display_server.dart: local HTTP asset host and authenticated single-display WebSocket session.
- android/app/src/main/kotlin/: native CameraX and asynchronous MediaPipe integration.
- assets/display/index.html and shell.js: shared TV connection, waiting screen and game switching. There is no pairing code; the socket only checks same-origin, so use a private Wi-Fi network.
- assets/display/games/tennis/: Smash Tennis display, physics and game assets. assist.js holds the Family-play planner, swing timing and CPU model (see [Family and Advanced play](FAMILY-TENNIS.md)).
- assets/display/games/fight/: Little Knights combat and game assets.
- assets/display/vendor/three/: shared rendering dependency.

Per-game options chosen on the phone (e.g. tennis play style and CPU level) travel as an `options` message that the shell re-delivers whenever the game loads; games can send `telemetry` back to the phone the same way. Swing packets carry their age on the phone and the shell adds half the measured round trip, so games can judge timing independently of latency.

Each game owns its browser simulation and assets. The shared shell loads only one game at a time. Switching games preserves the TV connection and camera calibration but starts a fresh match. The Android application ID com.smashgames.smash_tennis is deliberately retained for compatibility with installed builds; the Dart package is now motion_games.

Future games can be added through the shell route registry, Flutter selector and game-specific input interpretation. No third game is included yet.
