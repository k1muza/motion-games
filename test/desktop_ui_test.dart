import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:motion_games/desktop/catalog.dart';
import 'package:motion_games/desktop/desktop_app.dart';
import 'package:motion_games/desktop/desktop_controller.dart';
import 'package:motion_games/desktop/desktop_settings.dart';
import 'package:motion_games/desktop/platform/desktop_platform.dart';

/// Logical window sizes for common Windows setups: physical resolution / display scaling.
const sizes = <String, Size>{
  '1280x720 @100%': Size(1280, 720),
  '1366x768 @100%': Size(1366, 768),
  '1920x1080 @100%': Size(1920, 1080),
  '1920x1080 @125%': Size(1536, 864),
  '1920x1080 @150%': Size(1280, 720),
  '2560x1440 @100%': Size(2560, 1440),
  '2560x1440 @150%': Size(1706.67, 960),
  '3840x2160 TV @200%': Size(1920, 1080),
  'minimum window 960x600': Size(960, 600),
};

Future<(DesktopController, FakeDesktopPlatform)> pumpApp(WidgetTester tester, Size size, {Section section = Section.games, double dpr = 1.5}) async {
  tester.view.physicalSize = size * dpr;
  tester.view.devicePixelRatio = dpr;
  addTearDown(tester.view.reset);
  final platform = FakeDesktopPlatform();
  final c = DesktopController(platform: platform, store: SettingsStore(null));
  await c.start();
  await tester.pumpWidget(DesktopApp(controller: c, initialSection: section));
  platform.page({'type': 'hostReady'});
  platform.page({'type': 'model', 'state': 'ready', 'delegate': 'GPU'});
  await tester.pump(const Duration(milliseconds: 600));
  return (c, platform);
}

