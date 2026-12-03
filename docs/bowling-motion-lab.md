# Bowling Motion Lab

Open Android Motion Games → Companion → Bowling Motion Lab · offline.

- Tap Record, hold still briefly, perform one natural bowling gesture, then Stop (30 seconds maximum). Keep a firm grip on the phone and clear space; never throw it.
- Inspect signed X/Y/Z angular velocity (rad/s), raw and linear acceleration (m/s²), and neutral-relative orientation. Choose X/Y/Z or Auto (largest squared gyro energy in this recording). Auto is exploratory, not a world-frame projection.
- Replay or scrub the current capture; select another axis or reversal threshold after stopping. Initial excursion, reversal, opposite speed peak, and recovery are **candidates**, not validated release detection. The first opposing lobe is analysed with five-sample smoothing.
- Export JSON via Android share sheet. Retained samples are unchanged, with exact monotonic nanosecond timestamps stored as decimal strings. Requested rate is not measured rate; the lab displays measured gyro rate and reported native/bridge drops. Stopping can discard the native bridge's last unflushed batch (up to its 20 ms flush interval). Backgrounding interrupts capture. Captures are memory-only until exported; replay currently uses the open capture.
- Native Flutter reuses MotionCapabilityService and companion/files; bundled HTML/JS is isolated from the network. No gameplay logic changes.

## First device test

Record one isolated swing per take: 3 slow, 3 normal, 3 brisk, 3 short, 3 wrist-twist and 3 non-bowling movements. Try different grips. Verify measured rate, drop counts, virtual phone, replay, export and interruption. Do not adopt gameplay thresholds before inspecting actual data.
