# Sunset Strike motion engineering

Updated 2026-12-03. This is the working record for the bowling motion controller and the next engineer who continues it.

## Scope and current status

The production path is the Companion WebView at `/pad` → Android `MotionSensorBridge` → Flutter `MotionCapabilityService` and `ControllerBridgeDispatcher` → controller JavaScript → `PadHub` → desktop or TV display → bowling game. Touch controls and the local pairing QR remain available.

The controller uses `BowlingMotionRecognizer` for swing, power, and hook recognition in play and the Motion Lab. For the physical play-test build, motion-mode Position and Aim are explicit touch controls; a **Tap to ready** action records intent and locks them before the phone swing. No game mode auto-arms a throw. The recognizer still combines a short gyro/orientation arc with gravity-compensated linear acceleration and a bounded velocity estimate. One accepted swing spends the current turn epoch; the next shot requires a new ready tap.

Progress telemetry reaches the game before a throw is committed. During the candidate, the character eases into the delivery pose; the accepted motion starts the remaining animation from that pose. Normal touch throws keep the existing animation timing and physics.

**Physical-device validation is still outstanding.** The current tunings and tests are engineering starting points. They are not evidence that a Pixel 7 Pro or a child will meet the targets in the request.

## PR #1 review remediation (2026-12-03)

This section supersedes the first-iteration status and replay notes below. The earlier synthetic traces describe the initial overhaul, not the current recognition rules.

### Direction and lifecycle

The recognizer now uses signed forward travel in the phone's hold frame (toward the pins is `-z` when the screen faces the player). It tracks forward and backward velocity, distance, active time, lateral travel, and their order alongside the orientation arc. A meaningful translated backswing may be followed by forward delivery; Little Bowlers also accepts a gentle forward-only swing. A reversed swing, lateral movement, wrist flick, grip movement, and backswing without forward delivery have separate rejection coverage. These traces are synthetic and do not establish physical-device accuracy.

Repeated identical readiness, profile, and epoch messages are no-ops. A new match has its own timestamp-based match epoch, while each shot opportunity has a separate turn epoch. A successful shot spends that turn epoch and only a tap on the next ready turn can arm another throw. Pro advances from the result phase with an explicit `Continue turn` action, so that control cannot be confused with a delivery gesture.

### Positioning and swing separation

The reported physical failure was that the phone visualization followed yaw while the bowler barely moved. Rather than make lane position depend on an integrated yaw rate, the play-test build uses a direct Position slider, matching the explicit lane-position control in the touch game. Aim is a direct slider as well. This follows the Wii Bowling lesson: choose lane position and direction first, then signal intent to bowl.

Automatic recognition is not the turn-start signal in any mode. Before **Tap to ready**, phone yaw, grip adjustment, and lateral acceleration cannot start a delivery candidate. The tap locks the direct Position/Aim values; the player can then swing naturally without holding a screen control. The existing swing recognizer still rejects incomplete, reversed, and rotation-only movements, estimates power from translated effort and arc, and derives hook from release-window wrist rotation. These estimates remain unvalidated on a physical phone. The old tilt-to-move yaw mapping remains in the recognizer for Motion Lab comparison only; its dead zones/rates are not gameplay controls in this build.

Hold-to-bowl was considered but is not the first play-test choice: keeping a finger on the screen while safely holding and swinging a phone adds a grip task, while the tap explicitly prevents re-grips and positioning from starting a delivery. Full automatic recognition is simpler only when the recognizer can reliably infer intention; the physical traces show that it cannot yet do that. The selected flow keeps automatic swing/release recognition after a deliberate tap and requires no timing-sensitive button release.

### Sensor integrity and aim recovery

