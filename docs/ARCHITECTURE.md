# Architecture

- lib/main.dart: app entry point and the only platform branch (Windows → desktop shell, otherwise the phone controller).
- lib/companion/: additive universal controller shell with secure URL validation, restricted WebView navigation, a versioned JavaScript bridge, Android inertial sensor streaming, QR pairing entry and motion diagnostics. See [companion architecture](COMPANION.md).
- lib/motion/: platform-neutral recognition shared by phone and desktop — per-game `MotionProfile`, `MotionInterpreter` (swing + guard + movement) and the opponent-relative `RelativeMovement` recognizer. Pure Dart; compiled to JavaScript for the desktop pose pipeline.
- lib/desktop/ and windows/runner/: Windows desktop shell and native WebView2 game host — see [WINDOWS-DESKTOP.md](WINDOWS-DESKTOP.md).
- desktop_web/: desktop game host page, pose pipeline (MediaPipe + Dart recognizers) and vendored MediaPipe runtime.
- assets/display/display-core.js: game hosting shared by the TV shell and the desktop host (iframe, options, audio, packets).
- lib/app_controller.dart: shared state; display server, camera/motion input and touch input (only one drives the TV at a time).
- lib/games.dart: per-game UI metadata and position ranges.
- lib/ui/: home page (game, TV connection, play mode), motion page (camera + gesture settings), touch page (landscape on-screen controller).
- lib/pose_engine.dart and lib/guard_engine.dart: body movement, swing and defensive gesture interpretation.
- lib/display_server.dart: local HTTP asset host and authenticated single-display WebSocket session; on Windows also the phone controller page (`/pad`) and its socket, handled by lib/pad_hub.dart.
- android/app/src/main/kotlin/: native CameraX and asynchronous MediaPipe integration.
- android/app/src/main/kotlin/MotionSensorBridge.kt: timestamped SensorManager stream for the universal controller WebView. Samples are batched to Flutter, queue-bounded, and stopped on lifecycle/page teardown.
- assets/display/index.html and shell.js: shared TV connection, waiting screen and game switching. There is no pairing code; the socket only checks same-origin, so use a private Wi-Fi network.
- assets/display/games/tennis/: Smash Tennis display, physics and game assets. assist.js holds the Family-play planner, swing timing and CPU model (see [Family and Advanced play](FAMILY-TENNIS.md)).
- assets/display/games/fight/: Little Knights combat and game assets.
- assets/display/vendor/three/: shared rendering dependency.

Per-game options chosen on the phone (e.g. tennis play style and CPU level) travel as an `options` message that the shell re-delivers whenever the game loads; games can send `telemetry` back to the phone the same way. Swing packets carry their age on the phone and the shell adds half the measured round trip, so games can judge timing independently of latency.

Each game owns its browser simulation and assets. The shared shell loads only one game at a time. Switching games preserves the TV connection and camera calibration but starts a fresh match. The Android application ID com.smashgames.smash_tennis is deliberately retained for compatibility with installed builds; the Dart package is now motion_games.

Future games can be added through the shell route registry, Flutter selector and game-specific input interpretation. No third game is included yet.

## Two-player duel (Little Knights, KayKit Brawl)

One phone camera tracks two people. With **2 Players** chosen (home screen Play sheet, Little Knights and KayKit Brawl; `AppController.duelGames`), the native landmarker runs with `setNumPoses(2)` and sends any extra person as `others` alongside `points`. lib/duel_tracker.dart assigns people to players by side (the players' left is player 1); if one person leaves the frame, the remaining person keeps the slot nearest their last position. Each player has their own `PoseEngine` and `GuardEngine` with shared settings; a duel accepts slashes from either arm because one sword-hand setting cannot fit two people.

Player 2 travels in the same `motion` packet as a `p2` object (`tracked`, `calibrated`, `x`, `guard`, optional `shot` with its own id). The presence of `p2`, even untracked, turns off the CPU opponent; the round runs only while both players are tracked. The shell strips both swings from the state it re-delivers and marks both players untracked when packets stop. Tracking two people costs extra inference time and is less reliable when the players overlap, so they should stand apart, facing the camera.

Two-person tracking regularly misses one player for a frame or two, most of all as the players step toward each other. In a duel each `PoseEngine` therefore holds the player's last position and guard for up to `AppController.duelHoldMs` (450 ms) before reporting them lost (`PoseEngine.holdMs`), and smooths side-to-side movement a little more. Without the hold, every miss snapped that character back to its starting spot and paused the round. The games also move a character only once its target is clearly away (hysteresis), so tracking noise does not flick it between walking and standing.

## Phone controllers and Player 2's view (Windows)

`lib/pad_hub.dart` accepts browser phone controllers (`assets/display/pad.html`) on the display server's `/pad-stream`, one token per player slot; see [Windows desktop](WINDOWS-DESKTOP.md#desktop-experience). The desktop host page merges phone players into the ordinary motion packet (Player 1) and `p2` (Player 2), marked `pad: true`, so the games treat a phone like a tracked player. A `p2` in Smash Tennis packets starts a two-person match (`state.mode = 'versus'`, both players Family when on phones); `tools/tennis_versus_test.mjs` plays one in a browser.

The game selection can carry a `view` (`p2`). Smash Tennis loaded with `view=p2` renders `mirror` snapshots of a match simulated elsewhere, from Player 2's end, and runs no rules itself. `display-core.js` adds the view to the game URL, delivers `mirror` packets to such a page, and passes a game's outgoing snapshots to its host (`onMirror`).

## Universal companion (foundation)

The companion path in `lib/companion/` scans a QR URL or accepts an HTTPS URL, opens the paired page in a restricted WebView, and exposes bridge version 1. Android uses `SensorManager` directly for native monotonic timestamps and batches events to Flutter. Windows serves a separate HTTPS Companion QR on port 8788 with a short-lived self-signed leaf certificate whose SHA-256 fingerprint is included in that QR. The Android WebView accepts only the matching certificate and exact paired page; the original port 8787 browser QR remains available for touch controllers. Bowling opens an experimental calibrated swing page and feeds bounded aim estimates into the existing PadHub and authoritative Windows bowling simulation; other Companion routes retain touch control. This estimator has not been validated on a physical phone. See [docs/COMPANION.md](COMPANION.md) for the API, limits, security boundary and remaining integrations.

## Play-again popup

When a match ends, each game waits for its celebration to finish, then posts `match-over` (with a winner line) to the shell, and posts `match-reset` when a new match starts. The shell shows one shared popup over any game. Players restart from it with the button (TV remote or mouse), with a new swing from either player (or the touch action button), or with Restart on the phone. Swings that arrive in the first 800 ms are ignored, and the swing that restarts the match is not passed on to the game.
