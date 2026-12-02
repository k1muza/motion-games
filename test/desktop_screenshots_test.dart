// Renders the desktop UI at representative window sizes with the real fonts and artwork, for
// visual review. Skipped unless SCREENSHOTS=1:
//   SCREENSHOTS=1 flutter test test/desktop_screenshots_test.dart
// Output: build/screenshots/*.png. The native game view is drawn as a placeholder.
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:motion_games/desktop/catalog.dart';
import 'package:motion_games/desktop/desktop_app.dart';
import 'package:motion_games/desktop/desktop_controller.dart';
import 'package:motion_games/desktop/desktop_settings.dart';
import 'package:motion_games/desktop/platform/desktop_platform.dart';

final enabled = Platform.environment['SCREENSHOTS'] == '1';

Future<void> loadFonts() async {
  final nunito = FontLoader('Nunito')..addFont(rootBundle.load('assets/display/fonts/Nunito.ttf'));
  await nunito.load();
  final root = Platform.environment['FLUTTER_ROOT'] ?? '${Platform.environment['USERPROFILE']}\\flutter';
  final icons = File('$root/bin/cache/artifacts/material_fonts/MaterialIcons-Regular.otf');
  if (icons.existsSync()) {
    final loader = FontLoader('MaterialIcons')..addFont(Future.value(ByteData.sublistView(icons.readAsBytesSync())));
    await loader.load();
  }
}

void main() {
  setUpAll(() async {
    if (enabled) await loadFonts();
  });

  const cases = <(String, Size, double, Section, String)>[
    ('library_1280x720_150pct', Size(1280, 720), 1.5, Section.games, 'fight'),
    ('library_1366x768_100pct', Size(1366, 768), 1, Section.games, 'brawl'),
    ('library_1920x1080_100pct', Size(1920, 1080), 1, Section.games, 'fight'),
    ('library_1536x864_125pct', Size(1536, 864), 1.25, Section.games, 'tennis'),
    ('library_2560x1440_150pct', Size(1706, 960), 1.5, Section.games, 'brawl'),
    ('library_960x600_min', Size(960, 600), 1, Section.games, 'fight'),
    ('camera_1280x720_150pct', Size(1280, 720), 1.5, Section.camera, 'fight'),
    ('camera_1920x1080_100pct', Size(1920, 1080), 1, Section.camera, 'fight'),
    ('settings_1280x720_150pct', Size(1280, 720), 1.5, Section.settings, 'fight'),
    ('settings_1920x1080_100pct', Size(1920, 1080), 1, Section.settings, 'fight'),
    ('diagnostics_1920x1080_100pct', Size(1920, 1080), 1, Section.diagnostics, 'fight'),
    // Both players on phones: QR join codes in the session panel.
    ('library_phones_1280x720_150pct', Size(1280, 720), 1.5, Section.games, 'tennis'),
    ('library_phones_960x600_min', Size(960, 600), 1, Section.games, 'brawl'),
  ];

  for (final (name, size, dpr, section, game) in cases) {
    testWidgets('screenshot $name', (tester) async {
      tester.view.physicalSize = size * dpr;
      tester.view.devicePixelRatio = dpr;
      addTearDown(tester.view.reset);
      final platform = FakeDesktopPlatform()
        ..fakeDisplays = const [
          DisplayInfo(device: r'\\.\DISPLAY1', name: '', index: 1, connection: 'internal', primary: true, current: true, x: 0, y: 0, width: 1920, height: 1080, scale: 1.5),
          DisplayInfo(device: r'\\.\DISPLAY2', name: 'LG TV SSCR2', index: 2, connection: 'hdmi', primary: false, current: false, x: 1920, y: 0, width: 3840, height: 2160, scale: 2),
        ];
      final phones = name.contains('phones');
      final c = DesktopController(platform: platform, store: SettingsStore(null), serverPort: 0)
        ..settings.developer = section == Section.diagnostics;
      if (phones) {
        c.settings
          ..p1Control = 'phone'
          ..setOpponent(game, 'phone');
      }
      c.select(desktopGameById(game));
      await c.start();
      final key = GlobalKey();
      await tester.pumpWidget(RepaintBoundary(key: key, child: DesktopApp(controller: c, initialSection: section)));
      platform.page({'type': 'hostReady'});
      platform.page({'type': 'model', 'state': 'ready', 'delegate': 'GPU'});
      if (section != Section.games) {
        platform.page({'type': 'devices', 'devices': [{'id': 'a', 'label': 'Integrated Webcam'}, {'id': 'b', 'label': 'Logitech C920'}]});
        platform.page({'type': 'camera', 'state': 'running', 'id': 'a', 'label': 'Integrated Webcam', 'width': 640, 'height': 480});
        platform.page({'type': 'status', 'tracked': true, 'calibrated': true, 'progress': 1, 'guard': true, 'move': 'neutral', 'moveReason': 'Neutral — return here to stop',
          'moveSignal': .04, 'moveEntry': .16, 'wristSpeed': 1.4, 'threshold': 2.4, 'decision': 'Below movement threshold', 'guardDecision': 'Shield raised',
          'visibility': {'0': .99, '11': .99, '12': .99, '13': .95, '14': .97, '15': .91, '16': .64, '23': .3, '24': .28}});
        for (final k in ['attack', 'attack', 'shield', 'advance', 'retreat', 'attack', 'blocked']) {
          platform.page({'type': 'event', 'kind': k, 'power': .7, 'detectMs': 58});
        }
        for (var i = 0; i < 40; i++) {
          platform.page({
            'type': 'perf',
            'pose': {'poseFps': 28 + (i % 5) * .4, 'inferMs': 28.5, 'inferP95': 33.0, 'recognitionMs': .21, 'maxGapMs': 61, 'delegate': 'GPU', 'pipeline': 'sync', 'width': 640, 'height': 480},
            'render': {'fps': 31 + (i % 3) * .5, 'longFrames': 26, 'worstMs': 49},
            'latency': {'deliverMs': 29.8, 'attackMs': 81.5, 'heapMb': 24},
          });
        }
      }
      await tester.pump(const Duration(milliseconds: 600));
      await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 800)));
      await tester.pump(const Duration(milliseconds: 600));
      await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 300)));
      await tester.pump();
      expect(tester.takeException(), isNull);
      await tester.runAsync(() async {
        final boundary = key.currentContext!.findRenderObject()! as RenderRepaintBoundary;
        final image = await boundary.toImage(pixelRatio: dpr);
        final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
        final out = File('build/screenshots/$name.png')..createSync(recursive: true);
        out.writeAsBytesSync(bytes!.buffer.asUint8List());
      });
      await tester.pumpWidget(const SizedBox());
      c.dispose();
    }, skip: !enabled);
  }
}
