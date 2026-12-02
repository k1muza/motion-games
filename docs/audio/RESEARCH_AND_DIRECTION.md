# Tennis audio research and creative direction

Research and implementation snapshot: 2 December 2026. This is an experimental pass on branch `experiment/tennis-audio-lab`. No Nintendo recordings or melodies were used.

## What the current game actually does

- `assets/display/games/tennis/game.js` simulates a first-to-seven match. It has `ready`, `live`, `point`, and `over` phases, solo CPU, local versus, and a mirrored Player 2 TV view. It reports contact, bounce, miss, point, and match completion. Rally length and score are available at the point event.
- The existing `tennis-hit.wav` is a short trimmed racket recording. It plays at *ball contact* through `sound('hit')`, including a mirror event for the TV view. This is a strength and was left unchanged.
- `assets/display/audio.js` owns one Web Audio context per display, loads recorded effects with procedural fallbacks, keeps only the current music loop decoded, limits voices, and routes through a compressor. The shell handles one game's iframe audio messages. Audio unlock, music/effects switches, and test-mode silence already exist.
- Before this pass the tennis soundtrack was a single CC0 beach-sports loop throughout gameplay. Four steel-drum jingles existed for point, great, win, and miss. There was no semantic match-point call, crowd, voice host, or hierarchy based on rally length. `great` sounded on timing feedback, while a long rally still ended with the ordinary point jingle.
- The project specification intends the TV to be the audio owner. The mirrored view receives one-off audio events with snapshots and plays them at its visual simulation clock. This pass preserves that route; real dual-display ownership handoff and latency still need hardware validation.

## Findings from references