Calibration requires fresh gyroscope, orientation, and acceleration streams with minimum counts and duration. Gyroscope bias, orientation spread, linear-acceleration bias/noise, and raw-acceleration gravity stability are checked before readiness. The phone reports a specific retry message when a required sensor is missing or the hold is not still. During play, queue, native batch, and bridge ages are summed; samples over 150 ms are rejected, and per-sensor gaps or missing orientation/acceleration interrupt the active candidate. An interruption discards the partial swing and preserves the player's ready position/aim so they can retry without re-aiming.

Controller assignment, sensor session, calibration, active-player authorization, and gesture readiness are separate states. An assigned inactive phone keeps its sensor session and calibration while its gameplay controls remain gated. Only an actual sensor interruption/stop or a meaningful calibration failure requires recalibration. Calibration is not cleared by ordinary turn changes.

### Authority, replay, and latency

The action protocol carries match epoch, originating match player, turn epoch, controller slot, and unique delivery ID from gesture recognition through Companion, desktop, TV relay, and game. The action's `id` and `deliveryId` must match. Desktop and the display host validate the original context against the active match state and assigned phone; they do not stamp stale commands with a newer turn. The bowling game checks the identity again and deduplicates delivery and Pro-advance IDs. A Pro result advance is a separately validated action and retains its delivery identity.

The Motion Lab uses a separate recognizer instance. While the lab is open, samples go to lab recording/replay and bowling aim, readiness, and delivery telemetry are suppressed. Closing the lab saves any recording in progress before gameplay resumes. Lab experimentation must not alter the live recognizer or game state.

New Motion Lab clips are version 2 event streams. They retain calibration, the recognizer seed, ordered samples, context changes, manual arm/disarm, dropped batches, and interruptions. Replay uses the same recognizer, compares its result to the live outcome, and requires the exact expected delivery count. Version 1 clips remain importable as legacy recordings but cannot prove equivalence because they did not save the event sequence. Normal gameplay skips lab snapshots and sorting while the lab is closed; open diagnostics render at most every 80 ms.

The recognizer's quiet-window wait is reported separately from full interaction timing. A phone action estimates release at peak signed forward velocity and carries the elapsed sensor age plus the measured phone RTT estimate. The game adds the time from receiving the action to virtual ball release and reports an estimated release-to-ball latency. This is a software estimate, not a physical release measurement; there is no calibrated phone-to-Windows clock offset, TV transport/render delay, or Pixel 7 Pro capture in this validation.

### Physical play-test checklist

1. Install `build/app/outputs/flutter-apk/app-debug.apk`, open the display on the TV/computer, choose Sunset Strike, and assign the Companion phone to the bowler.
2. Select **Motion**, start controls, and calibrate while holding the phone still in the grip you intend to use.
3. Move Position and Aim with the sliders. Check that the bowler visibly moves to the selected lane before tapping **Tap to ready**.
4. After Ready, try gentle, normal, and strong comfortable underarm swings; separately try a meaningful backswing, interrupted motion, grip adjustment, stationary holding, and positioning with lateral acceleration. Confirm only a deliberate swing bowls and that each ready tap yields at most one ball.
5. Compare left/right hand and comfortable phone orientations. Check release feel, throw latency, power separation, and hook direction. Record representative clips in Motion Lab for deterministic replay.

Do not infer child usability, Pixel 7 Pro accuracy, natural hook, or release timing from synthetic traces or the debug build. Record physical results before changing gesture thresholds.

## Baseline investigation

The local baseline was `main` at `2aaab19` (`Merge desktop bowling and Companion TLS fixes`), with a clean worktree.

