# Bowling motion regression recordings

This directory is reserved for exported, labeled recordings captured with the
Bowling Motion Lab on physical phones. There are no physical recordings in the
repository yet. Keep synthetic traces in automated test code; do not label them
as phone captures.

## Efficient Pixel 7 Pro batch capture

1. Pair the Pixel 7 Pro, open **Motion** → **Motion lab**, start sensors, then
   calibrate once while holding the phone still in a natural bowling grip.
2. For each sample, choose its label, record one movement, and stop/save the
   clip. Keep the same grip through a batch. Recalibrate only after a real sensor
   interruption or when calibration reports a meaningful failure.
3. Repeat for several labels and takes, then export the complete local dataset
   once. This keeps clips distinct while avoiding a share/export action after
   every recording. In Android Companion, save through the native share chooser.
4. Replay the batch with Little Bowlers, Family Arcade, and Pro Bowling. Review
   expected versus actual acceptance and the recorded calibration/holding-frame
   diagnostics before treating a label as a regression expectation.
5. Add the JSON here with a short sidecar note for device/build, Android
   version, hand, phone orientation, grip/hold description, and expected result.
   Record only an adult/child group, not names or identifying details.

Capture separate clips for gentle underarm swings, normal swings, translated
backswing followed by delivery, wrist flicks, grip adjustments, stationary
holding, interrupted gestures, and positioning movements. Include different
comfortable orientations (portrait and landscape), left- and right-handed
movements, and several natural grips. Keep each expected acceptance/rejection
label unambiguous. Add small and large comfortable positioning tilts as separate
clips. A single uninterrupted batch should collect dozens of clips with one
calibration and one dataset export.

Compare holding-frame calibration stability across grips/orientations, including
orientation spread and drift, gyro bias, and acceleration noise. If one natural
grip regularly fails calibration, preserve the trace and notes rather than
loosening calibration or gesture thresholds without evidence.

No physical recordings are checked in yet. Synthetic traces in automated tests
are not Pixel captures and do not establish physical usability.

New exports use version 2. Each clip contains its label, timestamped calibration
samples and finish time, the recognizer state at recording start, and an ordered
event stream for samples, context changes, arming, disarming, dropped batches,
interruptions, and recalibration. Clips also record the exact expected delivery
count and the live delivery values for replay comparison. Version 1 sample-list
clips remain importable as legacy recordings, but they cannot prove equivalence
because they did not preserve the event sequence. Review every replay result
before treating a clip as a regression expectation; the label alone does not
establish ground truth.
