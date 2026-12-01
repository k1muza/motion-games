# Asset provenance and redistribution

The application requires seven game GLBs and the MediaPipe Pose Landmarker Lite model. All eight are included in Git for reproducible builds and offline gameplay. See tools/local-assets.json for expected paths and SHA-256 checksums.

- **Smash Tennis:** exported from the supplied Unity package; redistribution permission was not established in the original authoring reports. Confirm the original asset license before publishing the derived GLBs or an APK containing them.
- **Little Knights:** the original project attributes the scene to LowPolyBoy's Character Fight on Sketchfab, with a reported CC BY license. The original attribution is retained in assets/display/games/fight/ASSET-CREDITS.md. Verify the exact source and license before distribution.
- **MediaPipe:** the pinned Lite model can be fetched from Google's published model URL with python tools/restore_assets.py --download-model; review upstream model terms before redistribution.
- **Three.js:** vendored runtime modules are accompanied by their MIT license in assets/display/vendor/three/LICENSE.

A fresh clone includes the required runtime assets. Keep repository access restricted and do not publish the models or APK publicly until redistribution rights are confirmed. Private repository access does not replace compliance with the original licences.

The local source paths in the manifest point to the retained tennis/assets, fight/public/assets and tennis/prototype model directories. These are optional recovery sources only. Run python tools/restore_assets.py --check to verify the bundled assets; the duplicate tennis/native directory is no longer needed.
