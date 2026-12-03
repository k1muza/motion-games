# Asset provenance and redistribution

The application requires nine game GLBs and the MediaPipe Pose Landmarker Lite model. All ten are included in Git for reproducible builds and offline gameplay. See tools/local-assets.json for expected paths and SHA-256 checksums.

- **Smash Tennis:** exported from the supplied Unity package; redistribution permission was not established in the original authoring reports. Confirm the original asset license before publishing the derived GLBs or an APK containing them.
- **Little Knights:** the original project attributes the scene to LowPolyBoy's Character Fight on Sketchfab, with a reported CC BY license. The original attribution is retained in assets/display/games/fight/ASSET-CREDITS.md. Verify the exact source and license before distribution.
- **MediaPipe:** the pinned Lite model can be fetched from Google's published model URL with python tools/restore_assets.py --download-model; review upstream model terms before redistribution.
- **Three.js:** vendored runtime modules are accompanied by their MIT license in assets/display/vendor/three/LICENSE.

A fresh clone includes the required runtime assets. Keep repository access restricted and do not publish the models or APK publicly until redistribution rights are confirmed. Private repository access does not replace compliance with the original licences.

The local source paths in the manifest point to the retained tennis/assets, fight/public/assets and tennis/prototype model directories. These are optional recovery sources only. Run python tools/restore_assets.py --check to verify the bundled assets; the duplicate tennis/native directory is no longer needed.

- **Home-screen art:** assets/images/ holds resized copies of the project's own artwork in design/ (background, logo, game cards and banners). The phone UI uses them directly, and the display server serves them to the TV at /images/.
- **Nunito font:** assets/display/fonts/Nunito.ttf (SIL Open Font License 1.1, licence in assets/display/fonts/OFL.txt), used by the phone's menu buttons and the TV shell.
- **Game sounds and music:** assets/display/sounds/ holds CC0 recordings from Kenney (kenney.nl) and OpenGameArt, plus a trimmed tennis hit under the Pixabay Content License (allowed inside an app, not as a standalone file). Sources are listed in assets/display/sounds/CREDITS.md.

## KayKit Brawl
Five unarmed KayKit Adventurers fighters (CC0), custom Sunstone Arena and local rendered character portraits. The home-screen card and banner are resized from the project artwork design/Kaykit Brawl_ Arena Showdown.png. See assets/display/games/brawl/KAYKIT-LICENSE.txt and assets/audio/CREDITS.md within the game directory for sampled audio and soundtrack attribution.

- **Sunset Strike:** the two imported bowling character GLBs derive from the supplied Body Mechanics Rigs Blender asset (Blend Swap blend 19110). Verify its exact redistribution licence and any attribution obligations before sharing the APK or publishing the repository. Rapier 3D is vendored with its Apache-2.0 licence. The home-screen card and banner are resized from the project artwork design/little-bowlers.png.
