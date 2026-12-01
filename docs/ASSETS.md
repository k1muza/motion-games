# Asset provenance and redistribution

The application requires seven game GLBs and the MediaPipe Pose Landmarker Lite model. All eight are installed in the local development copy but excluded from Git. See tools/local-assets.json for expected paths and SHA-256 checksums.

- **Smash Tennis:** exported from the supplied Unity package; redistribution permission was not established in the original authoring reports. Confirm the original asset license before publishing the derived GLBs or an APK containing them.
- **Little Knights:** the original project attributes the scene to LowPolyBoy's Character Fight on Sketchfab, with a reported CC BY license. The original attribution is retained in assets/display/games/fight/ASSET-CREDITS.md. Verify the exact source and license before distribution.
- **MediaPipe:** the pinned Lite model can be fetched from Google's published model URL with python tools/restore_assets.py --download-model; review upstream model terms before redistribution.
- **Three.js:** vendored runtime modules are accompanied by their MIT license in assets/display/vendor/three/LICENSE.

A fresh clone is a source repository, not a complete playable build until the required runtime assets have been restored. Do not force-add excluded assets or publish the APK until redistribution rights are confirmed.

The local source paths in the manifest point to the retained tennis/assets, fight/public/assets and tennis/prototype model directories. Run python tools/restore_assets.py --projects-root .. from Motion Games; the duplicate tennis/native directory is no longer needed.
