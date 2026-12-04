# Motion Games

An offline motion-gaming platform with Smash Tennis, Little Knights and Sunset Strike, from one Flutter codebase:

- **Android**: the phone is the camera and controller; games play on a TV browser display (native CameraX/MediaPipe pose tracking). The Companion controller is available directly from the home screen. Windows shows one `/pad` QR per player; it works in either a phone browser or Companion. Companion securely upgrades the shared pairing link and enables native motion controls in the existing page when supported. Bowling motion remains experimental and has not been validated on a physical phone.
- **Windows**: the computer's webcam is the controller and games play directly on the computer, in a window, full screen or on a TV connected over HDMI. See [Windows desktop](docs/WINDOWS-DESKTOP.md).

## Setup

Requirements: Flutter SDK (Dart 3.11.3 or compatible), Android SDK, JDK 17+ (JDK 21 used for development), Python 3 for optional asset verification and browser tests.

All runtime assets are included in the repository. From a fresh clone:
    flutter pub get
    flutter test
    flutter build apk --release --target-platform android-arm64

Optional integrity check: run python tools/restore_assets.py --check. No separate tennis or fight checkout is required. See [asset provenance](docs/ASSETS.md). Keep access restricted pending verification of third-party redistribution rights; private hosting does not itself establish a licence.

## Windows

Requirements: Flutter SDK with Windows desktop support (Visual Studio 2022 Build Tools, "Desktop development with C++"). The first build downloads the pinned WebView2 SDK from NuGet.

    flutter build windows --release        # build\windows\x64\runner\Release\motion_games.exe
    powershell -ExecutionPolicy Bypass -File tools\windows\package_windows.ps1   # portable ZIP (+ installer with Inno Setup 6)

Players need Windows 10/11 x64, a webcam and the Microsoft Edge WebView2 Runtime (built into Windows 11). Details, measurements and limitations: [docs/WINDOWS-DESKTOP.md](docs/WINDOWS-DESKTOP.md).

## Play (Android + TV)

Install the locally signed APK, start the display server, open its local address on the TV/computer on the same private, trusted Wi-Fi network; it connects automatically, with no pairing code, and shows a waiting screen until you pick a game on the phone. Enable the camera, place the phone on a stand and step back. Smash Tennis defaults to Family play: your player runs to the ball and you swing when the ring closes on it; switch to Advanced on the motion page for manual movement ([details](docs/FAMILY-TENNIS.md)). Tennis and Little Knights support solo against CPU. Little Knights also supports a same-camera duel: turn on **Two players** on the motion page and both people play in front of the one phone camera (left person = player 1, right person = player 2). Little Knights also supports a second keyboard-controlled opponent. Sunset Strike supports 1–4 local turn-taking bowlers, selectable Muku/Jemima, assisted and Pro modes, touch aiming and an experimental Companion motion play-test with direct position/aim, Tap to ready, and phone-swing bowling. Motion play remains unvalidated on a physical phone; see [motion engineering](docs/SUNSET-STRIKE-MOTION-ENGINEERING.md).

## Development

    flutter analyze
    flutter test
    pip install -r tools/requirements.txt
    python -m playwright install chromium
    python tools/browser_smoke.py
    node --test tools/tennis_assist.test.mjs
    node --test tools/controller_sdk.test.mjs
    node --test tools/bowling_motion.test.mjs
    node tools/tennis_playtest.mjs     # needs: npm i --no-save playwright-core
    node tools/duel_test.mjs           # same dependency; two-player duel in Little Knights and Brawl
    node tools/tennis_versus_test.mjs  # same dependency; phone Player 2 in Smash Tennis and the TV's Player 2 view
    node tools/pad_test.mjs            # same dependency; the browser phone controller page
    node --test tools/game_audio_test.mjs
    node tools/tennis_audio_check.mjs  # same dependency; tennis audio decoding, timing and frame pacing
    node tools/bowling_audio_check.mjs # same dependency; bowling audio decoding and real throws

Browser tests use simulated pose messages. Actual phone latency and TV compatibility need hardware testing. The current LAN connection uses HTTP, and TV wake lock remains unresolved. Release builds use a development signing key until production signing is configured.

[Architecture](docs/ARCHITECTURE.md) · [Assets and licences](docs/ASSETS.md)

## Cast to TV

Use Cast to TV to discover a compatible receiver and launch DashCast, which opens the locally hosted game page. Ordinary builds need no CAST_APP_ID or custom receiver hosting. Direct HTTP/HTTPS browser play remains available. An explicit CAST_APP_ID selects an optional registered Custom Web Receiver. See [Cast setup](docs/CAST.md).

## Game audio

All games and the TV home screen have offline background music and event-driven sound effects; Sunset Strike has its own adaptive score and recorded lane, pin and crowd sounds. Use Enable sound on the TV if autoplay is blocked. Music and effects can be adjusted independently. See [audio design](docs/AUDIO.md).

Smash Tennis has an original adaptive score in two directions, with human crowd reactions and a sparse host. Nobody has listened to it yet. Compare the directions in the [Tennis Audio Lab](tools/audio_lab/README.md), then follow the playtest steps in [the direction document](docs/audio/RESEARCH_AND_DIRECTION.md) before choosing one. Nobody has listened to Sunset Strike's lounge score, recorded lane and pins, friends-and-family crowd or host yet either; see [bowling audio](docs/audio/BOWLING.md).
