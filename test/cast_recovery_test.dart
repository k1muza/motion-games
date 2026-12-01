import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:motion_games/cast/cast.dart';
import 'package:motion_games/cast/cast_channel.dart';
import 'package:motion_games/cast/cast_discovery.dart';
import 'package:motion_games/cast/cast_session_io.dart';
import 'package:motion_games/cast/cast_store.dart';
import 'package:motion_games/display_server.dart';

const _appId = 'TESTAPP';
const _session = 'session-1';

class _NoDiscovery implements CastDiscovery {
  @override
  Stream<List<CastDevice>> get devices => const Stream.empty();
  @override
  Future<void> start() async {}
  @override
  Future<void> stop() async {}
}

/// A Cast device on loopback that is still running this phone's receiver.
class _FakeCastDevice {
  late final ServerSocket _server;
  final _sockets = <Socket>[];
  int get port => _server.port;

  Future<void> start() async {
    _server = await ServerSocket.bind(InternetAddress.loopbackIPv4, 0);
    _server.listen((socket) {
      _sockets.add(socket);
      final decoder = CastFrameDecoder();
      socket.listen((chunk) {
        for (final m in decoder.add(chunk)) {
          final j = m.json;
          if (m.namespace != nsReceiver || j?['type'] != 'GET_STATUS') continue;
          socket.add(CastMessage(
            source: platformReceiverId,
            destination: m.source,
            namespace: nsReceiver,
            payload: jsonEncode({
              'type': 'RECEIVER_STATUS',
              'requestId': j!['requestId'],
              'status': {
                'applications': [
                  {
                    'appId': _appId,
                    'sessionId': _session,
                    'transportId': 'web-1',
                    'namespaces': [
                      {'name': motionCastNamespace},
                    ],
                  },
                ],
              },
            }),
          ).frame());
        }
      }, onError: (_) {});
    });
  }

  Future<void> close() async {
    for (final s in _sockets) {
      s.destroy();
    }
    await _server.close();
  }
}

IoCastController _controller(DisplayServer feed, int port, {CastConnector? connector}) {
  final store = CastSessionStore(persist: false)
    ..setValue(IoCastController.storeKey, jsonEncode({
      'id': 'tv-1',
      'name': 'Living room',
      'host': '127.0.0.1',
      'port': port,
      'session': _session,
      'at': DateTime.now().millisecondsSinceEpoch,
    }));
  return IoCastController(
    feed: feed,
    discovery: _NoDiscovery(),
    store: store,
    appId: _appId,
    connector: connector ?? (host, port) => Socket.connect(host, port),
    pingEvery: const Duration(minutes: 1),
    recoverScanFor: const Duration(milliseconds: 300),
  );
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() => HttpOverrides.global = null);

  test('recovery does not take the display while the TV is unreachable', () async {
    final feed = DisplayServer();
    final socket = Completer<Socket>();
    final cast = _controller(feed, 8009, connector: (_, _) => socket.future);
    final recovering = cast.recoverLastSession();
    await Future<void>.delayed(Duration.zero);
    expect(cast.status, CastStatus.connecting);
    expect(feed.castReserved, isFalse, reason: 'browser display must stay usable');
    socket.completeError(const SocketException('unreachable'));
    await recovering;
    expect(cast.status, CastStatus.idle);
    expect(feed.castReserved, isFalse);
    cast.dispose();
  });

  test('recovery rejoins the receiver and then reserves the display', () async {
    final device = _FakeCastDevice();
    await device.start();
    final feed = DisplayServer();
    final cast = _controller(feed, device.port);
    try {
      await cast.recoverLastSession();
      expect(cast.status, CastStatus.connected);
      expect(feed.castReserved, isTrue);
      expect(feed.connected, isTrue);
    } finally {
      cast.dispose();
      await device.close();
    }
  });

  test('recovery leaves a connected TV browser alone', () async {
    final device = _FakeCastDevice();
    await device.start();
    final feed = DisplayServer();
    WebSocket? browser;
    final cast = _controller(feed, device.port);
    try {
      await feed.start(port: 0);
      final base = 'http://127.0.0.1:${Uri.parse(feed.url!).port}';
      browser = await WebSocket.connect('${base.replaceFirst('http', 'ws')}/stream', headers: {'Origin': base});
      browser.listen((_) {});
      await Future.doWhile(() async {
        await Future<void>.delayed(const Duration(milliseconds: 10));
        return !feed.browserConnected;
      }).timeout(const Duration(seconds: 2));
      await cast.recoverLastSession();
      expect(cast.status, CastStatus.idle);
      expect(feed.castReserved, isFalse);
      expect(feed.browserConnected, isTrue);
    } finally {
      await browser?.close();
      cast.dispose();
      await feed.stop();
      await device.close();
    }
  });
}
