# Bowling motion regression recordings

This directory is reserved for exported, labeled recordings captured with the
Bowling Motion Lab on physical phones. There are no physical recordings in the
repository yet. Keep synthetic traces in automated test code; do not label them
as phone captures.

## Capture and add a clip

1. Open the paired Companion page, choose **Motion**, then **Motion lab**.
2. Start sensors and calibrate while holding the phone still in the bowling grip.
3. Choose one label and record one movement. Keep hold of the phone and use a
   comfortable, controlled movement.
4. Stop the recording and replay it with Little Bowlers, Family Arcade, and Pro
   Bowling. Export the clip or the complete local dataset as JSON. In Android
   Companion, use the share chooser's file destination; in a regular browser,
   use the downloaded JSON file.
5. Add the exported JSON here. Include the device, Android version, profile,
   handedness, age group (adult/child), grip notes, and expected result in the
   filename or a short sidecar note. Avoid names or other identifying details.

Record negative examples separately: stationary hold, tremor, small tilt, grip
change, wrist flick, ordinary position/aim movement, backswing only, interrupted
swing, follow-through, and movement between turns. Record positive examples as
gentle, normal, and strong swings, including left- and right-handed grips.

New exports use version 2. Each clip contains its label, timestamped calibration
samples and finish time, the recognizer state at recording start, and an ordered
event stream for samples, context changes, arming, disarming, dropped batches,
interruptions, and recalibration. Clips also record the exact expected delivery
count and the live delivery values for replay comparison. Version 1 sample-list
clips remain importable as legacy recordings, but they cannot prove equivalence
because they did not preserve the event sequence. Review every replay result
before treating a clip as a regression expectation; the label alone does not
establish ground truth.
