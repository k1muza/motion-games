# Game audio

Motion Games uses one Web Audio context on the TV display. The phone sends the same gameplay input packets as before; audio events are produced by the TV simulation at contact/score/round resolution and travel only between the local same-origin game iframe and shell. Nothing is fetched from the internet at runtime: all sound files are bundled in the app and served by the phone.

- Home: original procedural arcade menu loop.
- Smash Tennis: recorded CC0 beach-sports loop; recorded racket hit (Pixabay licence), bounce, net and steel-drum point/great/win/miss jingles. Swings themselves are silent; only racket contact makes a sound.
- Little Knights: recorded CC0 battle loop; recorded sword swings, armour hits, metal shield clashes, cloth dodges and pizzicato round/champion/draw jingles; procedural countdown and GO.
- Sources and licences (CC0, plus one Pixabay Content License file) are listed in assets/display/sounds/CREDITS.md. Kenney's packs are from kenney.nl, the rest from OpenGameArt.
- Recordings load in the background when the audio context starts. Until a file has loaded, or if the browser cannot decode it (for example OGG on old Safari), the original procedural sound for that event plays instead, so audio never goes silent. Leading silence is skipped and loudness is levelled at load time, so files can be swapped without editing them. Only the current game's music loop is kept decoded, to limit memory on TVs.
- Music and effects are separately adjustable from the TV audio controls; mute silences both. Preferences persist in the receiver browser where local storage is available.
- Browser autoplay rules require a click or key press on the display page (or pressing **Enable sound** on the TV remote) once per page. Phone motion or touch commands are not trusted browser activation. If playback is denied, audio stays optional and gameplay continues. Audio is silenced while the display page is hidden. No sound or soundtrack is played on the phone.
- To change a sound, replace the file in assets/display/sounds/ (or edit `recordings`/`tracks` in assets/display/audio.js) and keep CREDITS.md current. Use only CC0 or similarly unrestricted files (for example the Pixabay Content License), or add the required attribution.
- Test mode intentionally disables audio. Run `node --test tools/game_audio_test.mjs` and the existing browser/Flutter tests. On hardware, verify audio unlock, audible impact at actual contact, music switches without overlap, mute/music/effects toggles, disconnect/reconnect, and sound on both the normal TV browser and DashCast.
