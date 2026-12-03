# Universal controller companion

The Android companion shell is an additive mode in the existing Flutter app. It scans a QR URL or accepts a secure URL, shows the controller in a restricted WebView, and exposes versioned native capabilities through `assets/display/controller-sdk.js`. Touch-only browser pages do not need the app or any native permission.

## Current implementation boundary

- The Windows host serves ordinary browser controllers on HTTP port 8787 and companion sessions on HTTPS port 8788. Each Windows process creates a short-lived self-signed certificate; the Companion QR includes its SHA-256 leaf fingerprint and the existing per-player `k` token.
- Android proceeds through a WebView TLS error only when the request is the exact paired URL, its DER leaf certificate matches the QR fingerprint, the certificate is within its validity period, and it permits server authentication. Every other TLS error is cancelled. The certificate is never installed as a root, and application-wide certificate checks remain enabled. The fingerprint is the out-of-band server identity carried by the QR; it is not a general trust exception.
- The desktop join card keeps the original no-install browser QR and offers a separate Companion QR per player. Links without a certificate fingerprint can load normally trusted HTTPS content, but native capabilities stay disabled. The debug-only `http://localhost` URL remains available for local development.
- The Companion QR opens the selected page: Bowling uses `/controller/bowling-motion`; other games retain the touch page at `/pad`. This is game-specific routing, not a browsable controller catalogue. Do not enable application-wide cleartext traffic or add a general certificate-error bypass.
- Android native motion access is implemented for accelerometer, gyroscope, linear acceleration when present, and a device-relative orientation quaternion when present. Other platforms report the native motion service as unavailable until their native adapter is implemented.
- The sensor service requests a rate from 15 to 200 Hz and batches samples to Flutter every 20 ms. It keeps at most 64 samples in the native pending queue, counts overwritten samples, and includes each Android `SensorEvent.timestamp` in nanoseconds. The UI computes delivered rate from those timestamps. The requested rate is not evidence of the delivered rate.
- No raw sample is persisted or uploaded. Backgrounding stops the native subscription. A page must request a fresh subscription after it resumes.
- Haptics and screen wake are request-based bridge capabilities. The app clears the screen wake request when a page navigates, backgrounds, or closes.

The player `k` token continues to select the existing PadHub player slot. The Bowling motion page is a game-specific prototype: it calibrates gyro bias/noise, uses relative orientation for aim when available, and recognizes one short gyroscope swing after the player arms it. Its position, angle, spin, and power are bounded gameplay estimates; the app does not estimate absolute hand position, and the Windows game remains authoritative for scoring and ball simulation. Other Companion pages currently use touch controls. There is no general controller catalogue, camera/pose access, native sensor fusion, or iOS sensor access. Windows certificate material rotates when the host process restarts, so an old Companion QR must be scanned again. Gesture quality and cadence have not been validated on physical hardware.

## JavaScript API v1

Controller pages load the SDK before their own code:

```html
<script src="/controller-sdk.js"></script>
```

The SDK uses `ControllerNative` only inside the companion WebView. In a normal browser, `Controller.getCapabilities()` reports `native: false`; motion, haptic, and wake requests reject with `NATIVE_BRIDGE_UNAVAILABLE`. Browser touch UI remains usable.

```javascript
const caps = await Controller.getCapabilities();

if (caps.native && caps.sensors.gyroscope) {
  const removeListener = Controller.motion.onSample((sample) => {
    if (sample.sensor === 'gyroscope') {
      // x/y/z are radians per second; timestampNs uses Android's monotonic sensor clock.
    }
  });

  await Controller.motion.start({
    accelerometer: true,
    gyroscope: true,
    orientation: true,
    sampleRate: 100,
  });

  // On page switch or when motion input is no longer needed:
  await Controller.motion.stop();
  removeListener();
}
```

`Controller.motion.onBatch(callback)` receives a bounded batch containing `requestedSampleRateHz`, `droppedSamples`, and `samples`. `onSample` expands the same batches into individual records. Sample units are:

