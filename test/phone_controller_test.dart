// Browser phone controllers (lib/pad_hub.dart through DisplayServer), Player 2 relay to a Cast TV, and
// the Player 2 view of Smash Tennis (`view` on the game selection plus `mirror` snapshots).
import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:motion_games/display_server.dart';
import 'package:motion_games/pad_hub.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('phone controller over the local server', () {
    late DisplayServer server;
    late PadHub hub;
    late String base;
    final inputs = <int>[];
    final actions = <PadAction>[];

    setUp(() async {
      HttpOverrides.global = null;
      hub = PadHub(staleAfter: const Duration(milliseconds: 300))
        ..onInput = inputs.add
        ..onAction = actions.add;
      server = DisplayServer()..pads = hub;
      await server.start(port: 0);
      base = 'http://127.0.0.1:${Uri.parse(server.url!).port}';
      inputs.clear();
      actions.clear();
    });
    tearDown(() async {
      hub.dispose();
      await server.stop();
    });

    Future<(WebSocket, StreamIterator<dynamic>)> join(
      int player, {
      String? origin,
    }) async {
      final ws = await WebSocket.connect(
        '${base.replaceFirst('http', 'ws')}/pad-stream?k=${hub.slots[player].token}',
        headers: {'Origin': origin ?? base},
      );
      return (ws, StreamIterator<dynamic>(ws));
    }

    Future<Map<String, dynamic>> next(StreamIterator<dynamic> r) async {
      expect(await r.moveNext().timeout(const Duration(seconds: 2)), true);
      return jsonDecode(r.current as String) as Map<String, dynamic>;
    }

    Future<void> until(bool Function() done) => Future.doWhile(() async {
      await Future<void>.delayed(const Duration(milliseconds: 10));
      return !done();
    }).timeout(const Duration(seconds: 2));

    test(
      'serves the controller page and gives each player their own QR address',
      () async {
        final client = HttpClient();
        try {
          final res = await (await client.getUrl(
            Uri.parse('$base/pad?k=x'),
          )).close();
          expect(res.statusCode, 200);
          expect(
            res.headers.value('content-security-policy'),
            contains("frame-src 'none'"),
          );
          expect(res.headers.value('x-frame-options'), 'DENY');
          final body = await res.transform(utf8.decoder).join();
          expect(body, contains('pad-stream'));
          expect(body, contains('/controller-sdk.js'));
          expect(body, contains('Controller.getCapabilities()'));
          expect(
            body,
            contains(
              'Keep hold of the phone. Use a comfortable, controlled movement.',
            ),
          );
          final sdk = await (await client.getUrl(
            Uri.parse('$base/controller-sdk.js'),
          )).close();
          expect(sdk.statusCode, 200);
          expect(
            await sdk.transform(utf8.decoder).join(),
            contains('getCapabilities'),
          );
          final shared = await (await client.getUrl(
            Uri.parse(
              '$base/pad?k=${hub.slots[0].token}&fp=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&sp=8788',
            ),
          )).close();
          expect(shared.statusCode, 200);
          expect(
            await shared.transform(utf8.decoder).join(),
            contains('motionPanel'),
          );
        } finally {
          client.close(force: true);
        }
        final p1 = server.padUrl(0)!, p2 = server.padUrl(1)!;
        expect(p1, endsWith('/pad?k=${hub.slots[0].token}'));
        expect(p2, endsWith('/pad?k=${hub.slots[1].token}'));
        expect(hub.slots[0].token, isNot(hub.slots[1].token));
      },
    );

    test('refuses unknown codes and other origins', () async {
      final ws = base.replaceFirst('http', 'ws');
      await expectLater(
        WebSocket.connect('$ws/pad-stream?k=wrong', headers: {'Origin': base}),
        throwsA(anything),
      );
      await expectLater(
        join(1, origin: 'http://evil.example'),
        throwsA(anything),
      );
      expect(hub.slots.every((s) => !s.connected), true);
    });

    test(
      'a phone gets its player and game, and its held buttons and taps reach the app',
      () async {
        hub.setState({
          'game': 'fight',
          'title': 'Little Knights',
          'playing': true,
          'inUse': [false, true],
        });
        final (ws, r) = await join(1);
        final state = await next(r);
        expect(state['type'], 'state');
        expect(state['player'], 2);
        expect(state['game'], 'fight');
        expect(hub.slots[1].connected, true);

        ws.add(jsonEncode({'type': 'input', 'move': 'advance', 'guard': true}));
        await until(() => hub.slots[1].move == 'advance');
        expect(hub.slots[1].guard, true);
        ws.add(jsonEncode({'type': 'rtt', 'ms': 40}));
        ws.add(jsonEncode({'type': 'action', 'action': 'attack', 'power': 3}));
        ws.add(jsonEncode({'type': 'action', 'action': 'teleport'}));
        await until(() => actions.isNotEmpty);
        await Future<void>.delayed(const Duration(milliseconds: 50));
        expect(actions.single.player, 1);
        expect(actions.single.action, 'attack');
        expect(actions.single.power, 1.0, reason: 'power is clamped');
        expect(
          actions.single.netMs,
          20,
          reason: 'half the reported round trip',
        );

        ws.add(jsonEncode({'type': 'ping', 't': 12.5}));
        expect(await next(r), {'type': 'pong', 't': 12.5});
        hub.feedback(1, 'great');
        expect(await next(r), {'type': 'feedback', 'verdict': 'great'});
        await ws.close();
        await until(() => !hub.slots[1].connected);
        expect(
          hub.slots[1].move,
          'neutral',
          reason: 'a phone that leaves releases what it held',
        );
      },
    );

    test(
      'bowling aim values are bounded and a swing action carries its final aim state',
      () async {
        final (ws, r) = await join(1);
        await next(r);
        ws.add(
          jsonEncode({
            'type': 'bowling',
            'state': {
              'x': 3,
              'angle': -2,
              'power': 0,
              'spin': 4,
              'gestureStage': 5,
              'progress': 2,
            },
          }),
        );
        await until(() => hub.slots[1].bowling['x'] == .43);
        expect(hub.slots[1].bowling, {
          'x': .43,
          'angle': -.065,
          'power': .12,
          'spin': 1.0,
          'motion': 0.0,
          'yaw': 0.0,
          'pitch': 0.0,
          'roll': 0.0,
          'armed': 0.0,
          'energy': 0.0,
          'gestureStage': 4.0,
          'progress': 1.0,
        });

        ws.add(
          jsonEncode({
            'type': 'action',
            'action': 'swing',
            'power': .64,
            'bowling': {
              'x': -.8,
              'angle': .2,
              'power': 1.4,
              'spin': -3,
              'gestureStage': -1,
              'progress': -1,
            },
          }),
        );
        await until(() => actions.isNotEmpty);
        expect(actions.single.action, 'swing');
        expect(actions.single.power, .64);
        expect(hub.slots[1].bowling, {
          'x': -.43,
          'angle': .065,
          'power': 1.0,
          'spin': -1.0,
          'motion': 0.0,
          'yaw': 0.0,
          'pitch': 0.0,
          'roll': 0.0,
          'armed': 0.0,
          'energy': 0.0,
          'gestureStage': 0.0,
          'progress': 0.0,
        });
        await ws.close();
      },
    );

    test(
      'bowling actions preserve their originating match, player, turn and delivery identity',
      () async {
        final (ws, r) = await join(1);
        await next(r);
        ws.add(
          jsonEncode({
            'type': 'action',
            'action': 'bowlAdvance',
            'id': 9001,
            'deliveryId': 9001,
            'matchEpoch': 42,
            'player': 3,
            'turnEpoch': 17,
            'controllerSlot': 1,
          }),
        );
        await until(() => actions.isNotEmpty);
        final action = actions.single;
        expect(action.action, 'bowlAdvance');
        expect(
          action.player,
          1,
          reason: 'the phone socket slot remains separate from match player',
        );
        expect(action.matchEpoch, 42);
        expect(action.matchPlayer, 3);
        expect(action.turnEpoch, 17);
        expect(action.deliveryId, 9001);
        expect(action.controllerSlot, 1);
        await ws.close();
      },
    );

    test(
      'oversized messages, tap floods and implausible delays are not trusted',
      () async {
        final (ws, r) = await join(1);
        await next(r);
        ws.add(
          jsonEncode({'type': 'input', 'move': 'advance', 'pad': 'x' * 2000}),
        );
        ws.add(jsonEncode({'type': 'rtt', 'ms': 4000}));
        for (var i = 0; i < 40; i++) {
          ws.add(jsonEncode({'type': 'action', 'action': 'attack'}));
        }
        await until(() => actions.length >= PadHub.maxActionsPerSecond);
        await Future<void>.delayed(const Duration(milliseconds: 100));
        expect(actions.length, PadHub.maxActionsPerSecond);
        expect(actions.first.netMs, PadHub.maxNetMs);
        expect(
          hub.slots[1].move,
          'neutral',
          reason: 'the oversized message was dropped',
        );
        await ws.close();
      },
    );

    test('leaving releases the slot immediately and allows the same QR to reconnect', () async {
      final (ws, r) = await join(0);
      await next(r);
      ws.add(jsonEncode({'type': 'input', 'move': 'advance', 'guard': true}));
      await until(() => hub.slots[0].guard);
      ws.add(jsonEncode({'type': 'leave'}));
      await until(() => !hub.slots[0].connected);
      expect(hub.slots[0].move, 'neutral');
      expect(hub.slots[0].guard, false);
      final (fresh, reader) = await join(0);
      await next(reader);
      expect(hub.slots[0].connected, true);
      await ws.close();
      await fresh.close();
    });

    test('silent neutral phone expires even with an open transport', () async {
      final (ws, r) = await join(0);
      await next(r);
      expect(hub.slots[0].connected, true);
      await Future.doWhile(() async {
        await Future<void>.delayed(const Duration(milliseconds: 50));
        return hub.slots[0].connected;
      }).timeout(const Duration(seconds: 6));
      expect(hub.slots[0].move, 'neutral');
      await ws.close();
    });

    test('reset invalidates old codes and disconnects both players', () async {
      final (ws, r) = await join(0);
      final (other, r2) = await join(1);
      await next(r); await next(r2);
      final old = hub.slots.map((s) => s.token).toList();
      hub.resetPairing();
      expect(hub.slots.every((s) => !s.connected), true);
      expect(await next(r), {'type': 'reset'});
      expect(await next(r2), {'type': 'reset'});
      for (var i = 0; i < 2; i++) {
        expect(hub.slots[i].token, isNot(old[i]));
        await expectLater(WebSocket.connect(
          "${base.replaceFirst('http', 'ws')}/pad-stream?k=${old[i]}",
          headers: {'Origin': base}), throwsA(anything));
      }
      final (fresh, reader) = await join(0);
      await next(reader);
      expect(hub.slots[0].connected, true);
      await ws.close(); await other.close(); await fresh.close();
    });

    test(
      'a silent phone releases held movement; a reconnect replaces the old connection',
      () async {
        final (first, r1) = await join(0);
        await next(r1);
        first.add(
          jsonEncode({'type': 'input', 'move': 'retreat', 'guard': false}),
        );
        await until(() => hub.slots[0].move == 'retreat');
        await until(() => hub.slots[0].move == 'neutral');
        expect(hub.slots[0].connected, true);

        final (second, r2) = await join(0);
        await next(r2);
        expect(await next(r1), {'type': 'replaced'});
        expect(hub.slots[0].connected, true);
        await second.close();
        await first.close();
      },
    );
  });

  group('which address phones and TVs are given', () {
    test(
      'real Wi-Fi comes before WSL, hotspot and link-local adapters (a Windows laptop as found)',
      () {
        expect(
          DisplayServer.rankAddresses(const [
            ('vEthernet (WSL (Hyper-V firewall))', '172.18.64.1'),
            ('Bluetooth Network Connection', '169.254.79.236'),
            ('Local Area Connection* 2', '192.168.137.1'),
            ('Local Area Connection* 2', '169.254.95.240'),
            ('WiFi', '192.168.1.137'),
            ('Local Area Connection', '169.254.143.124'),
          ]),
          ['192.168.1.137', '192.168.137.1', '172.18.64.1'],
        );
      },
    );

    test(
      'Ethernet and Wi-Fi keep their order; mobile data and VPNs go last',
      () {
        expect(
          DisplayServer.rankAddresses(const [
            ('rmnet_data0', '10.12.0.5'),
            ('tun0', '10.8.0.2'),
            ('wlan0', '192.168.0.23'),
          ]),
          ['192.168.0.23', '10.12.0.5', '10.8.0.2'],
        );
        expect(
          DisplayServer.rankAddresses(const [
            ('Ethernet', '10.0.0.4'),
            ('Wi-Fi', '192.168.1.9'),
            ('Wi-Fi', '10.0.0.4'),
          ]),
          ['10.0.0.4', '192.168.1.9'],
        );
      },
    );
  });

  group('Player 2 through the TV relay', () {
    DisplayServer attached(List<Map<String, dynamic>> received) =>
        DisplayServer()
          ..reserveCast()
          ..attachCast(received.add);

    test('relayed motion keeps a phone Player 2 and numbers both swings', () {
      final received = <Map<String, dynamic>>[];
      final server = attached(received)..selectGame('fight');
      server.relayMotion({
        'tracked': true,
        'calibrated': true,
        'x': 0,
        'pad': true,
        'move': 'neutral',
        'shot': {'id': 1, 'power': .7, 'stroke': 'auto'},
        'p2': {
          'tracked': true,
          'calibrated': true,
          'pad': true,
          'x': 0,
          'move': 'advance',
          'guard': true,
          'shot': {'id': 1, 'power': .7, 'stroke': 'kick'},
        },
      });
      final m = received.last;
      expect(m['pad'], true);
      expect(m['p2']['move'], 'advance');
      expect(m['p2']['guard'], true);
      expect(m['p2']['pad'], true);
      expect(m['p2']['shot']['stroke'], 'kick');
      expect(m['p2']['shot']['id'], (m['shot']['id'] as int) + 1);
      // A disconnected Player 2 stays in the packet (no CPU takes over) but sends no swing.
      server.relayMotion({
        'tracked': true,
        'calibrated': true,
        'x': 0,
        'p2': {
          'tracked': false,
          'calibrated': false,
          'x': 0,
          'guard': true,
          'shot': {'id': 2, 'power': 1},
        },
      });
      expect(received.last['p2'], {
        'tracked': false,
        'calibrated': false,
        'x': 0.0,
        'guard': false,
      });
    });

    test(
      'bowling relay preserves phone source slots and match-bound delivery identities',
      () {
        final received = <Map<String, dynamic>>[];
        final server = attached(received)..selectGame('bowling');
        final shot = {
          'id': 7001,
          'deliveryId': 7001,
          'matchEpoch': 88,
          'player': 0,
          'turnEpoch': 12,
          'controllerSlot': 0,
          'source': 'phone',
        };
        final advance = {
          'id': 7002,
          'deliveryId': 7002,
          'matchEpoch': 88,
          'player': 1,
          'turnEpoch': 13,
          'controllerSlot': 1,
          'source': 'phone',
        };
        server.relayMotion({
          'tracked': true,
          'calibrated': true,
          'x': 0,
          'pad': true,
          'padSlot': 0,
          'controllerSlot': 0,
          'controllerMode': 'separate',
          'bowling': {'motion': 1, 'armed': 1, 'progress': .4},
          'shot': shot,
          'p2': {
            'tracked': true,
            'calibrated': true,
            'pad': true,
            'padSlot': 1,
            'controllerSlot': 1,
            'bowling': {'motion': 0},
            'advance': advance,
          },
        });
        final packet = received.last;
        expect(packet['controllerMode'], 'separate');
        expect(packet['controllerSlot'], 0);
        expect(packet['padSlot'], 0);
        expect(packet['bowling'], {'motion': 1, 'armed': 1, 'progress': .4});
        expect(
          packet['shot'],
          shot,
          reason: 'TV relay must not replace a bowling delivery ID',
        );
        expect((packet['p2'] as Map)['controllerSlot'], 1);
        expect((packet['p2'] as Map)['bowling'], {'motion': 0});
        expect((packet['p2'] as Map)['advance'], advance);
      },
    );

    test(
      'the TV loads Smash Tennis from Player 2\'s end and receives match snapshots',
      () {
        final received = <Map<String, dynamic>>[];
        final server = attached(received);
        server.mirror({'t': 1});
        expect(
          received.where((p) => p['type'] == 'mirror'),
          isEmpty,
          reason: 'nothing selected yet',
        );
        server.selectGame('tennis', view: 'p2');
        final selection = received.lastWhere((p) => p['type'] == 'game');
        expect(selection['game'], 'tennis');
        expect(selection['view'], 'p2');
        final revision = server.revision;
        server.mirror({'t': 2.5, 'players': []});
        expect(received.last, {
          'type': 'mirror',
          'game': 'tennis',
          'revision': revision,
          'data': {'t': 2.5, 'players': []},
        });
        // The same game in the normal view is a different page: a new selection.
        server.selectGame('tennis');
        expect(server.revision, revision + 1);
        expect(
          received.lastWhere((p) => p['type'] == 'game').containsKey('view'),
          false,
        );
        server.mirror({'t': 3});
        expect(
          received.last['type'],
          isNot('mirror'),
          reason: 'snapshots only go to a Player 2 view',
        );
        server.selectGame('tennis', view: 'p2');
        server.clearGame();
        expect(server.view, isNull);
      },
    );
  });
}
