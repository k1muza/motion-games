# Windows desktop

Motion Games runs natively on Windows from the same Flutter codebase as the Android app. The computer's webcam is the controller, and games play directly on the computer: in a window, full screen, or full screen on a TV or second monitor while the controls stay on the main screen. No phone or TV is required.

## Architecture

```
┌──────────────────────── motion_games.exe (Flutter, Windows) ────────────────────────┐
│ lib/desktop/   library · camera setup · settings · diagnostics · now-playing panel  │
│   DesktopController ── DesktopPlatform (method channel "motion/desktop")            │
│ windows/runner/desktop_host.cpp   full screen · displays · game window · power      │
│ windows/runner/game_view.cpp      WebView2 controller in a native child window ─┐   │
└──────────────────────────────────────────────────────────────────────────────────┼───┘
                                                                                     │
   https://motiongames.example/  →  data/flutter_assets/assets/display  (virtual host mapping)
   ┌──────────── desktop/play.html (host page) ─────────────────────────────────────┐
   │ getUserMedia → <video> ─┬─ pose_pipeline.js: MediaPipe Pose Landmarker (GPU)    │
   │                         │     → motion_bridge.js (lib/motion, Dart → JS)        │
   │                         │     → motion packet {tracked, x, move, guard, shot}   │
   │                         └─ camera preview / skeleton (setup, picture-in-picture)│
   │ display-core.js (shared with the TV shell) → <iframe> games/fight|tennis|bowling│
   │ pause · calibration · tracking-loss overlays · developer HUD                    │
   └─────────────────────────────────────────────────────────────────────────────────┘
```

What is shared with Android, unchanged or through common modules:

| Shared | Where |
|---|---|
| Swing, guard and movement recognizers | `lib/pose_engine.dart`, `lib/guard_engine.dart`, `lib/motion/` (compiled to JS for desktop) |
| Per-game recognition settings | `lib/motion/motion_profile.dart` (`MotionProfile.forGame`) |
| Game metadata | `lib/games.dart` (desktop adds artwork and webcam instructions in `lib/desktop/catalog.dart`) |
| Game engines, models, animations, audio | `assets/display/games/*`, `assets/display/audio.js` |
| Game hosting (iframe, options, audio, packets) | `assets/display/display-core.js` (TV `shell.js` and desktop `host.js`) |
| Pose model | `android/app/src/main/assets/pose_landmarker_lite.task` (copied at build) |

Platform-specific: camera capture and pose inference (CameraX/MediaPipe on Android; WebView2 `getUserMedia` + MediaPipe Tasks Web on Windows), window and display management, and the shell UI. `lib/main.dart` is the only place that branches on the platform.

### Why WebView2, hosted natively

- **The games are already web pages.** Hosting them in WebView2 (Chromium, GPU-accelerated WebGL) avoids rebuilding engines or assets. The browser-based MediaPipe pipeline is the one the playground validated.
- **Native child window rather than a texture.** Flutter WebView plugins for Windows (`webview_windows`, `flutter_inappwebview`) render the page into a Flutter texture through Windows Graphics Capture. That adds a copy per frame and frame-pacing latency to a 3D game. Here the WebView2 controller draws into its own child window, positioned over a Flutter placeholder (`GameViewSlot`) or filling the window during play. The cost is that Flutter cannot paint over the game, so in-game overlays (pause, calibration, tracking loss) are HTML.
- **Virtual host mapping, not a local server.** The bundled `display` folder is served as `https://motiongames.example/`: a secure context for camera access, with no open port, firewall prompt or HTTP server. Camera permission is granted only to that origin; microphone and other permissions are refused; navigation away from the origin and pop-ups are blocked.
- **One view for setup and play.** The same WebView (camera, model, game) is reused across camera setup, diagnostics and gameplay. It is reparented, not reloaded, when a game moves to a TV.
- **Native MediaPipe (C++) on Windows** is not distributed by Google as a prebuilt Tasks library and would need a Bazel build of MediaPipe plus a separate camera stack (Media Foundation). That is considerably more code to maintain, for a pipeline whose measured bottleneck is the GPU it would share anyway (below). It was not pursued.