void main() {
  testWidgets('game setup offers Cast to TV, with the same controls as Settings', (tester) async {
    final (c, _) = await pumpApp(tester, const Size(1280, 720));
    expect(find.text('No TV connected'), findsOneWidget);
    await tester.tap(find.text('Cast to TV'));
    await tester.pumpAndSettle();
    expect(find.text('Cast to a TV (Google Cast)'.toUpperCase()), findsWidgets);
    expect(find.text('Find Cast devices'), findsOneWidget);
    expect(tester.takeException(), isNull);
    await tester.tap(find.text('Done'));
    await tester.pumpAndSettle();
    expect(find.text('Find Cast devices'), findsNothing);
    await tester.pumpWidget(const SizedBox());
    c.dispose();
  });

  for (final entry in sizes.entries) {
    testWidgets('library lays out without overflow at ${entry.key}', (tester) async {
      final (c, _) = await pumpApp(tester, entry.value);
      expect(tester.takeException(), isNull);
      for (final g in desktopGames) {
        expect(find.bySemanticsLabel(g.title), findsWidgets);
      }
      expect(find.text('Play'), findsOneWidget);
      // Every game's session panel fits too.
      for (final g in desktopGames) {
        c.select(g);
        await tester.pump(const Duration(milliseconds: 400));
        expect(tester.takeException(), isNull, reason: g.id);
      }
      await tester.pumpWidget(const SizedBox());
      c.dispose();
    });

    for (final section in [Section.camera, Section.settings]) {
      testWidgets('${section.name} page lays out at ${entry.key}', (tester) async {
        final (c, _) = await pumpApp(tester, entry.value, section: section);
        expect(tester.takeException(), isNull);
        await tester.pumpWidget(const SizedBox());
        c.dispose();
      });
    }
  }

  testWidgets('diagnostics page lays out with live data', (tester) async {
    final platform = FakeDesktopPlatform();
    final c = DesktopController(platform: platform, store: SettingsStore(null))..settings.developer = true;
    await c.start();
    tester.view.physicalSize = const Size(1920, 1080);
    tester.view.devicePixelRatio = 1.5;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(DesktopApp(controller: c, initialSection: Section.diagnostics));
    for (var i = 0; i < 5; i++) {
      platform.page({
        'type': 'perf',
        'pose': {'poseFps': 29.5, 'inferMs': 28.0, 'inferP95': 33.0, 'recognitionMs': .2, 'maxGapMs': 60, 'delegate': 'GPU', 'pipeline': 'sync', 'width': 640, 'height': 480},
        'render': {'fps': 31.0, 'longFrames': 20, 'worstMs': 48},
        'latency': {'deliverMs': 29.0, 'attackMs': 81.0, 'heapMb': 25},
      });
    }
    platform.page({'type': 'status', 'tracked': true, 'calibrated': true, 'wristSpeed': 1.2, 'threshold': 2.4, 'move': 'advance', 'moveSignal': .2, 'moveEntry': .16, 'moveReason': 'Advancing', 'visibility': {'0': .99, '11': .98}});
    platform.page({'type': 'event', 'kind': 'attack', 'power': .7, 'detectMs': 60});
    await tester.pump(const Duration(milliseconds: 500));
    expect(tester.takeException(), isNull);
    expect(find.text('Diagnostics'), findsWidgets);
    expect(find.text('Copy report'), findsOneWidget);
    expect(c.counts.attacks, 1);
    await tester.pumpWidget(const SizedBox());
    c.dispose();
  });

  testWidgets('Sunset Strike is in the library and Play sends its bowlers, mode and length', (tester) async {
    final (c, platform) = await pumpApp(tester, const Size(1280, 720));
    expect(desktopGames.map((g) => g.id), contains('bowling'));
    c.select(desktopGameById('bowling'));
    await tester.pump();
    expect(find.text('BOWLERS'), findsOneWidget);
    expect(find.text('PLAYER 2'), findsNothing, reason: 'bowlers take turns; there is no opponent');
    expect(find.text('10 frames'), findsOneWidget);
    expect(find.text('Jemima'), findsOneWidget);
    c.update((s) => s
      ..bowlingPlayers = 3
      ..bowlingMode = 'pro'
      ..bowlingFrames = 10
      ..bowlingCharacter = 'jemima'
      ..rightHand = false);
    await tester.pump();
    expect(tester.takeException(), isNull);
    await tester.tap(find.text('Play'));
    await tester.pump(const Duration(milliseconds: 300));
    final play = platform.posted.lastWhere((m) => m['type'] == 'play');
    expect(play['game'], 'bowling');
    expect(play['pads'], [false, false]);
    expect(play['options'], {
      'players': 3,
      'frames': 10,
      'modes': ['pro', 'pro', 'pro'],
      'characters': ['jemima', 'muku', 'jemima'],
      'hand': 'left',
    });
    expect((play['settings'] as Map)['game'], 'bowling');
    expect(platform.posted.any((m) => m['type'] == 'camera' && m['action'] == 'start'), true);
    final saved = DesktopSettings.fromJson(c.settings.toJson());
    expect([saved.lastGame, saved.bowlingPlayers, saved.bowlingMode, saved.bowlingFrames, saved.bowlingCharacter],
        ['bowling', 3, 'pro', 10, 'jemima']);
    platform.page({'type': 'exit'});
    await tester.pump(const Duration(milliseconds: 300));
    await tester.pumpWidget(const SizedBox());
    c.dispose();
  });

  testWidgets('Play sends the game, options and motion profile, and fills the window', (tester) async {
    final (c, platform) = await pumpApp(tester, const Size(1280, 720));
    c.select(desktopGameById('fight'));
    c.update((s) => s.fightCpu = false);
    await tester.pump();
    await tester.tap(find.text('Play'));
    await tester.pump(const Duration(milliseconds: 300));
    final play = platform.posted.lastWhere((m) => m['type'] == 'play');
    expect(play['game'], 'fight');
    // Casting is opt-in: without it the game plays on this computer and no TV server exists.
    expect(play['remote'], false);
    expect(c.cast, isNull);
    expect(c.castPlaying, false);
    expect((play['options'] as Map)['cpu'], false);
    expect((play['settings'] as Map)['movementControl'], 'relative');
    expect(platform.posted.any((m) => m['type'] == 'camera' && m['action'] == 'start'), true);
    expect(platform.fill, true);
    expect(platform.fullscreen, true);
    // The page's pause menu asks to exit: back to the library, camera off, window restored.
    platform.page({'type': 'exit'});
    await tester.pump(const Duration(milliseconds: 300));
    expect(c.playing, isNull);
    expect(platform.visible, false);
    expect(platform.fullscreen, false);
    expect(platform.posted.last['type'], 'view');
    expect(platform.posted.any((m) => m['type'] == 'camera' && m['action'] == 'stop'), true);
    await tester.pumpWidget(const SizedBox());
    c.dispose();
  });

  testWidgets('a game on another display opens the game window and keeps controls here', (tester) async {
    final (c, platform) = await pumpApp(tester, const Size(1280, 720));
    platform.fakeDisplays = const [
      DisplayInfo(device: r'\\.\DISPLAY1', name: '', index: 1, connection: 'internal', primary: true, current: true, x: 0, y: 0, width: 1920, height: 1080, scale: 1.5),
      DisplayInfo(device: r'\\.\DISPLAY2', name: 'LG TV', index: 2, connection: 'hdmi', primary: false, current: false, x: 1920, y: 0, width: 3840, height: 2160, scale: 2),
    ];
    c.update((s) => s.gameDisplay = r'\\.\DISPLAY2');
    await c.play();
    await tester.pump(const Duration(milliseconds: 300));
    expect(platform.gameWindow, true);
    expect(platform.fullscreen, false);
    expect(find.text('Playing on LG TV'), findsOneWidget);
    await tester.tap(find.text('Pause'));
    await tester.pump();
    expect(platform.posted.last, {'type': 'pause', 'paused': true});
    // Closing the game window (Alt+F4 on the TV) ends the session.
    platform.emit(GameWindowClosed());
    await tester.pump(const Duration(milliseconds: 300));
    expect(c.playing, isNull);
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox());
    c.dispose();
  });

  testWidgets('camera errors and a missing WebView2 runtime are explained', (tester) async {
    final (c, platform) = await pumpApp(tester, const Size(1280, 720), section: Section.camera);
    platform.page({'type': 'camera', 'state': 'error', 'code': 'denied', 'message': 'Camera access is blocked.'});
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('Camera access is blocked.'), findsWidgets);
    expect(find.text('Try again'), findsOneWidget);
    c.engine = EngineState.failed;
    c.engineErrorCode = 'runtime_missing';
    c.notifyListeners();
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('Get WebView2'), findsOneWidget);
    expect(find.text('One more thing to install'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    c.dispose();
  });

  test('settings survive a round trip and reject invalid values', () {
    final s = DesktopSettings()
      ..swingSensitivity = 1.2
      ..graphics = GraphicsQuality.low
      ..gameDisplay = r'\\.\DISPLAY2';
    final back = DesktopSettings.fromJson(s.toJson());
    expect(back.swingSensitivity, 1.2);
    expect(back.graphics, GraphicsQuality.low);
    expect(back.gameDisplay, r'\\.\DISPLAY2');
    final bad = DesktopSettings.fromJson({'swingSensitivity': 99, 'pipeline': 'gpu', 'lastGame': 'chess', 'rightHand': 'yes'});
    expect(bad.swingSensitivity, 1.4);
    expect(bad.pipeline, 'sync');
    expect(bad.lastGame, 'fight');
    expect(bad.rightHand, true);
  });

  testWidgets('keyboard: ] switches game, F11 toggles full screen', (tester) async {
    final (c, platform) = await pumpApp(tester, const Size(1536, 864));
    final first = c.selected;
    await tester.sendKeyEvent(LogicalKeyboardKey.bracketRight);
    await tester.pump(const Duration(milliseconds: 300));
    expect(c.selected, isNot(first));
    await tester.sendKeyEvent(LogicalKeyboardKey.f11);
    await tester.pump();
    expect(platform.fullscreen, true);
    await tester.pumpWidget(const SizedBox());
    c.dispose();
  });
}