| Sensor | Fields | Units and reference |
| --- | --- | --- |
| `accelerometer` | `x`, `y`, `z` | m/s², includes gravity |
| `linearAcceleration` | `x`, `y`, `z` | m/s², platform gravity-compensated sensor when present |
| `gyroscope` | `x`, `y`, `z` | rad/s |
| `orientation` | `x`, `y`, `z`, `w` | Device-relative quaternion; absolute heading is not guaranteed |

Every sample includes `timestampNs` and `queueAgeUs`. The timestamp is the native sensor timestamp; queue age is measured against Android's monotonic `elapsedRealtimeNanos` clock before delivery to Flutter. Do not integrate acceleration twice to estimate absolute position. Gyroscope integration drifts and acceleration includes device-specific bias/noise.

Axes currently use Android's device sensor coordinate frame and are not rotated to match the screen orientation. Game pages must account for device orientation and handedness when mapping these values to game actions.

Other calls:

```javascript
await Controller.haptics.trigger('success'); // light, medium, heavy, success, warning
await Controller.screen.setKeepAwake(true);
await Controller.screen.setKeepAwake(false);
```

The app rate-limits requests, bounds message size, validates method arguments, and returns errors with `code` and `message`. Key error codes include `SECURE_SESSION_REQUIRED`, `UNSUPPORTED_VERSION`, `INVALID_ARGUMENT`, `SENSOR_UNAVAILABLE`, `INVALID_SAMPLE_RATE`, `RATE_LIMITED`, `REQUEST_TIMEOUT`, and `METHOD_NOT_SUPPORTED`.

## Navigation and session lifecycle

The companion keeps the WebView on the exact paired origin, path, and query. It blocks top-level redirects, page changes, and frame navigations. The local host adds a restrictive content policy to `/pad` and `/controller/*` documents: same-origin assets, no frames, no objects, and the page's same-origin WebSocket. A page switch returns to Flutter, which stops sensor acquisition and clears wake state before a new page is paired.

Native capability access is enabled in production only after the Android WebView reports a TLS certificate error and the exact certificate pin in the Companion QR verifies. A normally trusted HTTPS page without that callback stays touch-only. The player token binds the existing PadHub slot; the visible QR is the user-verified trust handoff for the Windows host certificate. The current controller page is served by the same local process over TLS. This is a prototype pairing design; it does not yet add a controller catalogue, long-lived device credentials, or a separate session revocation UI.

## Diagnostics and physical validation

The companion diagnostics panel shows hardware availability, live three-axis accelerometer traces, sample counts, delivered cadence derived from native timestamps, P95 sample intervals, native queue age, and queue drops. This is instrumentation only. The repository has not yet validated cadence, bridge throughput, or gesture quality on a physical Android phone. In particular, no Pixel 7 Pro acceptance run has been completed as part of this change.

For local app testing, run the Windows console, select Companion above a player's QR, and scan it from the Android app. For Bowling, hold the phone securely, start motion, hold still for calibration, then tap Arm next throw before each delivery. The page never asks the player to release or throw the phone. The QR pin is generated with the host process; a restart changes it. Do not install a root certificate to use this flow. The development loopback exception is limited to `localhost`, `127.0.0.1`, and `::1` in debug builds. iOS pin handling and native sensor access are not implemented yet.

## Adding a controller page

1. Serve a game-owned HTML page and include `/controller-sdk.js` before game scripts.
2. Call `Controller.getCapabilities()` and request only the sensors that page needs.
3. Subscribe when the selected page is ready; stop on page teardown, pause, or loss of input ownership.
4. Process gestures in the game page and send compact game actions through the authenticated host session. Keep rules and simulation authority on Windows.
5. Keep touch controls available as appropriate and ensure a valid secure phone grip. Never instruct players to release or throw the phone.

The minimal browser example is [motion_controller_example.html](examples/motion_controller_example.html).