### Pose pipeline: measured, not assumed

The playground runs inference on the page's main thread. Putting the game in a same-origin iframe means inference and rendering share one thread. The obvious fix, moving inference to a Web Worker, was prototyped and measured first.

Setup: Edge/WebView2 158, Intel Core i7-1255U, Intel Iris Xe (integrated), on battery (Balanced power plan). Chromium fake camera fed with a 640×480 30 FPS recording of a person exercising (a local test fixture, not committed). Little Knights running at 1280×720 unless noted. 20–40 s per configuration after warm-up.

| Configuration | Pose results/s | Inference mean | Game render FPS |
|---|---|---|---|
| Worker, no game running (setup screen) | 25 | 27 ms | — |
| Worker (GPU delegate) + game | **15** | 66 ms | 60 |
| Worker + game, MSAA off / 75% scale / 30 FPS cap | 14–15 | 47–66 ms | 60 |
| Worker + game in a separate renderer process | 10–13 | 76–94 ms | 53–55 |
| Main thread + game in separate renderer process | 19–21 | 46–53 ms | 54–57 |
| Worker, CPU delegate + game | 15 | 67 ms | 60 |
| Main thread (CPU delegate) + game | 23 | 41 ms | 23 |
| **Main thread, frame-synchronous (GPU) + game** | **27–31** | **28–30 ms** | **31–33** |

Findings:

- On an integrated GPU, MediaPipe's synchronous GPU readback is delayed by every WebGL frame the game submits. A worker keeps the game at 60 FPS but halves pose throughput to 15/s. Lighter rendering does not help, because the bottleneck is GPU synchronisation, not fill rate. The CPU delegate behaves the same, because MediaPipe still converts input images through WebGL.
- In isolation the worker is as fast as the main thread (22 ms), so the cost is contention, not the worker.
- Running inference on the same thread as the game, once per new camera frame (`requestVideoFrameCallback`), lets inference and rendering take turns instead of competing. Pose keeps the camera's rate (about 30/s) and the game renders at about 30 FPS on this GPU. On a faster GPU, where inference plus rendering fit in one display frame, the game rises toward 60 FPS by itself.

**Default: frame-synchronous** ("Responsive motion" in Settings). The worker pipeline remains available as "Smoother graphics" for machines with GPU headroom, or for players who prefer frame rate over tracking rate. Both run the same `pose_pipeline.js`. Input is delivered to the game synchronously (`dispatchEvent`), so the game acts on a pose in the same rendered frame.

## Sustained gameplay measurement

One 10-minute run of Little Knights against the CPU, release build, same machine and fake camera as above, **on battery**, logged with `--perf-log`:

| | First minute | Last minute |
|---|---|---|
| Pose results/s | 29.6 | 11.3 |
| Inference mean | 29 ms | 113 ms |
| Game render FPS | 36 | 11.5 |
| Camera frame → game input | 29 ms | — |
| Attack → on-screen animation | 139 ms | — |

Over the run: process CPU about 14.5 %, GPU 3D engine 64 % on average (peak 91 %), one stall of about 21 s, worst frame gap in the last minute 343 ms. The page's JavaScript heap stayed flat at about 26 MB, while the process's private memory grew from 981 to 1171 MB.

**Not yet explained.** Pose rate and rendering fell together from about minute 4. Battery power management, thermal throttling or a GPU-side leak would all look like this. The flat JS heap rules out a leak in the host page or recognizers, but not in WebGL or MediaPipe GPU resources. The next measurement is the same run on mains power, plus a run with the camera only (no game), to separate the two. Until then, the first-minute figures should not be read as sustained performance.

### Calibrating with recordings

Recognizer tuning for the webcam profile was checked against real recordings of a player, not only synthetic motion:

