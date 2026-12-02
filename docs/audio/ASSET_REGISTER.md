# Audio asset and rights register

Checked 2 December 2026. Links point to individual asset pages, not search pages. The upstream license text is copied for the Kenney voice pack in `tools/audio_lab/assets/voices/KENNEY-LICENSE.txt`. The sources below were downloaded and decoded only by file format inspection, not personally auditioned.

| Repository files | Source and creator | Stated rights | Use and caveat |
|---|---|---|---|
| `assets/display/sounds/tennis-hit.wav` | [Tennis Ball Hit, soundreality](https://pixabay.com/sound-effects/tennis-ball-hit-151257/) | Pixabay Content License; see existing `assets/display/sounds/CREDITS.md` | Existing contact sound, **unchanged**. Do not redistribute as a standalone asset. |
| `assets/display/sounds/tennis-point/great/win/miss.ogg` | [Music Jingles, Kenney](https://kenney.nl/assets/music-jingles) | CC0 | Existing steel-drum cues; retained. |
| `assets/display/sounds/music-tennis.ogg` | [Beach Sports Theme (Loop), Trex0n](https://opengameart.org/content/beach-sports-theme-loop) | CC0 per existing credits; verify source again before public release | Existing loop; retained. |
| `tools/audio_lab/assets/voices/{female,male}-*.ogg`; `assets/display/sounds/tennis-host-{ready,go,congratulations}.ogg` | [Voiceover Pack, Kenney](https://kenney.nl/assets/voiceover-pack), 14 selected source clips | [CC0 on pack page](https://kenney.nl/assets/voiceover-pack); included `License.txt` | Individually extracted `ready`, `go`, `hurry_up`, `congratulations`, `you_win`, `you_lose`, `final_round`. Production uses only three female calls, provisionally. Source ZIP is not retained. |
| `tools/audio_lab/assets/cheers.ogg`; `assets/display/sounds/tennis-crowd-cheers.ogg` | [Cheers, AuraVoice / Nocturnal_Vanguard](https://opengameart.org/content/cheers-0) | CC0 on source page | Original file `cheers_1.ogg` (the preview URL references a different filename). Used for an excited crowd accent, not a stadium ambience bed. |
| `tools/audio_lab/assets/applause.ogg`; `assets/display/sounds/tennis-crowd-applause.ogg` | [Well Done, qubodup](https://opengameart.org/content/well-done) | CC0 on source page; author says changed to CC0 on 5 Oct 2024 | Original file remains named `Well Done CCBY3.ogg`; license status follows current source page. Mono clapping accent. Keep page evidence if shipping. |
| Procedural music and stingers in `tools/audio_lab/lab.js` | Original experiment written for this repository | Repository code license terms | Musical drafts generated at playback; no external recording. They have not undergone subjective listening or mixing. |

The pre-existing fight and tennis bounce/net files have their own line-by-line provenance in [`assets/display/sounds/CREDITS.md`](../../assets/display/sounds/CREDITS.md). No Nintendo recording is in the repository. Confirm the full repository's third-party rights before making it public; this register does not resolve older non-audio assets.

## Candidates investigated but not shipped

| Candidate | Finding |
|---|---|
| [Gregor Quendel crowd collection](https://opengameart.org/content/free-crowd-cheering-sounds) | 11 useful intensity segments, but CC BY 4.0 requires attribution and the 19.6 MB ZIP is larger. Candidate for the next crowd pass after audition and attribution design. |
| [Kenney Voiceover Pack (Fighter)](https://kenney.nl/assets/voiceover-pack-fighter) | CC0, but fighting vocabulary does not fit tennis. |
| [Game voice, Tim Rockk](https://opengameart.org/content/game-voice) | CC0, varied entertainment phrases. Could test “get ready” and “victory,” but its mixed tone risks incoherent host identity. |
| [Piper voices](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/COMMERCIAL_USE.md) | Runtime and each model have separate rights; many English models inherit restrictive data. No voice weights or generated output accepted into the repository. |

## Reproduce the downloads

`python tools/audio_lab/fetch_assets.py` retrieves selected Kenney CC0 voice clips plus the two OpenGameArt clips. The script writes only the listed files and does not install dependencies. Source pages and their rights must be checked again if assets are refreshed.