- `pad.html` already requested accelerometer, gyroscope, and orientation data. The preliminary note that acceleration was not requested was stale. The recognizer itself ignored accelerometer readings and only made delivery decisions from gyroscope magnitude and its integrated rotation.
- Position and angle were direct offsets from relative yaw and pitch. The controller locked them only after the player tapped **Lock aim**. A preparation movement could therefore change aim unless the player had already tapped the lock control.
- Delivery required about 50° of net gyro arc, a fixed angular-speed threshold, and a long quiet interval. The action arrived only after the phone settled. Power was mainly derived from peak angular velocity.
- Tests covered quaternions, bias, drift, lock behavior, and synthetic gyro traces. They had no accelerometer samples or timestamped physical captures.
- Android sampled at a requested 100 Hz, queued sensor events, and flushed about every 20 ms. Flutter coalesced batches when WebView JavaScript was busy and reported the dropped count, but the page did not act on it. The native `queueAgeUs` excluded time waiting for the native flush and Flutter/WebView bridge.
- Bowler animation began when the completed action reached the display; the ball was released 750 ms into the animation. No progression telemetry connected the physical preparation to the animated delivery.
- The game rejected a shot outside its `aim` phase, but the phone did not know that phase. Pro Bowling also used a later incoming shot as a way to advance the result, so automatic re-arming needed an explicit turn-cycle signal.

## Research and alternatives