1. Record short clips of one gesture type each (chops, shield, steps toward and away from the camera, a mixed sequence, a seated sequence). The recordings stay on the developer's machine; video files are git-ignored.
2. Extract landmarks with the app's own model (MediaPipe Pose Landmarker lite) into JSON, with each frame's real timestamp (`ffmpeg -vf showinfo`), not an assumed frame rate.
3. `dart run tools/motion_replay.dart clip.json [--trace]` replays the landmarks through `lib/motion` and lists every recognised event; `--trace` prints each frame's swing decision.
4. Establish ground truth from the video frame by frame and encode it as a test.

`test/webcam_recordings_test.dart` holds five such clips as reduced landmark fixtures (`test/fixtures/webcam/`: nine joints per frame, no images). It found what the synthetic tests had not: the raised arm before an overhead chop counted as a second attack; at 15 FPS a fast strike can appear in a single frame; a change of direction mid-combo dropped a strike; and seated, the hands resting below the image were guessed by the model and jittered into false attacks. Current results: 15/15 standing chops, 8/8 seated chops, 9/9 shields, 2/2 advances, no false or duplicate attacks, and an attack made with the shield raised is reported as blocked.

**End to end in the app.** The same clips were then played through the release build as a Chromium fake camera (`MOTION_GAMES_BROWSER_ARGS`), Little Knights in `--practice` mode (no damage, no round clock, passive opponent), once each with an 8 s still lead-in so loading, calibration and the countdown finish first. `--perf-log` records every recognised event and whether the knight started a swing.

| Clip | Recognised | Knight swung |
|---|---|---|
| Standing chops | 15/15 attacks | 15/15 |
| Shield | 5/5 | — |
| Advance and return | 2/2 | — |
| Mixed | 6/6 attacks, 5/5 shields, 1/1 blocked | 7/7 (one extra attack at the lead-in splice) |
| Seated | 7/8 attacks, 2/2 shields, 1/1 lean | 7/7 |

The one live miss is the first of two seated chops 0.4 s apart. These runs also exposed two game-side faults, now fixed. A queued camera attack expired after 0.4 s while the 1 s swing was still playing, so in quick combos about every second attack was lost: a camera attack during the recovery after the strike now starts the next swing at once, and an earlier one waits up to 0.9 s. Separately, session options (Player 2, Brawl fighters, tennis style and level) were sent before the game packet and dropped on the first game after launch (`tools/display_core_test.mjs`).

The test webcam delivered **15 FPS** in normal indoor light for four of the five clips (30 FPS for the fifth). Many webcams halve their frame rate in dim light to lengthen exposure. Recognition copes with 15 FPS, but attacks feel sharper at 30, so the pose rate in Settings › Developer tools is worth checking in a dim room.

## Desktop experience

