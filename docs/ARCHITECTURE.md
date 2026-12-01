# Architecture

- lib/main.dart: app entry point.
- lib/app_controller.dart: shared state; display server, camera/motion input and touch input (only one drives the TV at a time).
- lib/games.dart: per-game UI metadata and position ranges.
- lib/ui/: home page (game, TV connection, play mode), motion page (camera + gesture settings), touch page (landscape on-screen controller).
- lib/pose_engine.dart and lib/guard_engine.dart: body movement, swing and defensive gesture interpretation.
- lib/display_server.dart: local HTTP asset host and authenticated single-display WebSocket session.
- android/app/src/main/kotlin/: native CameraX and asynchronous MediaPipe integration.
- assets/display/index.html and shell.js: shared TV connection, waiting screen and game switching. There is no pairing code; the socket only checks same-origin, so use a private Wi-Fi network.
- assets/display/games/tennis/: Smash Tennis display, physics and game assets.
- assets/display/games/fight/: Little Knights combat and game assets.
- assets/display/vendor/three/: shared rendering dependency.

Each game owns its browser simulation and assets. The shared shell loads only one game at a time. Switching games preserves the TV connection and camera calibration but starts a fresh match. The Android application ID com.smashgames.smash_tennis is deliberately retained for compatibility with installed builds; the Dart package is now motion_games.

Future games can be added through the shell route registry, Flutter selector and game-specific input interpretation. No third game is included yet.
