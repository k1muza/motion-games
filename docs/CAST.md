# Cast to TV

## Default: DashCast

Open Cast to TV and select a compatible Google Cast receiver on the same private Wi-Fi. The app launches DashCast (app ID `84912283`, namespace `urn:x-cast:com.madmod.dashcast`) and sends the phone's local HTTP display URL. Automatic page reload is disabled. The URL is based on the phone's local address used to reach the selected TV and has a fresh session token. No external game asset hosting, Cast developer registration, or compile-time app ID is required.

DashCast loads the existing TV home screen, both 3D games and their assets from the Android phone. Game selection, motion, touch, restart and telemetry use the existing browser WebSocket. The phone shows "Opening TV display…" until the page connects. An ordinary browser cannot compete for the session while casting; Stop casting releases the display. After an app restart select the TV again to create a fresh URL.

With `force=true` DashCast navigates the TV to the game page, which replaces DashCast's own receiver code. The Cast control link may then close, or the TV may stop listing DashCast's namespace. Once the URL has been sent, the page's WebSocket is the source of truth: losing the control link never ends a connected match. Casting ends if the page stays disconnected for 25 seconds (the page retries on its own after brief Wi-Fi drops), or when you press Stop casting, which opens a new control link to stop DashCast on the TV.

DashCast is a third-party receiver, not a native Motion Games receiver. The DashCast receiver page receives the local URL and its session token. It may need internet access to launch. Compatibility with a particular TV, HTTP navigation, WebGL and idle behavior must be tested on real hardware. The HTTP DashCast page does not provide a secure-context wake lock. Use the direct secure browser below for that feature; DashCast may not accept a locally trusted CA. The TV's firmware sleep settings still apply. No private key or camera frame is transmitted. This is a trusted-LAN system; the URL token is transmitted over HTTP and is not a substitute for TLS or device authentication.

Protocol reference: https://github.com/home-assistant-libs/pychromecast/blob/master/pychromecast/controllers/dashcast.py (URL, force=true, reload=false, reload_time=0).

## Optional custom receiver

To use a registered Motion Games Custom Web Receiver instead, run `dart run tools/build_cast_receiver.dart`, host its output on an authorized HTTPS origin, register that receiver in the Google Cast SDK Developer Console, then build with `--dart-define=CAST_APP_ID=YOUR_ID`. The existing custom Cast message transport, tests and browser fallback are preserved. Do not publish assets without checking distribution rights. The sender accepts Cast device TLS certificates without device-auth verification; only use on a trusted LAN.

Source of reused Cast protocol/discovery code: k1muza/game-night, commit ee9e5a96bf5dfbf62ffef8eb7afbfbef0b8d1b94.

## Tests

Run `flutter test test/display_server_test.dart test/cast_recovery_test.dart test/dashcast_test.dart`, `flutter analyze`, the full Flutter test suite, and the existing Node receiver and wake-lock tests. Check actual DashCast startup, 3D rendering, motion latency, reconnection and stop casting on the Sinotec TV, including backgrounding the phone mid-match and pressing Stop casting after the control link has dropped. The test fixtures are not a substitute for real-device testing. Because ordinary builds depend on a third-party receiver by default, do not merge or release until Flutter analysis, the tests above and this physical testing pass.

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
