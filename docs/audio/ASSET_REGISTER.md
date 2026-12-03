# Audio asset and rights register

Rights were checked on each source's own page on 3 December 2026. "Edits" lists every change made. To rebuild the edited files, run `python tools/audio_lab/fetch_assets.py <dir>`, then `tools/audio_lab/compose/crowd.py` (see `tools/audio_lab/README.md`). Re-check every source page before refreshing, because licences can change.

## Smash Tennis score: `assets/display/sounds/tennis/{beach,broadcast}/*.ogg`

| Item | Rights | Notes |
|---|---|---|
| Composition: motifs, harmony, arrangement and mix of all 20 cues (setup, rally, matchpoint, point, great, victory, consolation, rematch, nice, miss × 2 directions) | Original work written for this repository (`tools/audio_lab/compose/scores.py`); repository licence | Contains no quoted or adapted melodies. It was written in code and rendered offline by `compose/build.py`, `render.py` and `sf2.py` (our own SoundFont sampler and mixer). |
| Instrument samples used for rendering | [GeneralUser GS v2.0.3](https://github.com/mrbumpy409/GeneralUser-GS) by S. Christian Collins. Licence v2.0: "You may use GeneralUser GS without restriction for your own music creation, private or commercial." | The SoundFont itself (32 MB) is **not** redistributed. **Caveat from its licence:** the author cannot be 100% sure where every sample originated, though none came from commercial sample CDs. He reports no ownership complaints since 2000. If that residual risk is unacceptable for a commercial release, re-render `scores.py` with a fully documented sample library, or commission a recording of the same score. |

## Crowd: `assets/display/sounds/tennis/crowd/*.ogg`

All sources are **Creative Commons 0** on their Freesound pages. We used each sound's HQ preview (MP3); CC0 covers that derivative. Edits for every file: excerpted, onset aligned (15 ms pre-roll), faded, high-passed at 90 Hz and low-passed at 14 kHz, loudness normalised and peak limited. Mono sources were widened with all-pass decorrelation. No pitch or time changes were made.

| Output | Source (Freesound id, title, author) | Excerpt |
|---|---|---|
| point-1…4 | [114052 "tennis match.wav"](https://freesound.org/people/huubjeroen/sounds/114052/), huubjeroen. ATP tournament in Rotterdam, broadcast mics. | 22.5–26.6 s, 158.2–161.9 s, 193.5–198.3 s, 287.2–292.4 s. Each ends before the umpire's next call (located by spectral analysis, not by ear). |
| point-5, point-6 | [479967 "R19-34-Golf Crowd Applauds.wav"](https://freesound.org/people/craigsmith/sounds/479967/), craigsmith | two takes: 0–8.5 s, 10–16.7 s |
| point-7 | [241985 "small Applause"](https://freesound.org/people/kywr/sounds/241985/), kywr | whole |
| point-8 | [764255 "CRWDApls_Generic Applause…"](https://freesound.org/people/ShangusBurger/sounds/764255/), ShangusBurger (Shane Vincent, GameSoundCon 2024 walla) | 0.8–7.5 s |
| great-1 | [445284 "Crowd clapping.mp3"](https://freesound.org/people/CosminPa/sounds/445284/), CosminPa | whole |
| great-2 | [365132 "Crowd Cheering"](https://freesound.org/people/SoundsExciting/sounds/365132/), SoundsExciting | 0.3–8.0 s |
| great-3 | [764274 "CRWDCheer_Short Affirmative Cheer…"](https://freesound.org/people/ShangusBurger/sounds/764274/) layered over 114052 at 121.6–127.4 s | layered |
| great-4 | [764259 "CRWDApls_Loud Applause, Cheering, Whistling…"](https://freesound.org/people/ShangusBurger/sounds/764259/), ShangusBurger | 0.6–6.5 s |
| victory | 764259 (0.6–12.2 s) + 365132 (−3 dB) + [135191 "Theatre Applause.wav"](https://freesound.org/people/makosan/sounds/135191/), makosan (−4 dB) + [735578 "Clapping Large Crowd at Choir Concert 18"](https://freesound.org/people/pluralz/sounds/735578/), pluralz (−6 dB) | layered and staggered |
| ooh-1…4 | [264499 "Crowd Ooohs and Ahhhs in Excitement"](https://freesound.org/people/noah0189/sounds/264499/), noah0189 | four longest phrases, split automatically |
| gasp | [764320 "CRWDReac_Crowd Gasping In Surprise, Voiced 02…"](https://freesound.org/people/ShangusBurger/sounds/764320/), ShangusBurger | 0.8–4.46 s |
| aww | [124996 "aww.wav"](https://freesound.org/people/phmiller42/sounds/124996/), phmiller42 | whole |
| murmur | [452483 "crowd int medium sophisticated french theater active audience…"](https://freesound.org/people/kyles/sounds/452483/), kyles | 60–106 s, equal-power crossfaded into a 43.5 s loop. Speech is low-level French chatter; it has not been checked by ear for intelligible words. |

## Host: `assets/display/sounds/tennis/host/{club,arena}/*.ogg`

| Output | Source | Rights |
|---|---|---|
| match-point, congratulations | `tennis/match_point.wav`, `tennis/congratulations.wav` from [Announcer Voice Pack (Sports, Female)](https://opengameart.org/content/announcer-voice-pack-sports-female) | **CC BY 4.0**. Author WinterWalrus; voice performed by **Aimee Smith** (aimeesmithva.com, per the pack's `_actress_info.txt`). |
| you-win, try-again | `you_win.wav`, `try_again.wav` from [Announcer Voice Pack (General Phrases, Female)](https://opengameart.org/content/announcer-voice-pack-general-phrases-female) | same |

Edits: trimmed, high-passed at 95 Hz, summed to centred mono and loudness normalised. The `arena` set adds a synthetic 0.9 s band-passed reverb (PA treatment). **Attribution is required.** It is given in `assets/display/sounds/CREDITS.md`, which ships inside the app. Before a public release, also show it on a visible credits screen (gap, see the direction document).

## Kept from before

| Files | Rights | Status |
|---|---|---|
| `tennis-hit.wav` | Pixabay Content License ("Tennis Ball Hit", soundreality, item 151257). Do not redistribute it on its own. | **Unchanged**, and played at the same moment as before. |
| `tennis-bounce-*`, `tennis-net-*` | CC0, Kenney | Unchanged. |
| `music-tennis.ogg`, `tennis-point/great/win/miss.ogg` | CC0 (Trex0n; Kenney Music Jingles) | Kept only as the fallback when the score cannot decode, and as the "Before" baseline in the lab. |

## Removed in this pass

These were the Kenney Voiceover Pack calls (`tennis-host-ready/go/congratulations.ogg` and the 14 lab voices), `tennis-crowd-cheers.ogg` (AuraVoice) and `tennis-crowd-applause.ogg` (qubodup). They were generic, unrelated to tennis, and short.

## Investigated, not used

| Candidate | Reason |
|---|---|
| VoiceBosch "MR. HAPPY" and "BANTER MAN" announcer packs (OpenGameArt) | CC BY-SA 4.0, which adds share-alike obligations to edited clips. Fighting-game vocabulary ("fight", "sudden death"). |
| Kenney Voiceover Pack | CC0, but generic and robotic-sounding calls. This was the previous prototype. |
| Same voice actor's "ready", "go" and "game over" | "ready" measured nearly monotone (f0 224–247 Hz), and "game over" is wrong for children who lose. Not used. |
| Freesound 764272 (unison "Surprise!") and 764328 ("some audible words") | Intelligible words would mismatch tennis. |
| Freesound 438391 (tennis applause, optical vintage) | Mono and very short, with a long low tail. |
| Running FluidSynth to render | Blocked in this environment, so we used our own SF2 renderer. The results are equivalent in licence terms. |
| Text-to-speech hosts | Excluded by the brief unless demonstrably expressive. No listening was possible to demonstrate that. |
