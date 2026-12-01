# Game audio

Motion Games uses one Web Audio context on the TV display. The phone sends the same gameplay input packets as before; audio events are produced by the TV simulation at contact/score/round resolution and travel only between the local same-origin game iframe and shell. There are no remote music services or downloaded sound packs.

- Home: upbeat arcade menu loop.
- Smash Tennis: bright, syncopated beach-club-inspired original instrumental, racket contact, bounce, net, swing, miss, point and match cues.
- Little Knights: original adventure/battle loop, swing, armour hit, metallic shield block, dodge, countdown, round and champion cues.
- Music and effects are separately adjustable from the TV audio controls; mute silences both. Preferences persist in the receiver browser where local storage is available.
- Browser autoplay rules may require pressing **Enable sound** on the TV remote once per display page. Phone motion or touch commands are not trusted browser activation. If automatic playback is denied, audio remains optional and gameplay continues. Audio is silenced while the display page is hidden. No sound or soundtrack is played on the phone.
- Effects are generated in memory using small deterministic noise/resonance buffers. Themes use a short look-ahead scheduler with a bounded voice budget and separate gain buses/compressor. No additional binary assets, pubspec entries or external dependency.
- The original compositions and effects are procedural; they are not sampled recordings. Tune the balance by ear on physical TV speakers before release.
- Test mode intentionally disables audio. Run `node --test tools/game_audio_test.mjs` and existing browser/Flutter tests. On hardware, verify audio unlock via remote, audible impact at actual contact, music switches without overlap, mute/music/effects toggles, disconnect/reconnect, and sound on both the normal TV browser and DashCast.
