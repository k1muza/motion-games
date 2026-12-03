# Smash Tennis Audio Lab

The lab compares the tennis audio directions using the **same engine the game uses** (`assets/display/audio.js` + `assets/display/tennis-audio.js`). What you hear in the lab is what the TV plays.

Serve the repository root, for example `python -m http.server 8000`. Then open `http://localhost:8000/tools/audio_lab/` and press **Enable audio** once. Playback needs no internet connection.

- **Direction:** *Beach Club* (default), *Center Court Live*, or *Before* (the previous loop and jingles, for reference).
- **Scripted matches:** *Highlights* (from 4–4, about 45 s), *Full match + rematch* (about 2 min), *CPU wins* (the consolation path) and *Two players* (the local/versus host lines). These are the listening test for fatigue and repetition. Listen to at least one full match per direction.
- **Single moments:** contact, well-timed and missed swings, 6- and 10-hit rallies, ordinary, CPU and exceptional points, match point, the three victory types, and rematch. Press a button repeatedly to hear the variation.
- **Mix:** music, effects, crowd and voice sliders (the in-game buses), plus an event trace.
- **Blind A/B:** *New blind pair* assigns the two directions to X and Y at random. Votes stay in this browser (`localStorage`, key `tennis-ab-votes`) and can be exported as JSON.

In the game, the direction comes from `?tennisAudio=beach|broadcast|legacy` on the display URL, or from `localStorage['motion-tennis-audio']`.

## Rebuilding the assets

The rendered files are committed, so you only need these steps to change the music or re-edit the crowd and host clips. You need Python 3 with numpy, scipy and soundfile.

1. Music: download [GeneralUser GS v2.0.3](https://github.com/mrbumpy409/GeneralUser-GS). Then run `python tools/audio_lab/compose/build.py --sf2 <GeneralUser-GS.sf2> [--only beach] [--wav <dir>]`. The score lives in `compose/scores.py`, the mixer and mastering in `compose/render.py`, and the SoundFont sampler in `compose/sf2.py`.
2. Crowd and host: run `python tools/audio_lab/fetch_assets.py <dir>`, then `python tools/audio_lab/compose/crowd.py --src <dir>/freesound --voice <dir>/announcer`.
3. Run `python tools/audio_lab/compose/mixcheck.py` to print the loudness ladder (rally, point, exceptional, victory) and the contact-over-music margin. If you change any gain in `tennis-audio.js`, update the constants in `mixcheck.py` to match.

## Sunset Strike (bowling)

There is no bowling lab page yet. Audition the audio in the game itself: run `python -m http.server 8000 -d assets/display` and open `http://localhost:8000/games/bowling/index.html`. Opened directly like this, the game plays its own sound; embedded on the TV, the shell plays it. You can also play it on the TV.

- Music: `python tools/audio_lab/compose/build.py --game bowling --sf2 <GeneralUser-GS.sf2>` renders `compose/bowling_score.py` into `sounds/bowling/lounge/`.
- Effects, crowd and host: after `fetch_assets.py`, run `python tools/audio_lab/compose/bowling_sfx.py --src <dir>/freesound --voice <dir>/announcer`.
- `python tools/audio_lab/compose/mixcheck_bowling.py` prints the payoff ladder (miss, open frame, spare, strike, double, turkey, victory) and how far the pin crash sits above the ducked loop. If you change a gain in `bowling-audio.js`, update the constants in `mixcheck_bowling.py` to match.
- `node tools/bowling_audio_check.mjs [--chrome <chrome.exe>]` runs in headless Chromium. It decodes every file, checks loop lengths, and throws real balls in the real game: a full rack, a gutter ball, test mode (which must stay silent) and the embedded TV path (cues only).

## Checks

- `node --test tools/game_audio_test.mjs` runs unit tests of the director: event order, silences, the no-repeat rule and match-point lines.
- `node tools/tennis_audio_check.mjs [--chrome <chrome.exe>] [--quick]` runs in headless Chromium. It covers decoding of every file, loop lengths, contact scheduling, bar-aligned changes, a stress test of repeated playback, a scripted match, and game frame pacing with audio on and off. It needs `playwright-core`, either installed with `npm i --no-save playwright-core` or found through `PLAYWRIGHT_CORE`.

None of these checks judge how anything sounds. That needs people listening, ideally the blind A/B above on the real TV speakers.

Rights for every file: [`docs/audio/ASSET_REGISTER.md`](../../docs/audio/ASSET_REGISTER.md). Direction and open questions: [`docs/audio/RESEARCH_AND_DIRECTION.md`](../../docs/audio/RESEARCH_AND_DIRECTION.md).