The most useful direct source is [Nintendo's Switch Sports developer interview](https://www.nintendo.com/us/whatsnew/ask-the-developer-vol-5-nintendo-switch-sports-part-3/). Its sound lead describes Wii Sports' pleasant motion feedback plus ambience, historically sparse match music that left room for effects and tension, and a later decision to add quiet in-world music in Switch Sports while balancing it below contact sounds. **Inference for our game:** an uninterrupted foreground song is not the benchmark. Dynamic room, contrast, and clear contact sound are more transferable principles.

[Nintendo's Wii Sports credits](https://csassets.nintendo.com/noaext/image/private/t_KA_PDF/Wii_Wii_Sports?_a=DATAg1AAZAA0#page=7) show dedicated sound direction, effect/programming, sound-system programming, and voice roles. This supports treating audio behaviour as authored game design, though the credits alone do not establish exactly how individual sounds were mixed. [Nintendo Music lists Wii Sports Resort](https://share.music.nintendo.com/en-GB/NL/tracks/856f2b59-b532-417a-9dd7-7511474d944e); access requires a membership. No claims here are based on an audition of its protected tracks.

For Mario Tennis, [Nintendo's Aces update history](https://www.nintendo.com/es-es/Ayuda/Nintendo-Switch/Actualizaciones-de-juegos/Historial-de-actualizaciones-de-Mario-Tennis-Aces-1505194.html) distinguishes victory and defeat background music and their correct outcome routing. It is a narrow source, not a full soundtrack analysis. The lesson we use is that results music must follow the *actual* winner, including multiplayer. We did not copy its audio.

[Audiokinetic's interactive-music documentation](https://www.audiokinetic.com/download/documents/Wwise_Fundamental_Approach_en.pdf#page=43) defines a stinger as a short musical phrase layered over ongoing music in response to a game trigger. This informed the event hierarchy. [Game Audio Learning's music guide](https://www.gameaudiolearning.com/knowledgebase/how-to-make-music-for-video-games) outlines vertical layering, horizontal transitions, and hybrid approaches; the lab tests light layering and music ducking without introducing middleware.

We could not fairly score commercial Nintendo mixes by technical analysis alone. The lab is a way to conduct matched listening tests against reference gameplay on the same speakers later.

## Three identities considered

| Direction | Strength | Weakness | Decision |
|---|---|---|---|
| **Sunlit Arcade**: syncopated bass, bright mallet lead, compact brass-like stings, playful host | Energetic and accessible; motif can recur in other games | Continuous lead can tire listeners; synthetic brass needs production polish | **Recommended starting identity**, with sparse gameplay mix |
| **Courtside Pulse**: warm keys, light hand percussion, crowd and contact dominate | Strong tension, long-session tolerance, clear timing | Less immediately distinctive and celebratory | Keep as selectable alternative; borrow its silence at match point |
| **Arena Broadcast**: big drums, crowd chants, commanding host | Spectator excitement and match stakes | Easily too loud, generic, or intimidating for young players; more costly to record | Reject for default; reserve for a future event mode |

The shared console identity can be a short rising three-note invitation in menus and brief result cadences, orchestrated differently per game. The tennis-specific identity should carry its syncopated bass and mallet colour. The lab phrases are original drafts, not finished composition or recorded performances.

## Authored event ladder

1. Setup: friendly music, subtle room presence, one welcome or ready call.
2. Serve and normal rally: contact stays foreground; host avoids speech. Crowd remains low. A six-hit rally earns one restrained reaction.
3. Ordinary point: existing point jingle, low applause, short music duck.
4. Six-hit point: same score timing with stronger crowd reaction and the game's original `great` timing feedback when earned. The lab adds an original, higher stinger to test a stronger payoff.
5. Match point: music drops hard for a few seconds to expose the serve and return. A brief visual card echoes the stakes.
6. Victory: existing win cue, applause, one voice call, player animation, brief confetti. A rematch should start cleanly rather than carry the old crowd tail.

In the live game, host calls are intentionally sparse because the currently licensed voice pack offers limited vocabulary. It says “ready”, “go”, and “congratulations”; it cannot yet describe a difficult return, comeback, score, or named winner. A human actor recording 40–60 short, context-specific lines with 2–3 deliveries each is the best next production investment. Direct the host as an upbeat, kind game-show emcee: warm during setup, controlled on routine points, genuinely surprised on exceptional rallies, and exuberant on match end. No ridicule and no claims that a CPU winner is the human player's victory.

## Music and voice acquisition decisions

- Existing [beach-sports loop](https://opengameart.org/content/beach-sports-theme-loop) and [Kenney jingles](https://kenney.nl/assets/music-jingles) are legally useful placeholders. Their different provenance makes a shared motif difficult. Replacing them with a small custom composition set would materially improve cohesion.
- [LMMS](https://docs.lmms.io/user-manual/getting-started/faq) is a free local DAW for composing and exporting stems. A practical original package is a menu invitation, 8–16-bar tennis groove with rhythm/bass/melody stems, match-point sparse stem, 3 point stingers, and results theme. Compose to one harmonic/motif map and export synchronized loops. Keep contact space around 1–5 kHz and audition on TV speakers.
- Kenney's [CC0 voiceover pack](https://kenney.nl/assets/voiceover-pack) supplies the prototype calls. It is cleanly redistributable, but phrase set and delivery lack a distinctive tennis host. The lab compares two voices; production should use an original human performance recorded with clear release and session metadata.
- [Piper's own licensing guidance](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/LICENSING.md) makes clear that engine and voice weights have different rights, including restrictive training chains. No TTS model or output is bundled here. Local TTS is suitable for script timing tests only after checking each model card; it is unlikely to meet the expressive target without substantial direction and editing.
- AI music services and generic royalty-free collections were not adopted: generated output rights, sameness, and repeatability need per-provider review. A free download is not a redistribution grant. A named independent composer with a written work-for-hire or broad game sync/license grant is the strongest route once funds are available.

## Lab and implementation

Open `tools/audio_lab/` with a local HTTP server. It plays two scripted match arcs, individual cues, the unchanged existing hit, two CC0 voices, two CC0 crowd clips, and original synthesized draft music/stingers. The existing beach-sports loop is a third, live-switchable reference. It exposes four channel volumes, adaptive ducking, event trace, and profile switching. Audio and visual punctuation occur together. See `tools/audio_lab/README.md` for operation and limitations.

The live game sends semantic cues through its existing same-origin iframe route and mirror snapshot. The single audio context adds crowd and host buses, reuses the compressor, gates repeated calls, and lets music duck. The new DOM celebration treatment follows point importance without changing simulation or input code. Contact audio remains on its original path.

Chromium decode measurements from `tools/audio_lab/analyze.cjs` (48 kHz output; not listening judgements): the existing hit is 0.50 s, mono, peak 0.95 and RMS 0.060, with signal above −40 dB at 3 ms. The new cheer is 2.03 s, mono, peak 0.618 and RMS 0.119, with its first audible threshold at 123 ms; the applause is 4.01 s, mono, peak 0.939 but RMS only 0.028, with threshold at 71 ms. The cheer has a soft onset, so it should support a point rather than carry the exact impact. The two `ready` takes are 0.49 s stereo and 0.69 s mono respectively. These measurements expose loudness and timing differences but cannot establish voice charisma or crowd realism.

## Quality assessment and next work

Scores below are **design review estimates**, not listening-test or measured audio scores. No subjective audition was possible in this session. The aspiration is 9/10 against a demanding arcade standard; claiming it now would be misleading.

| Dimension | Weight | Current prototype estimate | Evidence / shortfall |
|---|---:|---:|---|
| Energy and excitement | 15% | 6/10 | Better event ladder; music drafts remain thin |
| Musical quality | 15% | 4/10 | Synth sketches and existing unrelated loop, no produced stems |
| Identity and originality | 10% | 5/10 | Direction coherent on paper, incomplete sonic palette |
| Commentary | 15% | 3/10 | Clear CC0 calls, limited vocabulary and emotion |
| Celebration | 15% | 6/10 | Point, long point, match point and victory differ |
| Crowd and atmosphere | 10% | 4/10 | Two short recordings; no convincing continuous crowd bed |
| Cohesion and mix | 10% | 5/10 | Separate buses and ducks; no calibrated loudness pass |
| Repeated-play enjoyment | 5% | 4/10 | Repetition and fatigue untested |
| Responsiveness/reliability | 5% | 6/10 | Event path preserved; physical TV untested |

Weighted estimate: **4.8/10**. This is a candid prototype rating, not a Nintendo comparison score. Component quality needs blind listening with children and adults, on both TV and headphones. Use 20-minute repeated-match sessions, note every phrase or cue that feels repetitive, and compare A/B profile preference and perceived contact timing. Measure audio event-to-output onset and AV skew on physical PC/TV hardware; inspect clipping at max channel settings. A headless test cannot establish any of these listening outcomes.

Priorities: **(1)** record and edit a distinctive host; **(2)** compose and mix synchronized original stems and outcome stingers; **(3)** expand crowd assets into several low/medium/high reactions with provenance; **(4)** run listening tests and adjust cooldowns/levels; **(5)** validate TV browser decoding, ownership, AV sync, and long-session memory. Do not promote the lab's oscillator mix or generic voice calls as final production quality.