- **Library** (`lib/desktop/ui/library_page.dart`). The selected game's artwork fills the window, crisp beside the session panel and softly blurred behind the title. Title, how-to-play, what the camera must see, session options (opponent, keyboard Player 2, tennis style and level; for Sunset Strike the number of bowlers, mode, game length and first bowler), readiness and Play are on one screen. `[` / `]` switch game, `Ctrl+Enter` plays, F11 toggles full screen. The shelf accommodates more games.
- **Camera & motion** (`camera_setup_page.dart`). Choose a camera, check framing joint by joint (head, shoulders, elbows, hands; hips are not required for combat games), calibrate, then try each move with live counters (attack, shield, advance, retreat) and adjust sensitivity and movement style. The mirrored preview with skeleton is the live WebView.
- **Gameplay.** Full screen by default (or windowed). The camera picture-in-picture is optional. Esc opens a pause menu (resume, restart match, recalibrate, exit) operable by keyboard or mouse. Calibration countdown and "step back into view" banners do not block the game. Losing focus, minimising or sleep pauses the match.
- **TV / second display.** Settings › Display lists monitors with their own names (for example an HDMI TV) and plays full screen there, while the main window becomes a control panel (pause, recalibrate, restart, exit, tracking status). Alt+F4 on the TV returns the game to the main window. If the display is unplugged, the game returns too.
- **Google Cast (optional).** Off unless the player opts in under Settings › Display › Cast to a TV; until then nothing listens on the network and games play on this computer as above. *Find Cast devices* starts the shared `DisplayServer` (HTTP on port 8787; Windows asks once for private-network access) and the shared Dart Cast controller (`lib/cast/`, DashCast, as on Android, see `docs/CAST.md`). Devices are found by `windows/runner/cast_discovery.cpp` (Windows DNS-SD, `DnsServiceBrowse`/`DnsServiceResolve`), which reports the same device list as Android's `CastDiscovery.kt`. A TV's web browser opened at the shown address works too. While a TV is connected, Play loads the game on the TV; camera and recognition stay in this app, the host page sends its game packets to Flutter (`remote` mode) and `DisplayServer.relayMotion` forwards them. This window shows a live camera preview and the controls, and must stay open (a minimised window stops the camera page, so the match pauses). *Turn off TV connection* closes the server and returns to playing here. Verified end to end with Edge as the TV page on this machine: every attack recognised during fighting made the knight swing on the "TV", about 90 ms after recognition. **Not yet tried on a real Chromecast or Cast TV.**
- **Phone controllers (one QR per player).** Either player can use a phone as a controller: Player 1 instead of the webcam (*Player 1 controls › Phone*), Player 2 instead of the computer or keyboard (*Opponent › Phone*, Little Knights and Smash Tennis; Sunset Strike bowlers take turns, so it has no Player 2). The shared QR opens `http://PC:8787/pad?k=TOKEN&fp=PIN&sp=8788`; an ordinary browser uses it directly for touch input and ignores `fp`/`sp`, while the Companion app resolves the same path and token to HTTPS on port 8788, verifies the pinned host certificate, and negotiates native capabilities with the page. Windows may ask once for private-network access. No separate Companion code or session is created. Each player slot has its own random token, so a phone only controls the player whose code it scanned; reconnecting takes over that slot. The page (`assets/display/pad.html`) shows game controls to browsers and to Companion clients without motion support. A Companion client with a gyroscope can switch to experimental Bowling motion controls on the same page. `lib/pad_hub.dart` receives held movement and guard, taps, bowling aim and heartbeat messages (held inputs release after 1.5 seconds of silence; messages over 1 KB and more than 15 actions a second are dropped), and `DesktopController` forwards them through the existing `pad` messages to the game host. With Player 1 on a phone the webcam stays off. A tennis phone player hears how each swing was judged (GREAT, NICE, TOO EARLY, TOO LATE) on the phone, with a vibration.
- **Player 2's view on a TV (Smash Tennis).** With a phone Player 2 and a TV connected (Cast or a TV browser), the match runs here, from Player 1's end, and the TV shows the same match from Player 2's end. The game page posts a snapshot about 30 times a second (positions, animation clips and times, ball, score, messages, Player 2's ring and cue, sounds and impacts), the host page passes it to Flutter (`mirror`) and `DisplayServer.mirror` sends it to the TV, which loads the game with `view=p2`. That page runs no rules: it renders 60 ms behind the newest snapshot, interpolating between two (and never right up to the newest, so a slow frame here does not starve it). Player 2's tap carries that delay plus half the TV link's round trip (capped at 100 ms) as its swing age, and Family play's per-player lag learning absorbs the rest. Any phone's reported network delay is credited only up to 150 ms, and the game caps all network compensation at 250 ms, because RTT/2 is an estimate. Pausing here shows *Paused on the computer* on the TV.
  - **One audio renderer.** The TV page reports whether its audio is running. While it is, the TV plays the match's music and effects and this computer stays silent; while it is not (autoplay blocked until someone presses *Enable sound* on the TV, unsupported, or the TV is gone) this computer plays them. The handoff only switches which renderer is active, so player volume preferences are untouched.
  - **Losing the TV pauses the match.** If the TV showing Player 2's view disconnects (Cast or browser), the match pauses with a message: reconnect the TV and resume, or choose *Resume* without it to carry on with both players on this screen (Player 2's cue returns here and the TV is released). The match never continues with Player 2 unable to see the court. The other games keep the existing TV behaviour (the game runs on the TV and both players watch it). Without a TV both players share this screen, and Player 2's cue appears at the top. Measured in headless Chromium (`tools/tennis_versus_test.mjs`): the TV view trailed the match by about 70 ms of match time, with ball and players within 0.35 m and 0.2 m of the match at the TV's clock. Real phones, TVs and Wi-Fi have not been measured.
