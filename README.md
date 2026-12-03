# Motion Games

An offline Android motion-gaming platform with Smash Tennis, Little Knights and Sunset Strike. One Flutter controller, native CameraX/MediaPipe pose tracking, and a shared TV browser display.

## Setup

Requirements: Flutter SDK (Dart 3.11.3 or compatible), Android SDK, JDK 17+ (JDK 21 used for development), Python 3 for optional asset verification and browser tests.

All runtime assets are included in the repository. From a fresh clone:
    flutter pub get
    flutter test
    flutter build apk --release --target-platform android-arm64

Optional integrity check: run python tools/restore_assets.py --check. No separate tennis or fight checkout is required. See [asset provenance](docs/ASSETS.md). Keep access restricted pending verification of third-party redistribution rights; private hosting does not itself establish a licence.

## Play

Install the locally signed APK, start the display server, open its local address on the TV/computer on the same private, trusted Wi-Fi network; it connects automatically, with no pairing code, and shows a waiting screen until you pick a game on the phone. Enable the camera, place the phone on a stand and step back. Smash Tennis defaults to Family play: your player runs to the ball and you swing when the ring closes on it; switch to Advanced on the motion page for manual movement ([details](docs/FAMILY-TENNIS.md)). Tennis and Little Knights support solo against CPU. Sunset Strike supports 1–4 local turn-taking bowlers, selectable Muku/Jemima, assisted and Pro modes, touch aiming and experimental camera swing control. Little Knights supports a second keyboard-controlled opponent.

## Development

    flutter analyze
    flutter test
    pip install -r tools/requirements.txt
    python -m playwright install chromium
    python tools/browser_smoke.py
    node --test tools/tennis_assist.test.mjs
    node tools/tennis_playtest.mjs     # needs: npm i --no-save playwright-core

Browser tests use simulated pose messages. Actual phone latency and TV compatibility need hardware testing. The current LAN connection uses HTTP, and TV wake lock remains unresolved. Release builds use a development signing key until production signing is configured.

[Architecture](docs/ARCHITECTURE.md) · [Assets and licences](docs/ASSETS.md)

## Cast to TV

Use Cast to TV to discover a compatible receiver and launch DashCast, which opens the locally hosted game page. Ordinary builds need no CAST_APP_ID or custom receiver hosting. Direct HTTP/HTTPS browser play remains available. An explicit CAST_APP_ID selects an optional registered Custom Web Receiver. See [Cast setup](docs/CAST.md).

## Game audio

All games and the TV home screen have offline background music and event-driven sound effects; Sunset Strike uses the shared display soundtrack and bowling effects. Use Enable sound on the TV if autoplay is blocked. Music and effects can be adjusted independently. See [audio design](docs/AUDIO.md).
