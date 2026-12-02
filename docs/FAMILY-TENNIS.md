# Smash Tennis: Family and Advanced play

Family is the default tennis style: the player only swings. Advanced keeps the original manual
movement, contact rings and racket-collision timing. Choose on the phone's motion page (Play style,
CPU level); the choice is sent to the TV and survives reconnects and game switches.

## How Family play works

1. **One contact per incoming shot.** About 0.1 s after the opponent hits (a visible "reaction"),
   `planContact` (assist.js) scans the predicted flight for a ground stroke at hitting height that the
   character can reach in time, preferring short runs, the previous stroke side, forehands, and contacts
   where the ball stays hittable a moment longer (slack for late swings). The plan is fixed for the shot,
   so the player never changes direction mid-run. Balls going out or into the net are not chased.
2. **Automatic, smooth movement.** `approach` is an arrive-style mover: 5.6 m/s top speed,
   acceleration limited to 17 m/s² (no snapping or teleporting), run clips chosen by velocity with
   hysteresis. After hitting, the player recovers towards the centre of the baseline.
3. **The swing is timestamped on the phone.** The pose engine estimates when the arm actually swung
   (swing onset + 110 ms, onset taken between the last quiet and first moving frame) and sends the
   swing's age (pipeline time since then, using the native capture-to-result age). The TV adds half the
   measured round trip and subtracts a nominal TV display lag (50 ms). Timing is judged on what the
   player did, not on when the packet arrived.
4. **The cue leads the contact.** A swing needs time to reach the TV (≈ 150–250 ms at 9 FPS). The
   ring therefore closes, and "SWING!" shows, slightly before the racket meets the ball: by the player's
   learned pipeline lag (moving average of measured ages), the minimum stroke lead (60 ms), display lag
   and a 40 ms margin. A swing on the cue arrives just before contact.
5. **Accepted swings re-time the stroke.** `strokeTiming` slows the stroke (down to 0.62×) for early
   swings or speeds it up and skips the wind-up (up to 1.6×) for late ones, so the contact frame lands
   on the ball. A late swing meets the ball where it has moved to (`reachableAfter`), with a short lunge.
   At the contact frame the ball is struck if it is within 1.25 m of the racket's ball position
   (contact correction); the original swept-racket test is not used in Family play.
6. **Skill still decides the shot.** Swings outside the window whiff (TOO EARLY / TOO LATE) and lose
   the point if not followed by a good swing. No swing means no return. Inside the window, timing gives
   GREAT or NICE: centre timing and faster swings hit deeper and faster; early swings pull cross-court,
   late swings push the other way (Family returns always land in). A GREAT shot raises the CPU's
   mistake chance on its next return.
7. **Immediate acknowledgement.** A recognised swing plays a whoosh, pulses the HUD and starts the
   stroke animation at once (even a whiff), before the contact is resolved.

Swing windows (seconds; level = CPU level):

| Level | Early | Late | Notes |
|---|---:|---:|---|
| Easy | 0.40 | 0.25 | Brief's 0.20 late widened: unknown TV lag always reads as late |
| Normal | 0.25 | 0.12 | Brief's starting values |
| Hard | 0.12 | 0.085 | Brief's starting values |

CPU (Family match): reachable returns aimed near the player, longer flight times at lower levels
(Easy ≈ 1.6–1.8 s), and seeded, believable mistakes (net, long, wide) that are rare early in a rally and
grow with rally length (Easy: 2 % + 5.5 % per shot after the 4th, max 45 %, +22 % after a GREAT shot).
Advanced matches use the original CPU unchanged.

## Phone side

- Family tracking needs only the shoulders (hips optional; the torso is estimated from the shoulders when
  the hips leave the frame), accepts swings from **either arm**, and calibrates in a few frames without
  holding still (1.5 s step-back countdown instead of 5 s). Racket hand, depth and movement settings are
  hidden in Family. Advanced keeps the original full-body calibration and single racket arm.
- Fast confirmation (Family): a large, fast swing frame whose elbow moves the same way as the wrist fires
  at once instead of waiting for a second frame. This saves one pose frame (≈ 110 ms at 9 FPS); the elbow
  check rejects single-landmark glitches.
- Tracking loss: the TV keeps playing for 0.9 s of lost tracking, then pauses with "Paused · step back
  into view" and resumes automatically.
- Diagnostics: the motion page shows the last swing's confirmation time, pipeline age and the TV's verdict
  (e.g. "TV: GREAT · 20 ms early · network 9 ms"). The pose lab adds sensor-to-analyzer and
  capture-to-result times.

## Latency instrumentation

