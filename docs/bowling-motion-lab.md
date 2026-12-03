# Bowling Motion Lab — guided capture

Open Android Motion Games → Companion → Bowling Motion Lab · offline.

1. Tap **Start 10 swings** once. Get into the starting stance and hold the phone securely and still.
2. A short vibration indicates ready. Perform one natural bowling swing after it ends, then hold still at the end of the movement.
3. A double vibration indicates that the trial was saved. Return to your starting stance and wait for the next short vibration. Repeat until ten trials have been collected; the lab stops itself. Stop early if desired.
4. Review individual trials using the selector, replay, scrub, and export the whole session as one JSON file. Export before starting another session (which clears the in-memory takes).

The experiment segments movement using gyro magnitude and gravity-compensated linear acceleration, not a prescribed bowling reversal. Initial thresholds are 0.28 rad/s and 0.85 m/s² for 0.8 seconds of stillness; movement begins above 0.65 rad/s or 1.55 m/s² for 75 ms. These are unvalidated capture thresholds, not gameplay decisions. After a completion cue, a 1-second reset period and fresh stillness precede the next ready cue. If the user has not returned to their stance by then, the reset can be misclassified; wait for the next ready cue. Ready haptic samples are kept in raw data and their timestamps are marked; preliminary analysis excludes the vibration and 120 ms guard. Never throw the phone.

The exported v2 format contains per-trial raw sensor events, exact Android monotonic timestamps, ready/completion cue metadata, onset/end metadata, complete/partial flags, sensor capabilities, and drop counts. The live lab shows the current trial; replay and axis selection work after capture. One session is bounded to 180 seconds, 10 saved attempts (partial trials may reduce the completed count), and 6400 samples per trial. No movement after six seconds causes a fresh readiness attempt. Long/limited attempts are saved as partial. Backgrounding interrupts capture. Native bridge final unflushed events may be lost when stopping. No gameplay logic changes.

## Device validation

Check one short buzz and one double buzz, no capture during stillness, a natural swing including a brief reversal pause, slow/normal/fast deliveries, return to starting stance, and auto-stop at ten. Export one session, confirm each trial has raw gyro/acceleration/quaternion data and the expected timestamps. Verify partial stop and backgrounding. Native vibration and physical-device segmentation need testing.

## Detection mode (experimental)

Select **Detection** before starting. The short 70 ms ready buzz still arms the trial. The causal orientation-compensated gyro detector learns the backswing axis, detects reversal and confirms the forward peak after a 5% speed drop sustained for 16 ms. It requests a distinct 140 ms vibration immediately on confirmation, once per trial, rather than when stillness is reached. There is no completion vibration in this mode; return to the starting stance, hold still and await the next ready cue. Missed detections are retained without release vibration. Capture mode remains available.

Export includes mode, detector configuration, estimated peak and confirmation timestamps, and native release cue request timestamp/availability. The native timestamp measures the vibration request, not physical motor onset. The experimental thresholds were tuned on adult swings and require independent device testing. The sensor bridge flushes immediately when possible in Detection mode. No game logic is changed.
