# Motion Games

An offline Android motion-gaming platform with Smash Tennis and Little Knights. One Flutter controller, native CameraX/MediaPipe pose tracking, and a shared TV browser display.

## Setup

Requirements: Flutter SDK (Dart 3.11.3 or compatible), Android SDK, JDK 17+ (JDK 21 used for development), Python 3 for asset setup and optional browser tests.

Restore the local runtime assets from the previous project folder:

    python tools/restore_assets.py --legacy-root ../tennis/native
    python tools/restore_assets.py --check
    flutter pub get
    flutter test
    flutter build apk --release --target-platform android-arm64

The pose model may also be downloaded with --download-model. The game GLBs must come from a legitimately obtained local copy. See [asset provenance](docs/ASSETS.md). This source repository intentionally does not contain third-party models whose redistribution rights are unverified.

## Play

Install the locally signed APK, start the display server, open its local address on the TV/computer on the same trusted Wi-Fi network, and enter the eight-digit pairing code. Enable the camera, place the phone on a stand and calibrate. Select the game on the phone. Both games support solo against CPU; Little Knights also supports a second keyboard-controlled opponent.

## Development

    flutter analyze
    flutter test
    pip install -r tools/requirements.txt
    python -m playwright install chromium
    python tools/browser_smoke.py

Browser tests use simulated pose messages. Actual phone latency and TV compatibility need hardware testing. The current LAN connection uses HTTP, and TV wake lock remains unresolved. Release builds use a development signing key until production signing is configured.

[Architecture](docs/ARCHITECTURE.md) · [Assets and licences](docs/ASSETS.md)
