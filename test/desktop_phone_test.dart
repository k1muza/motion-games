// Windows desktop with browser phone controllers: what the app tells the game page when a player uses
// a phone, how taps and held buttons reach it, swing feedback back to the phone, and Smash Tennis played
// here while a TV (a browser on the local server) shows Player 2's view.
import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:motion_games/desktop/catalog.dart';
import 'package:motion_games/desktop/desktop_controller.dart';
import 'package:motion_games/desktop/desktop_settings.dart';
import 'package:motion_games/desktop/platform/desktop_platform.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late FakeDesktopPlatform platform;
  late DesktopController c;
  final sockets = <WebSocket>[];

  setUp(() async {
    HttpOverrides.global = null;
    platform = FakeDesktopPlatform();
    c = DesktopController(platform: platform, store: SettingsStore(null), serverPort: 0);
    await c.start();
    platform.page({'type': 'hostReady'});
  });
  tearDown(() async {
    for (final s in sockets) {
      await s.close();
    }
    sockets.clear();
    c.dispose();
  });

  Future<void> until(bool Function() done) => Future.doWhile(() async {
        await Future<void>.delayed(const Duration(milliseconds: 10));
        return !done();
      }).timeout(const Duration(seconds: 3));

  /// Opens [url] (a LAN address) on loopback, as a phone or TV browser on the same server would.
  Future<(WebSocket, StreamIterator<dynamic>)> open(String url, String path) async {
    final u = Uri.parse(url);
    final origin = 'http://127.0.0.1:${u.port}';
    final ws = await WebSocket.connect('ws://127.0.0.1:${u.port}$path', headers: {'Origin': origin});
    sockets.add(ws);
    return (ws, StreamIterator<dynamic>(ws.map((m) => jsonDecode(m as String))));
  }

  Future<(WebSocket, StreamIterator<dynamic>)> phone(int player) async {
    await until(() => c.phoneUrl(player) != null);
    final u = Uri.parse(c.phoneUrl(player)!);
    final r = await open(c.phoneUrl(player)!, '/pad-stream?${u.query}');
    await until(() => c.phoneConnected(player));
    return r;
  }

  Future<Map<String, dynamic>> nextOf(StreamIterator<dynamic> r, String type) async {
    while (await r.moveNext().timeout(const Duration(seconds: 3))) {
      final m = r.current as Map<String, dynamic>;
      if (m['type'] == type) return m;
    }
    throw StateError('closed');
  }

  Iterable<Map<String, Object?>> posted(String type) => platform.posted.where((m) => m['type'] == type);

  test('choosing a phone starts the local server and shows a join address for that player', () async {
    expect(c.phoneUrl(1), isNull, reason: 'nothing listens until a phone controller is chosen');
    c.update((s) => s.setOpponent('fight', 'phone'));
    c.select(desktopGameById('fight'));
    await until(() => c.phoneUrl(1) != null);
    expect(c.phoneUrl(1), contains('/pad?k='));
    expect(c.phoneUrl(0), isNot(c.phoneUrl(1)));
    c.update((s) => s.setOpponent('fight', 'cpu'));
    await until(() => c.phoneUrl(1) == null);
  });

  test('home RESET also works before a match starts', () async {
    c.update((s) => s.p1Control = 'phone');
    final (ws, reader) = await phone(0);
    await nextOf(reader, 'state');
    final oldUrl = c.phoneUrl(0);
    expect(c.playing, isNull);
    platform.posted.clear();
    await c.resetSession();
    expect(c.playing, isNull);
    expect(c.phoneConnected(0), false);
    expect(c.phoneUrl(0), isNot(oldUrl));
    expect(posted('exitGame'), isNotEmpty);
    expect(c.settings.p1Control, 'phone');
    await ws.close();
  });

  test('RESET exits the match, releases the phone and generates a new QR', () async {
    c.update((s) => s.p1Control = 'phone');
    c.select(desktopGameById('fight'));
    final (ws, reader) = await phone(0);
    await nextOf(reader, 'state');
    final oldUrl = c.phoneUrl(0);
    await c.play();
    await c.resetSession();
    expect(c.playing, isNull);
    expect(c.phoneConnected(0), false);
    expect(c.phoneUrl(0), isNot(oldUrl));
    expect(c.settings.p1Control, 'phone');
    expect(await nextOf(reader, 'reset'), {'type': 'reset'});
    await ws.close();
    final (_, fresh) = await phone(0);
    await nextOf(fresh, 'state');
    expect(c.phoneConnected(0), true);
  });

  test('Little Knights with two phones: no camera, held buttons and taps reach the game, feedback returns', () async {
    c.update((s) {
      s.p1Control = 'phone';
      s.setOpponent('fight', 'phone');
    });
    c.select(desktopGameById('fight'));
    final (p1, r1) = await phone(0);
    final (p2, r2) = await phone(1);
    expect((await nextOf(r1, 'state'))['player'], 1);
    expect((await nextOf(r2, 'state'))['player'], 2);

    platform.posted.clear();
    await c.play(desktopGameById('fight'));
    final play = posted('play').single;
    expect(play['pads'], [true, true]);
    expect(play['calibrateMs'], 0);
    expect(posted('camera').where((m) => m['action'] == 'start'), isEmpty, reason: 'the webcam stays off');
    expect(posted('pad').map((m) => (m['player'], m['connected'])), containsAll([(0, true), (1, true)]));
    final playing = await nextOf(r2, 'state');
    expect(playing['playing'], true);
    expect(playing['inUse'], [true, true]);

    p2.add(jsonEncode({'type': 'input', 'move': 'advance', 'guard': false}));
    await until(() => posted('pad').any((m) => m['player'] == 1 && m['move'] == 'advance'));
    p1.add(jsonEncode({'type': 'action', 'action': 'attack', 'power': .8}));
    await until(() => posted('pad').any((m) => m['player'] == 0 && m['shot'] != null));
    final shot = posted('pad').lastWhere((m) => m['shot'] != null)['shot'] as Map;
    expect(shot['stroke'], 'auto');
    expect(shot['power'], .8);
    expect(shot['age'], 0);

    platform.page({'type': 'telemetry', 'data': {'player': 1, 'verdict': 'late'}});
    expect(await nextOf(r2, 'feedback'), {'type': 'feedback', 'verdict': 'late'});

    // Taps while paused are dropped.
    c.setPaused(true);
    final before = posted('pad').where((m) => m['shot'] != null).length;
    p2.add(jsonEncode({'type': 'action', 'action': 'attack'}));
    await Future<void>.delayed(const Duration(milliseconds: 100));
    expect(posted('pad').where((m) => m['shot'] != null).length, before);
  });

  test('Pro Bowling rejects stale phone advances and forwards a valid delivery identity unchanged', () async {
    c.update((s) {
      s.p1Control = 'phone';
      s.bowlingMode = 'pro';
    });
    c.select(desktopGameById('bowling'));
    final (p1, r1) = await phone(0);
    await nextOf(r1, 'state');
    platform.posted.clear();
    await c.play(desktopGameById('bowling'));

    platform.page({
      'type': 'bowlingState',
      'state': {
        'phase': 'result',
        'mode': 'pro',
        'player': 0,
        'matchEpoch': 77,
        'turnEpoch': 19,
        'epoch': 77019,
        'ready': false,
      },
    });
    Map<String, dynamic> state;
    do {
      state = await nextOf(r1, 'state');
    } while (state['bowlingPhase'] != 'result');
    expect(state['bowlingPhase'], 'result');
    expect(state['bowlingTurnEpoch'], 19);

    p1.add(jsonEncode({
      'type': 'action',
      'action': 'bowlAdvance',
      'matchEpoch': 77,
      'player': 0,
      'turnEpoch': 19,
      'controllerSlot': 0,
    }));
    p1.add(jsonEncode({
      'type': 'action',
      'action': 'bowlAdvance',
      'id': 101,
      'deliveryId': 101,
      'matchEpoch': 77,
      'player': 0,
      'turnEpoch': 18,
      'controllerSlot': 0,
    }));
    await Future<void>.delayed(const Duration(milliseconds: 100));
    expect(posted('pad').where((m) => m['advance'] != null), isEmpty,
        reason: 'missing or stale identity cannot be restamped as the current result');

    p1.add(jsonEncode({
      'type': 'action',
      'action': 'bowlAdvance',
      'id': 102,
      'deliveryId': 102,
      'matchEpoch': 77,
      'player': 0,
      'turnEpoch': 19,
      'controllerSlot': 0,
    }));
    await until(() => posted('pad').any((m) => m['advance'] != null));
    final packet = posted('pad').lastWhere((m) => m['advance'] != null);
    expect(packet['advance'], {
      'id': 102,
      'deliveryId': 102,
      'player': 0,
      'matchEpoch': 77,
      'turnEpoch': 19,
      'controllerSlot': 0,
      'source': 'phone',
    });
    expect(packet['bowlingContext'], {
      'phase': 'result',
      'mode': 'pro',
      'player': 0,
      'matchEpoch': 77,
      'turnEpoch': 19,
      'ready': false,
    });
  });

  test('Smash Tennis with a phone Player 2 and a TV: played here, the TV shows Player 2\'s view', () async {
    c.update((s) => s.setOpponent('tennis', 'phone'));
    c.select(desktopGameById('tennis'));
    final (p2, _) = await phone(1);
    final (_, tv) = await open(c.phoneUrl(1)!, '/stream');
    await until(() => c.tvReady);

    platform.posted.clear();
    await c.play(desktopGameById('tennis'));
    expect(c.mirrorPlaying, true);
    expect(c.castPlaying, false);
    final play = posted('play').single;
    expect(play['remote'], false, reason: 'the match runs on this computer');
    expect((play['options'] as Map)['mirror'], true);
    expect(play['pads'], [false, true]);
    expect(posted('camera').where((m) => m['action'] == 'start'), isNotEmpty, reason: 'Player 1 uses the webcam');
    expect(platform.fill, true);

    var selection = await nextOf(tv, 'game');
    while (selection['game'] == null) {
      selection = await nextOf(tv, 'game');
    }
    expect(selection['game'], 'tennis');
    expect(selection['view'], 'p2');
    platform.page({'type': 'mirror', 'data': {'t': 1.5, 'players': []}});
    final snapshot = await nextOf(tv, 'mirror');
    expect(snapshot['data'], {'t': 1.5, 'players': []});

    // Player 2 sees the TV picture late; their swing carries that delay as its age.
    p2.add(jsonEncode({'type': 'action', 'action': 'swing'}));
    await until(() => posted('pad').any((m) => m['shot'] != null));
    final age = ((posted('pad').lastWhere((m) => m['shot'] != null)['shot'] as Map)['age'] as int);
    expect(age, greaterThanOrEqualTo(DesktopController.mirrorDelayMs));

    platform.page({'type': 'paused', 'paused': true});
    expect((await nextOf(tv, 'pause'))['paused'], true);
    await c.exitGame();
    expect((await nextOf(tv, 'game'))['game'], isNull, reason: 'the TV returns to its waiting screen');
  });

  test("Player 2's TV view: the TV owns the audio once it runs, and losing the TV pauses the match", () async {
    c.update((s) => s.setOpponent('tennis', 'phone'));
    c.select(desktopGameById('tennis'));
    await phone(1);
    final (tvSocket, _) = await open(c.phoneUrl(1)!, '/stream');
    await until(() => c.tvReady);
    // The TV browser has not been allowed to play sound yet: this computer keeps the audio.
    tvSocket.add(jsonEncode({'type': 'audio', 'state': 'locked', 'muted': false}));
    await c.play(desktopGameById('tennis'));
    expect(posted('audioOwner').where((m) => m['tv'] == true), isEmpty);
    // Sound enabled on the TV: it becomes the only audio renderer.
    tvSocket.add(jsonEncode({'type': 'audio', 'state': 'running', 'muted': false}));
    await until(() => posted('audioOwner').isNotEmpty);
    expect(posted('audioOwner').last['tv'], true);

    // The TV goes away: audio comes back here and the match pauses, saying what to do.
    platform.posted.clear();
    await tvSocket.close();
    sockets.remove(tvSocket);
    await until(() => !c.tvReady);
    expect(posted('audioOwner').last['tv'], false);
    final pause = posted('pause').single;
    expect(pause['paused'], true);
    expect(pause['reason'], contains('Reconnect'));
    expect(c.mirrorPlaying, true, reason: 'still waiting for the TV');

    // Resume without the TV: an explicit switch to both players on this screen.
    platform.posted.clear();
    platform.page({'type': 'paused', 'paused': false});
    await until(() => !c.mirrorPlaying);
    final options = posted('options').single['options'] as Map;
    expect(options.containsKey('mirror'), false, reason: "Player 2's cue returns to this screen");
  });

  test('casting with a phone Player 1 and a computer Player 2: no webcam, phone input kept fresh on the TV', () async {
    c.update((s) => s.p1Control = 'phone');
    c.select(desktopGameById('tennis'));
    final (p1, _) = await phone(0);
    final (_, tv) = await open(c.phoneUrl(0)!, '/stream');
    await until(() => c.tvReady);

    platform.posted.clear();
    await c.play(desktopGameById('tennis'));
    expect(c.castPlaying, true);
    expect(c.p1Camera, false);
    expect(posted('camera').where((m) => m['action'] == 'start'), isEmpty, reason: 'the webcam stays off');
    expect(posted('camera').where((m) => m['action'] == 'stop'), isNotEmpty);
    expect(platform.visible, false, reason: 'no camera preview to show');
    expect(posted('play').single['pads'], [true, false]);

    // This app re-sends the phone's state while the host page is hidden.
    final before = posted('pad').length;
    await Future<void>.delayed(const Duration(milliseconds: 600));
    expect(posted('pad').length, greaterThan(before + 1));
    p1.add(jsonEncode({'type': 'action', 'action': 'swing'}));
    await until(() => posted('pad').any((m) => m['player'] == 0 && m['shot'] != null));

    // Minimising does not pause: the phones do not need this window.
    platform.emit(MinimizedChanged(true));
    await Future<void>.delayed(const Duration(milliseconds: 20));
    expect(c.paused, false);
    await c.exitGame();
    final after = posted('pad').length;
    await Future<void>.delayed(const Duration(milliseconds: 400));
    expect(posted('pad').length, after, reason: 'the beat stops with the game');
    expect(tv, isNotNull);
  });

  test('settings from before phone controllers keep their opponent', () {
    final s = DesktopSettings.fromJson({'fightCpu': false});
    expect(s.fightOpponent, 'keyboard');
    expect(s.p1Control, 'camera');
    final round = DesktopSettings.fromJson(jsonDecode(jsonEncode((s..setOpponent('fight', 'phone')).toJson())) as Map<String, dynamic>);
    expect(round.fightOpponent, 'phone');
    expect(round.fightCpu, false);
    s.setOpponent('tennis', 'keyboard');
    expect(s.tennisOpponent, 'cpu', reason: 'tennis has no keyboard Player 2');
  });
}