- **Scaling.** The shell is laid out on a 1280×720 canvas and scaled uniformly between 0.85× and 2×. A laptop at 150 %, a 1080p monitor and a 4K TV show the same composition at a comfortable size, without stretched cards or tiny text. The minimum window is 960×600.
- **Diagnostics** (Settings › Developer tools). Live preview, recognizer decisions (attack candidate state, wrist speed against threshold, shield decision, movement signal against thresholds), landmark confidence, gesture counts, an event log, pose/render performance charts and a copyable JSON report. The in-game HUD shows the same performance figures. `--perf-log=FILE` writes one JSON line per second for scripted runs.

### Recognition on a webcam

The webcam profile for Little Knights adopts the playground experiments (`MotionProfile.forGame(..., source: PoseSource.webcam)`):

| Playground result | Adopted | Notes |
|---|---|---|
| Upper-body swing tracking | yes | No hips needed; shoulder-width scale |
| Adaptive attack recovery | yes | Natural combos without duplicate attacks from follow-through |
| Upper-body shield | yes | |
| Shield blocks attacks | yes | A swing confirmed with the shield raised is dropped, not sent |
| Opponent-relative advance/retreat | yes (default), as step control | Ported to Dart (`lib/motion/relative_movement.dart`). Calibrates in the background so restless players can still attack and guard. On the webcam the neutral position follows the player (1.5 s time constant, log scale ratio, threshold 0.11): a step toward the camera advances, a step back retreats wherever the player stands, and standing still settles to a stop. Movement in progress is held through attacks and shields instead of stopping. Changed after playtesting showed players step back to retreat, which the fixed-position rule read as "stop" |
| Classic side-step position | selectable | Movement style › Classic |

Tennis keeps its validated phone configuration (Family: upper body, either arm). The phone profiles are unchanged, which a test asserts.

## Reliability

| Situation | Behaviour |
|---|---|
| No camera / camera removed | Clear message; resumes automatically when a camera reappears |
| Camera blocked (privacy settings) | Message pointing to Windows Settings › Privacy & security › Camera |
| Camera in use by another app | Message, then automatic retry |
| No camera frames for 450 ms | Motion stops, calibration kept; game shows "step back into view" |
| WebView2 Runtime missing | Explanation with a link to Microsoft's installer and Try again |
| GPU delegate fails | Falls back to the CPU delegate |
| WebView process crash | View recreated; the game session ends cleanly |
| Minimise, focus loss | Match pauses (focus-loss pause can be turned off) |
| Sleep / resume | Match pauses, camera released and reopened after resume |
| Gameplay display unplugged | Game returns to the main window |
| Window resize, DPI change | Native view tracks the window; the layout reflows or scales |
| Exit | Camera stopped when leaving a game or the setup screen; WebView and camera released with the process |

## Building and packaging

    flutter build windows --release
    powershell -ExecutionPolicy Bypass -File tools\windows\package_windows.ps1

**Hot reload does not update the game view.** The WebView loads the host page and games from the executable's `data/flutter_assets/assets/display` folder, which only a full build refreshes (the host page is staged there by CMake). Hot reload and hot restart in `flutter run` update the Dart side, including what the local server sends to phones and TVs, but not what the WebView on this computer runs. After changing anything under `assets/display` or `desktop_web`, stop the app and build or run it again; otherwise the two sides disagree (for example, a phone controller connects but the game still expects the webcam).

