# Smash Tennis audio: direction, what changed, and what still needs ears

Updated 3 December 2026 on `experiment/tennis-audio-lab`. This replaces the 2 December prototype assessment. **Nobody has listened to this pass yet.** It was built without audio playback, so every quality judgement below is still open. The measurements tell you about levels and timing, not about whether anything sounds good.

## Why the first prototype (2a4b599) was replaced

| Problem | Cause | Replacement |
|---|---|---|
| Music sounded cheap | The lab used Web Audio oscillator sketches. The game used one generic CC0 loop with unrelated jingles. | An original, fully arranged score with one motif per direction. It is rendered from sampled instruments and comes in 10 cues per direction, synchronised to the bar. |
| Cheers sounded dull | Two short mono clips (2 s and 4 s, RMS 0.028 on the applause). Every point played the same one. | 20 edited crowd files from human recordings: 8 ordinary-point takes, 4 exceptional-rally takes, a layered match ovation, ooh, gasp and aww reactions, and a looping murmur bed. Takes are chosen at random and never repeat back to back. |
| Robotic host | Kenney's generic "ready", "go" and "congratulations" calls, used because they were free. | One human voice actor (CC BY 4.0) with four lines, each tied to a specific situation. The Kenney calls were removed. |
| Text cards covered the court | Large central typography and confetti. | Edge glows, scoreboard pops, a match-point chip, small sparks that move sideways from the HUD, and side-edge confetti on victory. Nothing is drawn over the court, ball or players. Under reduced motion, particles are off and the edges fade without animating. |
| No mix hierarchy | Brief ducks only. No loudness relationship between moments. | Dedicated buses, a dip in the music on every contact, a 1 kHz notch in the rally music where the hit sits, decisive silences before payoffs, and a measured loudness ladder. |

## The two directions

Both use the same engine, events and crowd. The music and the host treatment differ.

**Beach Club (default; matches the existing "BEACH CLUB" court branding).** F major, 124 BPM, light swing. The motif is "pok-pok-POONG", a bouncing three-note figure (F5 F5 C6, answered by A5 C6 D6 C6) played on steel drum and marimba. Under it are ukulele, finger bass, congas and maracas, with brass for the payoffs. The host is dry and close, like a club umpire. It is warm and playful, and it is the softer option for young children.

**Center Court Live.** B♭ major, 116 BPM. The motif is a broadcast fanfare: B♭–F, a triplet run D–E♭–F, then a leap up to B♭. It is played on brass, with a power kit, slap bass, funk guitar, clav, strings and timpani. Match point switches to tremolo strings. The host is the same voice through a stadium PA reverb. The crowd sits higher in the mix and also cheers CPU points. This direction is bigger and more like an event.

Each direction has these cues:

- loops: setup (8 bars), rally (16 bars), match point (4 bars)
- stingers: point, great, victory, consolation, rematch, nice, miss

The motif appears in every cue: complete in setup and victory, fragmented in rally, augmented over a pedal at match point, and in a minor-tinged form for consolation.

## Event ladder (as implemented in `assets/display/tennis-audio.js`)

1. **Setup.** The setup loop fades in over the crowd murmur. A rematch plays its own stinger first.
2. **Serve.** The murmur hushes and the rally loop starts on the next bar line.
3. **Contact.** The existing hit recording plays immediately, as before. The music dips for about 150 ms, more for a powerful hit.
4. **6-hit and 10-hit rally.** At 6 hits the crowd gives an "ooh". At 10 it gasps. The host says nothing.
5. **Ordinary point.** A 0.12 s silence, then one of 8 applause takes and the point stinger. In solo play a CPU point gets no stinger (the crowd only cheers it in Center Court Live).
6. **Exceptional rally (6+ hits for Beach Club, 5+ for Center Court Live).** A 0.38 s silence, then a cheer with whistles and the great stinger.
7. **Match point.** The music switches to the match-point loop. The host says "Match point" once per player per match.
8. **Victory.** The loop stops for a 0.5 s silence. Then the victory stinger plays with the full ovation. Three bars later the host speaks:
   - "You win!" when a solo human wins;
   - "Congratulations!" in local or versus play;
   - nothing in demo mode.
   When the CPU beats the child, the consolation stinger, polite applause and "Try again!" play instead. Nothing mocks the child.

The mirrored Player 2 TV view replays the same cues and the same visual treatment. Its edges are flipped to match its camera.

## Measured mix (not a listening result)

The figures below come from `tools/audio_lab/compose/mixcheck.py`. It sums the shipped files at the in-game gains.

| | Beach Club | Center Court Live |
|---|---|---|
| Rally music (steady) | −30.2 | −30.5 |
| Ordinary point (peak momentary loudness, LUFS-style) | −24.9 | −23.4 |
| Exceptional rally | −19.3 | −17.6 |
| Victory | −14.5 | −13.4 |
| Hit over ducked music in a 30 ms window (median / worst) | 23.4 / 13.2 dB | 25.2 / 13.3 dB |
| Host over ducked ovation | 8.7 dB | 6.9 dB |

The ladder rises about 5 dB per step, so the three moments should differ clearly in level. Whether they also differ in character, and whether the music sounds cheap, can only be settled by listening.

## Playtest protocol (needed before choosing a direction)

1. On the actual TV speakers, run the lab's blind A/B: three pairs per person, with both children and adults. Export the votes.
2. Play two complete matches per direction in the real game. Note any cue that sounds tiring, repetitive, too loud or too quiet. Pay particular attention to the rally loop after 10 minutes and the 8 point applause takes.
3. Confirm that the hit still feels exactly on contact, and that the match-point and victory silences feel intentional rather than broken.
4. Listen to the murmur bed for intelligible French words (not yet checked).
5. Check that the host's lines fit the situation and that "Try again!" feels kind to a child who has just lost.

## Remaining gaps

- **No listening has been done.** That includes the rendered score: SoundFont instruments can sound "General MIDI". If they do, keep the composition (`scores.py`) and re-render it with a better sample library, or record it with players.
- **Host vocabulary is four lines.** The next investment is a commissioned actor recording 30–50 tennis-specific lines (comebacks, long rallies, deuce-like moments, named players) with two or three takes each.
- **CC BY attribution** for the voice is in `CREDITS.md`. It should also appear on a visible credits screen before a public release.
- **GeneralUser GS provenance caveat** (see the asset register).
- Decoded audio is large: one direction decodes to about 86 MB (Beach Club) or 89 MB (Center Court Live) of 32-bit PCM at 48 kHz. The murmur bed and rally loop account for about a third of that. This is fine on a PC but untested on low-memory TV browsers. If it is a problem, make the murmur mono and shorter, and decode the stingers on demand.
- Physical TV and Chromecast latency, and A/V sync, have not been measured.

## References kept from the first pass

- [Nintendo's Switch Sports developer interview](https://www.nintendo.com/us/whatsnew/ask-the-developer-vol-5-nintendo-switch-sports-part-3/) on keeping match music under contact sounds.
- [The Wwise documentation's definition of stingers](https://www.audiokinetic.com/download/documents/Wwise_Fundamental_Approach_en.pdf#page=43).

No Nintendo audio or melodies were used or imitated.

Asset rights: [`ASSET_REGISTER.md`](ASSET_REGISTER.md). Lab operation and rebuilding: [`tools/audio_lab/README.md`](../../tools/audio_lab/README.md).
