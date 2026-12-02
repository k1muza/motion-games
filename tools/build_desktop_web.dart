// Builds the Windows desktop game-host runtime into OUT (default build/desktop_web/desktop):
//   - compiles desktop_web/bridge/motion_bridge.dart (shared Dart recognizers) to JavaScript,
//   - copies the host page, pose worker and vendored MediaPipe runtime,
//   - copies the pose model shared with Android.
// The Windows CMake build runs this and installs OUT as flutter_assets/assets/display/desktop,
// so the host page shares an origin with the existing games. Pass --stage-display to also copy
// assets/display (and assets/images) next to it for browser testing.
import 'dart:io';

Future<void> main(List<String> args) async {
  final stage = args.contains('--stage-display');
  final positional = args.where((a) => !a.startsWith('--')).toList();
  final root = File.fromUri(Platform.script).parent.parent;
  String p(String rel) => '${root.path}${Platform.pathSeparator}${rel.replaceAll('/', Platform.pathSeparator)}';
  final out = Directory(positional.isEmpty ? p(stage ? 'build/desktop_stage/desktop' : 'build/desktop_web/desktop') : positional.first);
  out.createSync(recursive: true);

  void copy(String from, String to) {
    final src = File(from), dest = File('${out.path}/$to');
    dest.parent.createSync(recursive: true);
    if (dest.existsSync() && dest.lengthSync() == src.lengthSync() && !dest.lastModifiedSync().isBefore(src.lastModifiedSync())) return;
    src.copySync(dest.path);
  }

  final bridge = File('${out.path}/motion_bridge.js');
  final sources = [
    File(p('desktop_web/bridge/motion_bridge.dart')),
    ...Directory(p('lib/motion')).listSync().whereType<File>(),
    File(p('lib/pose_engine.dart')),
    File(p('lib/guard_engine.dart')),
  ];
  final newest = sources.map((f) => f.lastModifiedSync()).reduce((a, b) => a.isAfter(b) ? a : b);
  if (!bridge.existsSync() || bridge.lastModifiedSync().isBefore(newest)) {
    final dart = Platform.resolvedExecutable;
    final r = await Process.run(dart, ['compile', 'js', '-O2', '--no-source-maps', '-o', bridge.path, p('desktop_web/bridge/motion_bridge.dart')],
        workingDirectory: root.path, runInShell: false);
    stdout.write(r.stdout);
    stderr.write(r.stderr);
    if (r.exitCode != 0) {
      stderr.writeln('Failed to compile the motion bridge.');
      exit(r.exitCode);
    }
    for (final extra in ['${bridge.path}.deps', '${bridge.path}.map']) {
      final f = File(extra);
      if (f.existsSync()) f.deleteSync();
    }
  }
  for (final name in ['play.html', 'host.js', 'pose_worker.js', 'pose_pipeline.js']) {
    copy(p('desktop_web/$name'), name);
  }
  // Staged as .js: WebView2 folder mapping and simple servers do not send a JavaScript MIME type for .cjs,
  // and importScripts rejects other types.
  copy(p('desktop_web/vendor/mediapipe/vision_bundle.cjs'), 'vendor/mediapipe/vision_bundle.js');
  for (final name in ['wasm/vision_wasm_internal.js', 'wasm/vision_wasm_internal.wasm']) {
    copy(p('desktop_web/vendor/mediapipe/$name'), 'vendor/mediapipe/$name');
  }
  copy(p('android/app/src/main/assets/pose_landmarker_lite.task'), 'pose_landmarker_lite.task');

  if (stage) {
    final site = out.parent;
    for (final (from, to) in [(p('assets/display'), ''), (p('assets/images'), 'images/')]) {
      final dir = Directory(from);
      for (final f in dir.listSync(recursive: true).whereType<File>()) {
        final rel = f.path.substring(dir.path.length + 1).replaceAll(Platform.pathSeparator, '/');
        final dest = File('${site.path}/$to$rel');
        if (dest.existsSync() && dest.lengthSync() == f.lengthSync() && !dest.lastModifiedSync().isBefore(f.lastModifiedSync())) continue;
        dest.parent.createSync(recursive: true);
        f.copySync(dest.path);
      }
    }
  }
  stdout.writeln('Desktop game host built at ${out.path}');
}
