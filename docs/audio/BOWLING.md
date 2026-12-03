# Sunset Strike audio: direction and playtest

**Status: nobody has listened to any of this yet.** The sources were chosen and edited from spectrograms, envelopes and loudness measurements, and the checks below are technical. Treat every level and choice here as a first draft until people have played it on the real TV speakers.

## Direction

A warm sunset lounge for a family bowling night, not a stadium. The bowlers are little, so the payoffs are generous and failure is quiet.

- **Score** (`tools/audio_lab/compose/bowling_score.py`): G major, 112 BPM, light swing. Electric piano, muted guitar, vibes and glockenspiel over a light kit with shaker and congas, and fingered bass. The hook is a rising G–B–D–G arpeggio that every stinger reuses. The final frame switches to a 4-bar loop over a D pedal to raise the tension.
- **Payoff ladder:** open frame (pins counted up the scale, one note per pin; "nice" from 7 pins) < spare < strike < double (+2 semitones) < turkey (+4, longer, with applause) ≤ end of game. Nine pins gets a sympathetic "ohh" from the friends. A miss or gutter ball gets only a soft one-bar shrug from the band: no crowd and no host.
- **The lane is real:** the release, a roll loop whose level and brightness follow the ball's speed (muffled in the gutter), and the music stepping back while the ball travels. The first hit on a full rack is a recorded strike crash scaled by impact strength. Every later contact is a single knock or topple scaled by the measured contact force, rate-limited so a big scatter stays a clatter. The pinsetter sweep and reset close each ball.
- **People:** a small group of friends and family, and a quiet alley room bed. The host speaks rarely: "ready" at the start, "strike" and "spare", then "congratulations" or "new high score" at the end.
- **Game feel**, added alongside the audio: streak titles (DOUBLE, TURKEY, FOUR-BAGGER … PERFECT GAME), a pin count-up on open frames, bigger confetti for streaks, a FINAL FRAME banner, and a best score saved per game length with a NEW HIGH SCORE banner.

Measured with `mixcheck_bowling.py` (momentary loudness, ungated; peak of each moment):

| Moment | LUFS |
|---|---|
| lounge loop (steady) | −31.5 |
| miss | −26.4 |
| open frame (7 pins) | −24.6 |
| spare | −14.3 |
| strike / double / turkey | −13.7 / −13.3 / −13.1 |
| end of game | −12.4 |

The crash sits 14.5–20.9 dB above the ducked loop in the worst case. The end-of-game crowd was raised from 1.0 to 1.3 so that the end of the game tops a turkey.

## Playtest

Serve `assets/display` (`python -m http.server 8000 -d assets/display`) and open `/games/bowling/index.html`, or play on the TV. Play at least one full 10-frame game solo and one with three or more bowlers, then answer these:

1. Does the lounge loop stay pleasant for a whole game, or does it grate by frame 6?
2. Is the roll audible without being a drone? Does the gutter sound different?
3. Does the crash feel like it lands with the pins on screen? Is the clatter after it believable, or too busy?
4. Is the gap between an open frame and a spare too big? It measures about 10 dB.
5. Does the count-up feel rewarding or babyish? Does a miss ever feel like it is mocking the player?
6. Does the alley chatter contain words anyone can make out?
7. Is the host too frequent or too rare? Is she clear over the cheer?
8. On TV speakers, can you still hear the knocks, or do they vanish?

Change gains in `BOWLING` (`assets/display/bowling-audio.js`), then mirror them in `mixcheck_bowling.py` and rerun it.

## Gaps

- There is no lab page for bowling yet. There is only one direction, so the only comparison is with the old synthesised sounds, which still play if the files fail to load.
- The host's CC BY 4.0 attribution is in `sounds/CREDITS.md`, but there is still no on-screen credits view.
- Timing from contact to sound has not been measured. Headless Chromium renders this 3D game at a few frames a second, so it needs real hardware.