The CMake build downloads the pinned WebView2 SDK (SHA-256 checked) and runs `tools/build_desktop_web.dart`, which compiles `desktop_web/bridge/motion_bridge.dart` with `dart compile js` and stages the host. The release bundle includes the Flutter engine, the app-local MSVC runtime, the game assets, the pose model and the MediaPipe runtime. The packaging script makes a portable ZIP and, if Inno Setup 6 is installed, a per-user installer (`tools/windows/motion_games.iss`) that installs WebView2 when missing.

Developer launch options: `--section=camera|settings|diagnostics`, `--play=fight|tennis|bowling`, `--perf-log=FILE` (performance each second, every recognised event, and whether the game acted on each attack; the latter needs Developer tools on), `--practice` (Little Knights without damage, round clock or an active opponent), `--tv` (start the TV connection at launch; with `--play`, wait up to 30 s for a Cast TV or TV browser). The environment variable `MOTION_GAMES_BROWSER_ARGS` appends Chromium flags to WebView2 (for example a fake camera for automated tests).

## Testing

- `flutter test`: Android tests unchanged and passing; shared motion tests (`test/motion_shared_test.dart`); desktop UI tests at nine window/scaling combinations, plus play, exit, TV and error flows (`test/desktop_ui_test.dart`).
- `SCREENSHOTS=1 flutter test test/desktop_screenshots_test.dart` renders the shell with real fonts and artwork to `build/screenshots/`.
- `node --test tools/*.test.mjs tools/cast_receiver_test.mjs` and `python tools/browser_smoke.py` for the shared display shell and games.
- The webcam playground (`python tools/pose_playground.py`) remains the place to tune recognizers in isolation.

## Status and limitations

Validated **automatically** (tests, fake camera, scripted runs): the shell at 1280×720, 1366×768, 1920×1080 and 2560×1440 at 100–200 % scaling; play, pause, exit and error flows; the pose pipeline and game running together; recognition on recorded webcam landmarks; the release build.

Validated **with a physical webcam**: the recordings above, replayed through the recognizers. Live play with a webcam has not been measured systematically; the packaged release has not yet been installed on a clean machine.

Known limitations:

- **Phone controllers** are tested with simulated phones and a mocked socket (`tools/pad_test.mjs`, `test/desktop_phone_test.dart`), not on real phones over Wi-Fi. The page uses plain HTTP on the LAN with a per-slot token, as the TV display does; anyone on the network who sees the QR code or URL can take that player's slot. Phone screens are not kept awake (that needs a secure context), but tapping keeps them on.
- **Player 2's TV view** exists for Smash Tennis only. Little Knights is side-on and Sunset Strike is turn-based, so on a TV both players watch the TV as before.

- **Sustained performance** degraded over 10 minutes on battery (above); cause not yet established.
- **Google Cast from Windows**: tested only with a browser standing in for the TV on the same PC; discovery and DashCast against real Cast hardware are untested (the Android path's DashCast behaviour is also still unverified on hardware, see `docs/CAST.md`).
- **Second display / TV**: implemented (display list, game window, unplug handling) and covered by UI tests with a fake platform, but not tested on real hardware because only one monitor was available.
- **Retreat** (stepping away from the camera) is not in the recordings; it is covered only by synthetic tests.
- **Integrated GPUs** run the game at about 30 FPS while tracking at the camera's rate (see above). "Smoother graphics" trades tracking rate for frame rate.
- **WebView2 Runtime** is required. It is preinstalled on Windows 11 and most Windows 10 machines; the installer adds it when missing, the portable ZIP does not.
- **Unsigned build**: SmartScreen warns on first launch until the executable is code-signed.
- **Tennis** uses its phone recognition settings on the webcam; it has not been tuned on webcam recordings.
- **Sunset Strike** also uses its phone recognition settings on the webcam: side-step to line up, swing to bowl, and in Pro mode a swing also moves on to the next frame. Camera bowling is experimental and has not been tried on a real webcam; Player 1 can use a phone instead.
- The Android build is unchanged in behaviour (shared tests pass) but was not rebuilt on a device as part of this work.
