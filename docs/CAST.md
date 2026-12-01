# Cast to TV

Motion Games uses the same local device discovery and Cast v2 transport pattern as Game Night. It does not mirror the phone screen. A dedicated Google Cast Custom Web Receiver renders both games on the television; the phone sends control, game selection, options and restart messages and receives RTT and telemetry. Camera frames and raw landmarks stay on the phone.

## Configure Google Cast

1. Run `dart run tools/build_cast_receiver.dart` from the project root (use an empty output directory).
2. Host the generated site at the **root of a dedicated HTTPS origin** reachable by the Cast device. Confirm asset redistribution rights and restrict access as permitted by the Cast platform; do not publish unlicensed models. The build command does not deploy anything.
3. Register a **separate Custom Web Receiver** in the Google Cast SDK Developer Console. Use its HTTPS index URL. Do not reuse Game Night's receiver ID: it points to a different application.
4. Register your test Cast device and follow the console's test-device setup. Build with `flutter build apk --release --target-platform android-arm64 --dart-define=CAST_APP_ID=YOUR_ID`.
5. Open **Cast to TV** on the phone's home screen, choose a discovered video-capable Cast device, then choose a game and controls. Stop casting to return to the normal browser display.

Without CAST_APP_ID, the sheet explains that Cast is unconfigured and the local HTTP browser remains available. A Cast device must support Google Cast and WebGL for the games; generic Android TVs may not. The existing TV browser works offline and is the fallback. The Cast receiver needs access to its HTTPS host and the Cast SDK; offline startup is not promised.

## Behaviour and limitations

One active display transport at a time. On Cast connection, the local TV browser connection is released. Motion packets are sent immediately; the TV retains the same simulation and game logic as the browser path. Reconnection resends game/options and a paused state but never replays swings. A phone restart creates a new sequence space and starts a fresh match. The sender uses the existing Game Night TLS approach (accepts the Cast device certificate without device-auth verification): only use on a trusted private LAN. No confidential data should be transmitted.

Google Cast latency is not assumed to match the browser. Benchmark touch and camera input on each physical receiver, including frame rate, RTT, swing timing, game switching, disconnect/reconnect and stop casting. The native Wi-Fi browser is the baseline. The test receiver is not yet registered or hosted by this change. Do not merge or release until Flutter analysis/tests, receiver build and physical testing pass.

Source of reused Cast protocol/discovery code: k1muza/game-night, commit ee9e5a96bf5dfbf62ffef8eb7afbfbef0b8d1b94.

## Tests

Run `node --test tools/cast_receiver_test.mjs` for simulated Cast receiver lifecycle and sender isolation. Run `flutter test test/display_server_test.dart` for the shared transport contract, then `flutter analyze` and the full existing test suite. Simulations do not validate actual Cast SDK compatibility or on-device performance.

## Secure TV browser and screen wake lock

The ordinary browser display continues to work on HTTP port 8787. The Android phone also starts a local HTTPS/WSS listener on port 8788 when it has a private IPv4 address. The ports share the same assets, game state and single-display policy. No internet connection is needed.

1. On the phone open **Cast to TV → Secure TV · Keep screen awake**.
2. On the TV open the displayed HTTP setup address (`http://PHONE_IP:8787/setup`). Download the public `motion-games-ca.crt` certificate. If the TV cannot save it, transfer it with a USB drive or another method supported by the TV.
3. Verify the downloaded certificate's SHA-256 fingerprint against the value shown on the phone (for example, `openssl x509 -inform DER -in motion-games-ca.crt -noout -fingerprint -sha256` on a trusted computer). Install it as a **CA certificate** in the TV's security/credential settings. Do not trust an unknown certificate or ignore TLS warnings. Trusting a CA has security implications beyond this app; only install on your own trusted devices.
4. Close the old HTTP gameplay tab (only one display can control the live session), then open the displayed HTTPS address (`https://PHONE_IP:8788/`). A valid, trusted certificate is required.
5. Check **Screen wake lock active** on the TV waiting screen or phone connection sheet. The top-level display requests the lock while connected and visible, releases it on disconnect/visibility loss, and retries at five-second intervals or when returning to visibility.

The CA carries a critical Name Constraints extension whose only permitted DNS subtree is the reserved `.invalid` domain, so a TV that trusts it still rejects anything it signs for a real hostname. IP-address subtrees are not used because BoringSSL-based verifiers reject them outright; the CA could therefore still sign for a bare public IP address, which is why it should only be installed on your own devices. Builds before this change used an unconstrained `-v1` CA: the app deletes that key and certificate on first use, and a TV that installed it should have it removed from its trusted credentials before installing the new one. The CA key is generated in Android Keystore and is non-exportable. The public root certificate is persisted in the app's no-backup directory; leaf keys are generated in memory, include the private IPv4 SANs, and expire after at most 30 days. The leaf renews on app/server startup or address change detected on app resume; **Refresh secure address** allows manual renewal. The CA remains stable across leaf renewals. Reinstallation, clearing app data, key loss or CA expiry can require removing the old CA and installing a new one. Nothing secret is included in the repo or served by HTTP. This is a trusted-LAN setup, not internet-facing access control.

The browser's wake lock is independent of Google Cast's idle-timeout setting. Neither can override all TV firmware power-saving policies. Some Android TV browsers do not trust user-installed CAs or implement Screen Wake Lock; the sheet reports these limitations where detectable. Disable the TV's own sleep timer/idle standby if necessary. Remove the CA when retiring this phone or app.

### Validation

`node --test tools/wake_lock_test.mjs` exercises six simulated wake-lock scenarios. `flutter test test/secure_display_test.dart` uses OpenSSL-generated temporary test certificates to exercise HTTPS, certificate download, strict origin checking, WSS command delivery and single-display isolation. OpenSSL must be installed to run this integration test; it is not required at runtime on Android.

Before release, build and install the APK, verify the CA survives app restart, inspect its SANs and expiry, test wrong/untrusted certificates, install the CA on the actual Sinotec TV, verify wake lock status and observe the TV beyond its normal idle timeout. Native certificate generation and actual TV behavior remain to be tested on hardware.
