import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'package:motion_games/display_server.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  test(
    'phone host serves bundled assets and authenticated motion WebSocket',
    () async {
      HttpOverrides.global = null;
      final server = DisplayServer();
      WebSocket? display;
      StreamIterator<dynamic>? reader;
      final client = HttpClient();
      try {
        await server.start(port: 0);
        final port = Uri.parse(server.url!).port;
        final base = 'http://127.0.0.1:' + port.toString();
        final request = await client.getUrl(Uri.parse(base + '/'));
        final response = await request.close();
        expect(response.statusCode, 200);
        expect(
          await response.transform(utf8.decoder).join(),
          contains('Motion Games'),
        );
        final assetReq = await client.getUrl(
          Uri.parse(base + '/games/tennis/assets/player-1.glb'),
        );
        final asset = await assetReq.close();
        expect(asset.statusCode, 200);
        expect(asset.headers.contentType?.mimeType, 'model/gltf-binary');
        await asset.drain<void>();
        final imageReq = await client.getUrl(
          Uri.parse(base + '/images/logo.png'),
        );
        final image = await imageReq.close();
        expect(image.statusCode, 200);
        expect(image.headers.contentType?.mimeType, 'image/png');
        await image.drain<void>();
        final wsUrl = 'ws://127.0.0.1:' + port.toString() + '/stream';
        // Cross-origin pages may not open the control socket.
        await expectLater(
          WebSocket.connect(wsUrl, headers: {'Origin': 'http://evil.example'}),
          throwsA(anything),
        );
        display = await WebSocket.connect(wsUrl, headers: {'Origin': base});
        reader = StreamIterator(display);
        // No game chosen on the phone yet: the TV is told to wait, and restart is refused.
        expect(await reader.moveNext(), true);
        expect(jsonDecode(reader.current)['game'], isNull);
        expect(server.restart(), false);
        server.selectGame('tennis');
        expect(await reader.moveNext(), true);
        expect(jsonDecode(reader.current)['game'], 'tennis');
        expect(await reader.moveNext(), true);
        expect(jsonDecode(reader.current)['tracked'], false);
        server.motion(
          tracked: true,
          calibrated: true,
          x: .65,
          swing: .7,
          swingAge: 140,
        );
        expect(await reader.moveNext(), true);
        final message = jsonDecode(reader.current);
        expect(message['x'], .65);
        expect(message['shot']['stroke'], 'auto');
        expect(message['shot']['power'], .7);
        expect(message['shot']['age'], 140);
        // Game options reach the TV, and swing telemetry comes back.
        server.setOptions('tennis', {'style': 'family', 'level': 'easy'});
        expect(await reader.moveNext(), true);
        expect(jsonDecode(reader.current), {
          'type': 'options',
          'game': 'tennis',
          'options': {'style': 'family', 'level': 'easy'},
        });
        display.add(
          jsonEncode({
            'type': 'telemetry',
            'data': {'verdict': 'great', 'offset': -20},
          }),
        );
        await Future.doWhile(() async {
          await Future<void>.delayed(const Duration(milliseconds: 10));
          return server.telemetry == null;
        }).timeout(const Duration(seconds: 2));
        expect(server.telemetry!['verdict'], 'great');
        server.motion(tracked: false, calibrated: true, x: 0);
        expect(await reader.moveNext(), true);
        expect(jsonDecode(reader.current)['tracked'], false);
        server.selectGame('fight');
        expect(await reader.moveNext(), true);
        expect(jsonDecode(reader.current)['game'], 'fight');
        expect(await reader.moveNext(), true);
        expect(jsonDecode(reader.current)['tracked'], false);
        server.motion(tracked: true, calibrated: true, x: .3, guard: true);
        expect(await reader.moveNext(), true);
        expect(jsonDecode(reader.current)['guard'], true);
        expect(jsonDecode(reader.current)['game'], 'fight');
        expect(jsonDecode(reader.current).containsKey('p2'), false);
        // Same-camera duel: player 2 travels in the same packet with its own swing id.
        server.motion(
          tracked: true,
          calibrated: true,
          x: .1,
          swing: .6,
          p2: (
            tracked: true,
            calibrated: true,
            x: -.4,
            swing: .9,
            swingAge: 80,
            guard: false,
          ),
        );
        expect(await reader.moveNext(), true);
        final duel = jsonDecode(reader.current);
        expect(duel['p2']['x'], -.4);
        expect(duel['p2']['shot']['power'], .9);
        expect(duel['p2']['shot']['age'], 80);
        expect(duel['p2']['shot']['id'], greaterThan(duel['shot']['id']));
        server.motion(
          tracked: true,
          calibrated: true,
          x: 0,
          p2: (
            tracked: false,
            calibrated: true,
            x: 0.0,
            swing: .9,
            swingAge: 0,
            guard: true,
          ),
        );
        expect(await reader.moveNext(), true);
        final lost = jsonDecode(reader.current)['p2'];
        expect(lost['tracked'], false);
        expect(lost['guard'], false);
        expect(lost.containsKey('shot'), false);
        expect(server.connected, true);
      } finally {
        await reader?.cancel();
        await display?.close();
        client.close(force: true);
        await server.stop();
      }
    },
    timeout: const Timeout(Duration(seconds: 20)),
  );

  test(
    'a TV connecting after a game was chosen loads it straight away',
    () async {
      HttpOverrides.global = null;
      final server = DisplayServer();
      StreamIterator<dynamic>? reader;
      WebSocket? display;
      try {
        await server.start(port: 0);
        final port = Uri.parse(server.url!).port;
        server.selectGame('tennis');
        server.setOptions('tennis', {'style': 'advanced', 'level': 'hard'});
        expect(server.gameSelected, true);
        final revision = server.revision;
        server.selectGame('tennis');
        expect(server.revision, revision);
        display = await WebSocket.connect(
          'ws://127.0.0.1:$port/stream',
          headers: {'Origin': 'http://127.0.0.1:$port'},
        );
        reader = StreamIterator(display);
        expect(await reader.moveNext(), true);
        expect(jsonDecode(reader.current), {
          'type': 'game',
          'game': 'tennis',
          'revision': revision,
          'hostSession': server.hostSession,
        });
        // Options chosen before the TV connected are delivered on connection.
        expect(await reader.moveNext(), true);
        expect(jsonDecode(reader.current)['options'], {
          'style': 'advanced',
          'level': 'hard',
        });
        expect(await reader.moveNext(), true);
        expect(jsonDecode(reader.current)['type'], 'motion');
        expect(server.restart(), true);
      } finally {
        await reader?.cancel();
        await display?.close();
        await server.stop();
      }
    },
    timeout: const Timeout(Duration(seconds: 20)),
  );

  test(
    'Cast gets selection, options, motion and restart without replaying swings',
    () {
      final server = DisplayServer();
      final received = <Map<String, dynamic>>[];
      server.selectGame('tennis');
      server.setOptions('tennis', {'style': 'family'});
      server.motion(tracked: true, calibrated: true, x: .2, swing: .7);
      server.reserveCast();
      expect(server.connected, false);
      server.attachCast(received.add);
      expect(server.connected, true);
      expect(received.first['game'], 'tennis');
      expect(received.last['tracked'], false);
      expect(received.last.containsKey('shot'), false);
      server.motion(
        tracked: true,
        calibrated: true,
        x: .3,
        swing: .8,
        swingAge: 120,
      );
      expect(received.last['shot']['age'], 120);
      expect(server.restart(), true);
      expect(received.last['type'], 'restart');
      server.receiveCast({'type': 'ping', 't': 42});
      expect(received.last, {'type': 'pong', 't': 42});
      server.receiveCast({'type': 'rtt', 'ms': 12});
      expect(server.displayRtt, 12);
      server.receiveCast({
        'type': 'telemetry',
        'data': {'verdict': 'great'},
      });
      expect(server.telemetry!['verdict'], 'great');
      server.detachCast();
      expect(server.connected, false);
      expect(server.castReserved, true);
      server.releaseCast();
      expect(server.castReserved, false);
    },
  );

  test('Cast bowling readiness follows the active game revision and phase', () {
    final server = DisplayServer();
    server.attachCast((_) {});
    server.selectGame('bowling');
    final revision = server.revision;

    server.receiveCast({
      'type': 'bowling-state',
      'game': 'bowling',
      'revision': revision,
      'state': {'phase': 'aim', 'mode': 'little', 'epoch': 12, 'ready': true},
    });
    expect(server.bowlingReady, isTrue);
    expect(server.bowlingMode, 'little');
    expect(server.bowlingPhase, 'aim');
    expect(server.bowlingEpoch, 12);

    server.receiveCast({
      'type': 'bowling-state',
      'game': 'bowling',
      'revision': revision - 1,
      'state': {'phase': 'aim', 'mode': 'pro', 'epoch': 13, 'ready': true},
    });
    expect(
      server.bowlingEpoch,
      12,
      reason: 'old game pages cannot ready a later match',
    );

    server.receiveCast({
      'type': 'bowling-state',
      'game': 'bowling',
      'revision': revision,
      'state': {
        'phase': 'rolling',
        'mode': 'little',
        'epoch': 12,
        'ready': true,
      },
    });
    expect(server.bowlingReady, isFalse);
    expect(server.bowlingPhase, 'rolling');
    server.releaseCast();
  });

  test(
    'DashCast reserves a token-scoped browser display and releases it on stop',
    () async {
      HttpOverrides.global = null;
      final host = DisplayServer();
      WebSocket? tv;
      StreamIterator<dynamic>? reader;
      try {
        await host.start(port: 0);
        final base = 'http://127.0.0.1:${Uri.parse(host.url!).port}';
        final ws = base.replaceFirst('http:', 'ws:');
        host.reserveDashCast();
        final page = Uri.parse(host.dashCastUrl(InternetAddress.loopbackIPv4)!);
        final token = page.queryParameters['dash']!;
        expect(token, isNotEmpty);
        expect(host.dashCastDiagnosis, contains('never requested'));
        final client = HttpClient();
        final index = await (await client.getUrl(
          Uri.parse('$base/?dash=$token'),
        )).close();
        await index.drain<void>();
        client.close();
        expect(
          host.dashCastDiagnosis,
          contains('never opened the game connection'),
        );
        await expectLater(
          WebSocket.connect('$ws/stream', headers: {'Origin': base}),
          throwsA(anything),
        );
        expect(host.dashCastDiagnosis, contains('no session token'));
        await expectLater(
          WebSocket.connect('$ws/stream?dash=wrong', headers: {'Origin': base}),
          throwsA(anything),
        );
        expect(host.dashCastDiagnosis, contains('stale session token'));
        await expectLater(
          WebSocket.connect(
            '$ws/stream?dash=$token',
            headers: {'Origin': 'http://elsewhere'},
          ),
          throwsA(anything),
        );
        expect(host.dashCastDiagnosis, contains('origin http://elsewhere'));
        tv = await WebSocket.connect(
          '$ws/stream?dash=$token',
          headers: {'Origin': base},
        );
        reader = StreamIterator<dynamic>(tv);
        expect(await reader.moveNext(), true);
        expect(host.browserConnected, true);
        expect(host.connected, true);
        host.selectGame('fight');
        expect(await reader.moveNext(), true);
        expect(jsonDecode(reader.current)['game'], 'fight');
        expect(await reader.moveNext(), true);
        host.motion(tracked: true, calibrated: true, x: .5, swing: .8);
        expect(await reader.moveNext(), true);
        expect(jsonDecode(reader.current)['shot']['power'], .8);
        host.releaseCast();
        expect(host.castReserved, false);
        expect(host.connected, false);
        await expectLater(
          WebSocket.connect(
            '$ws/stream?dash=$token',
            headers: {'Origin': base},
          ),
          throwsA(anything),
        );
      } finally {
        await reader?.cancel();
        await tv?.close();
        await host.stop();
      }
    },
    timeout: const Timeout(Duration(seconds: 20)),
  );

  test(
    'DashCast URL uses the address that reaches the TV, even if it was not listed at start',
    () async {
      HttpOverrides.global = null;
      final host = DisplayServer();
      try {
        await host.start(port: 0);
        host.reserveDashCast();
        host.addresses = ['192.168.1.20'];
        String? hostOf(String? url) => url == null ? null : Uri.parse(url).host;
        // Wi-Fi address changed (DHCP) or a VPN/hotspot interface: still usable.
        expect(
          hostOf(host.dashCastUrl(InternetAddress('192.168.1.57'))),
          '192.168.1.57',
        );
        expect(
          hostOf(host.dashCastUrl(InternetAddress('100.72.3.4'))),
          '100.72.3.4',
        );
        // IPv4-mapped IPv6 from a dual-stack socket.
        expect(
          hostOf(host.dashCastUrl(InternetAddress('::ffff:192.168.1.57'))),
          '192.168.1.57',
        );
        // Socket address not listed but a listed address shares the TV's subnet:
        // prefer the listed Wi-Fi address the TV browser also uses.
        host.addresses = ['192.168.1.198'];
        expect(
          hostOf(
            host.dashCastUrl(
              InternetAddress('192.168.1.71'),
              peer: '192.168.1.40',
            ),
          ),
          '192.168.1.198',
        );
        expect(
          hostOf(
            host.dashCastUrl(
              InternetAddress('192.168.1.198'),
              peer: '192.168.1.40',
            ),
          ),
          '192.168.1.198',
        );
        // Unusable local address: fall back to a known address on the TV's subnet.
        host.addresses = ['10.0.0.5', '192.168.1.20'];
        expect(
          hostOf(
            host.dashCastUrl(InternetAddress('fe80::1'), peer: '192.168.1.40'),
          ),
          '192.168.1.20',
        );
        expect(
          hostOf(
            host.dashCastUrl(InternetAddress('0.0.0.0'), peer: '172.16.0.9'),
          ),
          '10.0.0.5',
        );
        host.addresses = [];
        expect(host.dashCastUrl(InternetAddress('fe80::1')), isNull);
        host.releaseCast();
        expect(host.dashCastUrl(InternetAddress('192.168.1.57')), isNull);
      } finally {
        await host.stop();
      }
    },
  );
}