| Stage | Where measured |
|---|---|
| Sensor exposure → analyzer | native `sensorMs` (from the camera timestamp, if its clock base is usable) |
| Analyzer → pose result | native `prepMs`, `inferenceMs`, `ageMs` |
| Swing onset → confirmation | phone `swingDetectMs` (motion page "detected in") |
| Swing → send (total pipeline age) | phone `swingLagMs`, sent as `shot.age` |
| Phone → TV | TV RTT / 2, attached by the shell as `net` |
| Receipt → racket contact | TV `swing-input` event `lead` |
| TV display lag | not measurable in software; nominal 50 ms (`DISPLAY_LAG`) |

## Tuning knobs (assets/display/games/tennis/assist.js)

`WINDOWS` (timing tolerance), `DISPLAY_LAG`, `FAMILY.cueLead`, `FAMILY.moveSpeed`/`accel`
(movement feel), `FAMILY.reach`/`heightTolerance`/`lateHeight` (how forgiving contact is), `CPU.*`
(ball speed, aim spread, mistake rates). Phone: `PoseEngine.onsetToPeakMs`, swing sensitivity slider.

## Automated tests

    flutter test                                  # pose engine (8/10/15/30 FPS, false positives), protocol, UI
    node --test tools/tennis_assist.test.mjs       # planner, timing, CPU model, movement
    npm i --no-save playwright-core && node tools/tennis_playtest.mjs   # simulated play on the real TV page
    python tools/browser_smoke.py                  # shell, game switching, Little Knights

`tennis_playtest.mjs` plays the real game page with a simulated player: swings at the cue plus human
timing error (beginner: +30 ms bias, 160 ms spread, 8 % wild swings, 4 % no swing, 25 % repeat swings),
passed through a modelled pose pipeline (frame quantisation at 8–30 FPS, inference, network, imperfect
age estimate). "Returns" counts reasonable (non-wild) swings that returned the ball. These are
simulations of the game logic and do not show that children can play it.

### Simulated results (3 seeds × 80 points each, headless Chromium)

| Scenario (Family) | Returns, reasonable swings | Mean rally (p90) | Points won |
|---|---:|---:|---:|
| Easy · beginner · 9 FPS | 84 % (82–87) | 5.4 (11) | 34 % |
| Easy · beginner · 15 FPS | 87 % (87–87) | 5.7 (11) | 39 % |
| Easy · beginner · 30 FPS | 88 % (86–90) | 5.6 (11) | 41 % |
| Easy · beginner · 8 FPS, no fast path | 87 % (84–89) | 5.5 (10) | 35 % |
| Easy · consistently early (−280 ms) | 94 % | 7.4 (15) | 42 % |
| Easy · consistently late (+150 ms) | 74 % | 4.5 (10) | 18 % |
| Normal · beginner · 15 FPS | 66 % | 4.0 (8) | 12 % |
| Hard · beginner · 15 FPS | 50 % | 3.1 (6) | 5 % |
| Easy · never swings | 0 % | 1.6 | 3 % (CPU errors) |

Automatic movement: largest per-frame step 6 cm (at 5.6 m/s), free-running acceleration ≤ 25 m/s²
(17 m/s² limit plus final millimetre of settling); no teleporting.

## Physical play-test protocol

1. Build: `flutter build apk --release --target-platform android-arm64` (add
   `--dart-define=POSE_LAB=true` for the performance lab). Install, connect the TV, choose Smash Tennis.
2. Phone on a stand at chest height, 2–3 m from the player; check that shoulders and arms stay in frame.
3. Family / Easy, then Normal: for each player record understanding time (start to first deliberate
   swing at the ring), returns out of 20 incoming shots, typical rally length, accidental swings while
   standing still for 30 s, and the motion page verdicts (mostly early or mostly late means `DISPLAY_LAG`
   or `onsetToPeakMs` needs adjusting for that TV/phone).
4. Repeat with the pose lab at 320 × 240 and 480 × 360 and note delivered pose FPS; try a left-handed
   player and a child stepping half out of frame.
5. Compare with Advanced on the same setup.

## Known limitations

- No physical-device or child play-testing has been done for this change; all figures are simulated.
- TV display lag differs by TV and picture mode; 50 ms is a guess. Persistently early or late verdicts
  on a given TV mean it should be calibrated (a future "tap when the ring closes" step could measure it).
- The fast confirmation and onset-to-peak constant are tuned on synthetic swings, not recorded poses.
- Family contact is assisted (a ball within 1.25 m of the racket is struck), so close-up views could show
  small racket/ball gaps.
- Options are not persisted on the phone between launches (defaults: Family, Easy).
- Two-player Family play is wired for phone players on Windows (a `p2` in the packets; see
  WINDOWS-DESKTOP.md). Each player gets their own plan, ring, cue and learned lag; on a shared screen
  Player 2's cue is at the top. It has been played only by simulated players
  (`tools/tennis_versus_test.mjs`). The Android phone app still offers solo play only.