Android distinguishes raw accelerometer data, which includes gravity, from `TYPE_LINEAR_ACCELERATION`, which removes gravity and is intended for gesture detection. The Android game rotation vector already fuses accelerometer and gyroscope data into an orientation estimate without using the magnetometer; its heading can drift. The implementation therefore uses the platform quaternion for relative orientation and the linear-acceleration sensor where available. If that virtual sensor is absent, it uses a slow high-pass estimate from raw acceleration and exposes the fallback in the lab. It does not integrate acceleration into persistent absolute position. [Android motion sensors](https://developer.android.com/develop/sensors-and-location/sensors/sensors_motion), [AOSP sensor types](https://source.android.com/docs/core/interaction/sensors/sensor-types)

The baseline and implementation were compared against these options:

| Approach | Benefits | Limits for Sunset Strike | Decision |
|---|---|---|---|
| Gyro-only magnitude thresholds | Small, fast, low CPU | Wrist rotation and arm movement look alike; peak rate is a poor proxy for travel or effort | Replace as sole evidence |
| Short temporal rules over fused orientation, gyro, and linear acceleration | Low latency, explainable rejection reasons, no player training | Requires real device captures to tune; an IMU cannot infer arm anatomy | Use as the production baseline |
| Quaternion Kalman/Madgwick/VQF filter implemented in the page | Can improve raw IMU orientation in a controlled pipeline | Android already supplies a fused rotation quaternion; a second filter adds tuning, latency, and device-specific risk without improving hand position observability | Keep OS fusion; revisit only if lab traces show it is a problem |
| DTW templates, HMM, or learned classifier | Can model complete movement sequences and variation | Need representative labeled data across hands, grips, children, and devices; less transparent and may add model maintenance | Evaluate after collecting physical recordings; do not train on synthetic traces |
| Tilt-to-move positioning | Returning to center stops; small tremor inside the dead zone cannot accumulate | Physical play showed the character could lag behind yaw; positioning movements could resemble swing intent | Keep yaw mapping in the Lab, not the current game control path |
| Direct Position/Aim controls then tap-to-ready | Exact visible lane/aim choices; player intent is explicit before the phone moves | Requires a short setup tap and thumb use before gripping for the swing | Use for the first physical play-test build |
| Hold-to-bowl | Screen release could explicitly commit the throw | Requires holding a touch target while securely gripping and swinging the phone | Do not use in the first child play-test |
| Discrete position zones | Stable and easy to explain | Coarse control and visible jumps; no physical evidence yet | Compare three, five, and seven zones with the current slider later |

Madgwick's report describes a low-cost quaternion filter for raw IMU data; VQF is a more recent evaluated quaternion filter with bias and disturbance handling. Neither solves the core ambiguity between wrist and arm trajectories when the sensors sit in the same phone. DTW and HMM are well-established time-series recognizers, while studies of inertial gesture segmentation show that a single acceleration threshold can split noise into false gestures. Those methods become useful when the lab has a labeled physical dataset, not before. [Madgwick report](https://x-io.co.uk/downloads/madgwick_internal_report.pdf), [VQF paper](https://arxiv.org/abs/2203.17024), [uWave / DTW](https://doi.org/10.1016/j.pmcj.2009.07.007), [segmentation study](https://pmc.ncbi.nlm.nih.gov/articles/PMC4507623/)

Nintendo's public material confirms that Wii Remote motion play combined accelerometer data with the MotionPlus gyroscope and treated bowling as a held-controller movement. Public descriptions do not expose Wii Sports' exact recognition algorithm, so its feel is used as a product benchmark rather than copied as an undocumented implementation. [Nintendo Wii MotionPlus interview](https://iwataasks.nintendo.com/interviews/wii/wiimotionplus/0/0/), [Joy-Con motion sensor overview](https://www.nintendo.com/en-gb/games/oms/Nintendo-Switch-Digital-Brochure/23/)

## Architecture decisions

1. **Recognize a short physical trajectory, not a peak.** Candidate movement is segmented from angular motion or acceleration. The decision checks angular excursion, duration, linear acceleration activity, short-window velocity, travel, and path consistency. A single spike cannot satisfy the duration and travel checks.
2. **Bound every estimate.** Linear acceleration is integrated only into a leaky short-window velocity during active motion, capped and cleared at rest, interruption, or gesture rejection. Bowler position is bounded to the existing lane limits.
3. **Keep controls separate from delivery.** The physical play-test uses direct Position and Aim sliders, followed by a Ready tap. The recognizer's yaw positioning remains available in the Lab for comparison, not as the live game path.
4. **Use explicit game readiness and player intent.** The bowling game announces its phase, mode, and a monotonically increasing aim epoch. The host relays these to the paired phone, including when the game is on the TV. A Ready tap arms at most one delivery in an epoch. A new aim epoch follows the next valid shot/reset, but still needs another tap. Sensor gaps clear the candidate; stale samples never complete a gesture.
5. **Keep release direction stable.** The shot uses the Position/Aim values captured by the Ready tap. Spin is profile-limited and sums wrist rotation only in the final 240 ms of active motion, reducing the effect of preparation; physical traces must validate whether this window matches release timing for each grip. The physics and existing Little/Family shot assistance remain in place.
6. **Ease the animated bowler into the delivery.** Motion progress starts a visual preparation while the game is still aiming; the accepted gesture continues from the preview pose. A candidate rejection eases back to idle.
7. **Keep profile differences broad.** Little Bowlers uses lower motion minima, a higher power floor, and no hook. Family is balanced with bounded hook. Pro uses higher recognition minima and a stronger hook range. Every profile uses the same explicit Ready interaction.
8. **Do not train a classifier yet.** Threshold rules expose evidence and failure reasons. A future DTW or compact classifier should be tested against the exported phone recordings and held-out players, with no synthetic physical-data claims.

## Bowling Motion Lab

Open the controller's **Motion** page, then **Motion lab**. It runs in the existing paired page, so native motion permissions and the secure controller bridge remain intact. It displays sensor samples, rates, age estimates, drops, calibration noise, filtered acceleration, bounded velocity, gesture phase/progress, position/aim, estimated power/hook, and recognition/rejection details. The chart shows recent gyro, acceleration, and velocity magnitudes.

Record a labeled clip, stop it, replay it using Little Bowlers, Family Arcade, and Pro Bowling profiles, and export either the clip or local dataset as JSON. In the Android Companion WebView, export opens the native share chooser with a JSON file attachment; in a regular browser it downloads the JSON file. Recordings stay in local storage until exported; they are not uploaded. Imported clips replay through a fresh instance of the production recognizer. Labels for positive bowling movements are expected to accept; the other supplied labels are expected to reject. The clip stores its calibration samples and per-sample game readiness/epoch so turn gating can be replayed.

### Physical-phone capture workflow

For a practical Pixel 7 Pro session, keep the phone paired and the sensors running while collecting a batch. Calibrate once in the first comfortable holding posture; do not recalibrate between clips unless the sensor session is interrupted or the grip changes enough to fail the stillness checks. For each clip, choose the label, perform one movement, stop/save it, then immediately choose the next label. Export the local dataset once at the end of a batch instead of sharing every clip separately. The ordered clip labels and event streams remain separate in that dataset for deterministic replay.

Record a short batch for each combination of hand and comfortable orientation (at least portrait and landscape), using the person's natural bowling grip. Include left-handed and right-handed movements. Keep clip notes to device/build, Android version, handedness, orientation, grip/hold description, label, and expected accept/reject; use adult/child group only, with no names or identifying details. Make a note when the holding frame starts to drift or the phone rotates in the grip.

Capture these labels in separate clips: gentle underarm swings, normal swings, backswing with meaningful translation followed by delivery, wrist flicks, grip adjustments, stationary holding, interrupted gestures (including sensor stop/resume), and positioning movements. Include small and large comfortable lane-positioning tilts. Repeat representative clips in both hands and orientations, and record several takes of each label before exporting. A set of dozens of clips should require one calibration and one dataset export per uninterrupted batch.

After export, replay every clip at all three profiles, retain its expected outcome and device notes in `tools/bowling_motion_recordings/`, and compare calibrated holding-frame stability and signed movement axes across grips/orientations. Inspect gyro bias, orientation spread, acceleration noise, and drift before attributing a rejection to gesture thresholds. Do not raise thresholds until physical captures show which samples fail and why. No physical recordings are checked in yet; synthetic test traces are not phone data.

### Little Bowlers positioning experiment

The physical play-test uses a continuous touch slider for lane position. As an accessibility experiment, compare three, five, and seven stable lane zones with that slider. Measure time to select a starting position, overshoot/correction count, accidental movement during aiming, and child-reported ease. Do not add zones unless physical sessions show a clear usability benefit.

## Validation plan and open questions

| Measure | Request target | Evidence to collect |
|---|---:|---|
| Stationary hold (60 seconds) | 0 throws | At least 10 clips per phone/profile |
| 50 small tilts; 20 grip changes; 20 wrist flicks | 0 throws | Labeled negative clips, with separate grip styles |
| 20 gentle swings | ≥90% accepted | Child and adult clips, both hands |
| 20 normal swings | ≥95% accepted | Repeated sets across Little/Family/Pro |
| Backswing and follow-through | 0/0 extra throws | Separate clips and full delivery captures |
| Position during swing | 0 unintended change | Log lane before candidate and at release |
| Qualifying-motion to recognition | <100 ms target | Recognition quiet-window latency distribution |
| Sensor interruption/reconnect | 0 phantom throws | Stop/resume, background, stale queue, and dropped batch tests |
| Learning | <1 minute target | Observe children without coaching; record time and errors |

Also report positioning jitter, time to move across the lane, power consistency for repeated gestures, aim drift, per-sensor Hz and P95 intervals, queue/bridge ages, dropped samples, recognition latency percentiles, and long-session CPU/memory. Android sensor event timestamps are monotonic; native queue age, native flush age, and Flutter-to-WebView queue age are now exposed separately. Those values do not include a calibrated Android-to-Windows clock offset or the full TV render delay, so label them as pipeline estimates rather than a complete end-to-end latency measurement.

An IMU on the phone cannot distinguish two movements with identical phone trajectories, even if one comes from the wrist and one from the shoulder. Combined translation/rotation evidence should suppress ordinary wrist flicks, but the zero-false-positive requirement needs physical recordings. Backswing-only versus a slow forward swing also needs validation with the real grip and a display-facing posture. If traces overlap, add a quick calibration/demo gesture or evaluate camera/hand tracking rather than raising a gyro threshold until gentle swings fail.

## Work completed in this iteration

- Replaced the gyro-only detector with a temporal, multi-sensor recognizer and profile-specific thresholds, bounded velocity, rejection reasons, and one-shot game-epoch gating.
- Added the aim phase/mode/epoch round trip for local display and Cast/TV display; current motion play-test uses direct Position/Aim controls and manual Ready in every mode.
- Added progressive delivery-pose telemetry and carried the animation from motion preview into the accepted shot.
- Added native batch-age and Flutter/WebView queue-age instrumentation, and reset incomplete detection when batches were dropped.
- Added the in-controller Bowling Motion Lab with live diagnostics, local labeled recording/import/export, and deterministic production-recognizer replay.
- Added a native Android share-sheet export for lab JSON files; browser sessions use a normal download.

## Validation results (2026-12-03)

- `node --test tools/bowling_motion.test.mjs tools/bowling-motion-lab.test.mjs tools/display_core_test.mjs`: 42 passed. The 25° yaw/lateral-acceleration trace stays outside gesture recognition before the Ready tap; direct-position delivery is exercised in the Companion and host/game tests.
- `tools/pad_test.mjs` in headless Edge: 11 browser checks passed, including direct Position/Aim selection, pre-ready yaw with lateral acceleration, Ready lock, a motion delivery, two independent phones across turns, retained calibration, and Motion Lab isolation.
- `flutter test --concurrency=1 --reporter=expanded test/phone_controller_test.dart test/desktop_phone_test.dart`: 19 passed, including phone identity parsing, TV relay preservation, and desktop Pro advance validation.
- `node tools/bowling_controller_integration.mjs --motion-only --chrome <Edge>` passed the full Companion → host → game motion lifecycle, including selected lane/aim, Ready, Bowling, Result, Pro Continue, reset, next delivery, duplicates, reconnect, stale actions, and match restart. The touch lifecycle passed in the full run before the final motion-only rerun.
- Full suite on this remediation commit: `flutter test --concurrency=1 --reporter=expanded`: 155 passed, 14 skipped, no failures. The secure HTTPS fixture skipped because OpenSSL is unavailable.
- `flutter build apk --debug --target-platform android-arm64`: succeeded; output is `build/app/outputs/flutter-apk/app-debug.apk`.
- `flutter build apk --release --target-platform android-arm64`: succeeded; play-test output is `build/app/outputs/flutter-apk/app-release.apk` (110.7 MiB).
- `flutter analyze`: 32 info-level lint findings, no errors or warnings; the command exits nonzero for those repository lints.
- `adb devices -l` returned no connected devices. No Android runtime, Pixel 7 Pro, physical movement, share chooser, holding-frame suitability, or sensor-timing validation was available. Synthetic browser fixtures validate integration only; they are not physical usability evidence. Use the capture workflow above before treating recognition targets as met.

## Research references

- Android Developers, *Motion sensors*: https://developer.android.com/develop/sensors-and-location/sensors/sensors_motion
- Android Open Source Project, *Sensor types*: https://source.android.com/docs/core/interaction/sensors/sensor-types
- S. O. H. Madgwick, *An efficient orientation filter for inertial and inertial/magnetic sensor arrays*: https://x-io.co.uk/downloads/madgwick_internal_report.pdf
- D. Laidig and T. Seel, *VQF: Highly Accurate IMU Orientation Estimation with Bias Estimation and Magnetic Disturbance Rejection*: https://arxiv.org/abs/2203.17024
- T. Liu et al., *uWave: Accelerometer-based personalized gesture recognition and its applications*: https://doi.org/10.1016/j.pmcj.2009.07.007
- *Inertial Sensor-Based Touch and Shake Metaphor for Expressive Control of 3D Virtual Avatars*: https://pmc.ncbi.nlm.nih.gov/articles/PMC4507623/
- Nintendo, *Iwata Asks: Wii MotionPlus*: https://iwataasks.nintendo.com/interviews/wii/wiimotionplus/0/0/
