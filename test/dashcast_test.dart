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

class _NoDiscovery implements CastDiscovery {
  @override
  Stream<List<CastDevice>> get devices => const Stream.empty();
  @override
  Future<void> start() async {}
  @override
  Future<void> stop() async {}
}

/// Cast control protocol fixture on real loopback sockets. It deliberately
/// does not pretend that launching the app connects the gameplay page.
class _DashReceiver {
  late final ServerSocket server;
  final sockets = <Socket>[];
  final load = Completer<Map<String,dynamic>>();
  final requests = <String>[];
  bool running = false;
  /// After `force: true` navigation DashCast's own receiver code is gone and
  /// its namespace is no longer advertised.
  bool navigated = false;
  final _senders = <Socket,String>{};
  Future<void> start() async {
    server = await ServerSocket.bind(InternetAddress.loopbackIPv4,0);
    server.listen((socket) {
      sockets.add(socket);
      final decoder = CastFrameDecoder();
      socket.listen((chunk) {
        for (final message in decoder.add(chunk)) {
          final body = message.json;
          if (body == null) continue;
          _senders[socket] = message.source;
          if (message.namespace == dashCastNamespace) {
            if (!load.isCompleted) load.complete(body);
            navigated = true;
            continue;
          }
          if (message.namespace != nsReceiver) continue;
          final type = body['type'] as String;
          requests.add(type);
          if (type == 'LAUNCH') {
            expect(body['appId'],dashCastAppId);
            running = true;
          }
          if (type == 'STOP') {
            expect(body['sessionId'],'dash-session');
            running = false;
          }
          if (!['GET_STATUS','LAUNCH','STOP'].contains(type)) continue;
          socket.add(CastMessage(source:platformReceiverId,destination:message.source,
            namespace:nsReceiver,payload:jsonEncode({
              'type':'RECEIVER_STATUS','requestId':body['requestId'],
              'status':{'applications':[
                if (running) {'appId':dashCastAppId,'sessionId':'dash-session',
                  'transportId':'dash-transport','namespaces':[
                    if (!navigated) {'name':dashCastNamespace}]}
              ]}
            })).frame());
        }
      },onError:(_){});
    });
  }
  /// The receiver closes the app's virtual connection and drops the socket,
  /// as can happen once DashCast navigates away from its receiver page.
  Future<void> dropControl() async {
    for (final socket in [...sockets]) {
      final sender = _senders[socket];
      if (sender != null) {
        socket.add(CastMessage(source:'dash-transport',destination:sender,
          namespace:nsConnection,payload:jsonEncode({'type':'CLOSE'})).frame());
      }
      await socket.flush();
      socket.destroy();
    }
    sockets.clear();
  }
  Future<void> close() async {
    for (final socket in sockets) { socket.destroy(); }
    await server.close();
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  test('normal build uses the published DashCast ID and namespace', () {
    expect(dashCastAppId,'84912283');
    expect(dashCastNamespace,'urn:x-cast:com.madmod.dashcast');
  });
  test('URL command loads once without reloading the match', () {
    const url='http://192.168.1.20:8787/?dash=session';
    expect(dashCastLoad(url), {'url':url,'force':true,'reload':false,'reload_time':0});
  });

  test('launch sends local page URL, waits for its WebSocket and stops the receiver', () async {
    HttpOverrides.global = null;
    final host = DisplayServer();
    final tv = _DashReceiver();
    await tv.start();
    final cast = IoCastController(feed:host,discovery:_NoDiscovery(),
      store:CastSessionStore(persist:false),appId:dashCastAppId,
      connector:(host,port)=>Socket.connect(host,port),
      pingEvery:const Duration(minutes:1));
    WebSocket? page;
    StreamIterator<dynamic>? reader;
    try {
      await host.start(port:0);
      await cast.connect(CastDevice(id:'dash',name:'Test TV',host:'127.0.0.1',port:tv.server.port));
      final command = await tv.load.future.timeout(const Duration(seconds:3));
      final url = Uri.parse(command['url'] as String);
      expect(url.scheme,'http');
      expect(url.host,'127.0.0.1');
      expect(url.queryParameters['dash'],isNotEmpty);
      expect(command['force'],true);
      expect(command['reload'],false);
      expect(command['reload_time'],0);
      expect(command['sessionId'],'dash-session');
      expect(cast.status,CastStatus.connecting);
      expect(host.connected,false);
      final ws = url.replace(scheme:'ws',path:'/stream');
      page = await WebSocket.connect(ws.toString(),headers:{'Origin':url.origin});
      reader = StreamIterator<dynamic>(page);
      expect(await reader.moveNext(),true);
      expect(jsonDecode(reader.current)['type'],'game');
      expect(cast.status,CastStatus.connected);
      expect(host.connected,true);
      await cast.disconnect();
      expect(tv.requests,contains('STOP'));
      expect(host.connected,false);
      expect(host.castReserved,false);
      expect(cast.status,CastStatus.idle);
    } finally {
      await reader?.cancel();
      await page?.close();
      cast.dispose();
      await host.stop();
      await tv.close();
    }
  },timeout:const Timeout(Duration(seconds:20)));

  IoCastController dashController(DisplayServer host, {Duration pageTimeout = const Duration(seconds:25)}) =>
    IoCastController(feed:host,discovery:_NoDiscovery(),
      store:CastSessionStore(persist:false),appId:dashCastAppId,
      connector:(host,port)=>Socket.connect(host,port),
      pingEvery:const Duration(minutes:1),dashPageTimeout:pageTimeout);

  Future<void> settle() => Future<void>.delayed(const Duration(milliseconds:200));

  test('losing the Cast control link after navigation keeps the page and still stops the TV', () async {
    HttpOverrides.global = null;
    final host = DisplayServer();
    final tv = _DashReceiver();
    await tv.start();
    final cast = dashController(host);
    WebSocket? page;
    StreamIterator<dynamic>? reader;
    try {
      await host.start(port:0);
      await cast.connect(CastDevice(id:'dash',name:'Test TV',host:'127.0.0.1',port:tv.server.port));
      final url = Uri.parse((await tv.load.future.timeout(const Duration(seconds:3)))['url'] as String);
      // DashCast navigates away: the TV closes the app link before the page connects.
      await tv.dropControl();
      await settle();
      expect(cast.status,CastStatus.connecting);
      expect(cast.error,isNull);
      expect(host.castReserved,true);
      page = await WebSocket.connect(url.replace(scheme:'ws',path:'/stream').toString(),headers:{'Origin':url.origin});
      reader = StreamIterator<dynamic>(page);
      expect(await reader.moveNext(),true);
      await settle();
      expect(cast.status,CastStatus.connected);
      expect(host.connected,true);
      // Resuming with no control link must not reload or end the match.
      await cast.resumeFromBackground();
      expect(cast.status,CastStatus.connected);
      expect(host.connected,true);
      tv.requests.clear();
      await cast.disconnect();
      expect(tv.requests,contains('STOP'),reason:'STOP is sent over a fresh link');
      expect(host.connected,false);
      expect(host.castReserved,false);
      expect(cast.status,CastStatus.idle);
    } finally {
      await reader?.cancel();
      await page?.close();
      cast.dispose();
      await host.stop();
      await tv.close();
    }
  },timeout:const Timeout(Duration(seconds:20)));

  test('a page that reconnects within the timeout keeps casting after the control link is gone', () async {
    HttpOverrides.global = null;
    final host = DisplayServer();
    final tv = _DashReceiver();
    await tv.start();
    final cast = dashController(host,pageTimeout:const Duration(milliseconds:800));
    WebSocket? page;
    try {
      await host.start(port:0);
      await cast.connect(CastDevice(id:'dash',name:'Test TV',host:'127.0.0.1',port:tv.server.port));
      final url = Uri.parse((await tv.load.future.timeout(const Duration(seconds:3)))['url'] as String);
      final ws = url.replace(scheme:'ws',path:'/stream').toString();
      page = await WebSocket.connect(ws,headers:{'Origin':url.origin});
      await settle();
      await tv.dropControl();
      await settle();
      expect(cast.status,CastStatus.connected);
      // A brief WebSocket drop (Wi-Fi blip) followed by the page's own retry.
      await page.close();
      await settle();
      expect(cast.status,CastStatus.connecting);
      page = await WebSocket.connect(ws,headers:{'Origin':url.origin});
      await Future<void>.delayed(const Duration(milliseconds:1000));
      expect(cast.status,CastStatus.connected);
      expect(host.connected,true);
    } finally {
      await page?.close();
      cast.dispose();
      await host.stop();
      await tv.close();
    }
  },timeout:const Timeout(Duration(seconds:20)));

  test('ends casting and releases the display when the page never connects', () async {
    HttpOverrides.global = null;
    final host = DisplayServer();
    final tv = _DashReceiver();
    await tv.start();
    final cast = dashController(host,pageTimeout:const Duration(milliseconds:300));
    try {
      await host.start(port:0);
      await cast.connect(CastDevice(id:'dash',name:'Test TV',host:'127.0.0.1',port:tv.server.port));
      await tv.load.future.timeout(const Duration(seconds:3));
      await tv.dropControl();
      await Future<void>.delayed(const Duration(milliseconds:600));
      expect(cast.status,CastStatus.idle);
      expect(cast.error,contains('did not connect'));
      expect(cast.error,contains('never requested the game page'));
      expect(host.castReserved,false);
    } finally {
      cast.dispose();
      await host.stop();
      await tv.close();
    }
  },timeout:const Timeout(Duration(seconds:20)));

  test('a receiver status without the DashCast namespace does not end a loaded page', () async {
    HttpOverrides.global = null;
    final host = DisplayServer();
    final tv = _DashReceiver();
    await tv.start();
    final cast = dashController(host);
    WebSocket? page;
    try {
      await host.start(port:0);
      await cast.connect(CastDevice(id:'dash',name:'Test TV',host:'127.0.0.1',port:tv.server.port));
      final url = Uri.parse((await tv.load.future.timeout(const Duration(seconds:3)))['url'] as String);
      page = await WebSocket.connect(url.replace(scheme:'ws',path:'/stream').toString(),headers:{'Origin':url.origin});
      await settle();
      // The control link is still up but DashCast no longer lists its namespace,
      // and then disappears from the status entirely.
      await cast.resumeFromBackground();
      tv.running = false;
      await cast.resumeFromBackground();
      // Longer than the 1.5s "casting stopped" grace used by custom receivers.
      await Future<void>.delayed(const Duration(milliseconds:1800));
      expect(cast.status,CastStatus.connected);
      expect(cast.error,isNull);
      expect(host.connected,true);
    } finally {
      await page?.close();
      cast.dispose();
      await host.stop();
      await tv.close();
    }
  },timeout:const Timeout(Duration(seconds:20)));
}
