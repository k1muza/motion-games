import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'package:motion_games/display_server.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  test('phone host serves bundled assets and authenticated motion WebSocket', () async {
    HttpOverrides.global = null;
    final server = DisplayServer();
    WebSocket? display;
    StreamIterator<dynamic>? reader;
    final client = HttpClient();
    try {
      await server.start(port: 0);
      final port = Uri.parse(server.url!).port;
      final base = 'http://127.0.0.1:'+port.toString();
      final request = await client.getUrl(Uri.parse(base+'/'));
      final response = await request.close();
      expect(response.statusCode,200);
      expect(await response.transform(utf8.decoder).join(),contains('Motion Games'));
      final assetReq = await client.getUrl(Uri.parse(base+'/games/tennis/assets/player-1.glb'));
      final asset = await assetReq.close();
      expect(asset.statusCode,200);
      expect(asset.headers.contentType?.mimeType,'model/gltf-binary');
      await asset.drain<void>();
      final wsUrl = 'ws://127.0.0.1:'+port.toString()+'/stream';
      // Cross-origin pages may not open the control socket.
      await expectLater(WebSocket.connect(wsUrl,headers:{'Origin':'http://evil.example'}),throwsA(anything));
      display = await WebSocket.connect(wsUrl,headers:{'Origin':base});
      reader=StreamIterator(display);
      // No game chosen on the phone yet: the TV is told to wait, and restart is refused.
      expect(await reader.moveNext(),true);
      expect(jsonDecode(reader.current)['game'],isNull);
      expect(server.restart(),false);
      server.selectGame('tennis');
      expect(await reader.moveNext(),true);
      expect(jsonDecode(reader.current)['game'],'tennis');
      expect(await reader.moveNext(),true);
      expect(jsonDecode(reader.current)['tracked'],false);
      server.motion(tracked:true,calibrated:true,x:.65,swing:.7);
      expect(await reader.moveNext(),true);
      final message=jsonDecode(reader.current);
      expect(message['x'],.65);
      expect(message['shot']['stroke'],'auto');
      expect(message['shot']['power'],.7);
      server.motion(tracked:false,calibrated:true,x:0);
      expect(await reader.moveNext(),true);
      expect(jsonDecode(reader.current)['tracked'],false);
      server.selectGame('fight');
      expect(await reader.moveNext(),true);
      expect(jsonDecode(reader.current)['game'],'fight');
      expect(await reader.moveNext(),true);
      expect(jsonDecode(reader.current)['tracked'],false);
      server.motion(tracked:true,calibrated:true,x:.3,guard:true);
      expect(await reader.moveNext(),true);
      expect(jsonDecode(reader.current)['guard'],true);
      expect(jsonDecode(reader.current)['game'],'fight');
      expect(server.connected,true);
    } finally {
      await reader?.cancel();
      await display?.close();
      client.close(force:true);
      await server.stop();
    }
  },timeout:const Timeout(Duration(seconds:20)));

  test('a TV connecting after a game was chosen loads it straight away', () async {
    HttpOverrides.global = null;
    final server = DisplayServer();
    StreamIterator<dynamic>? reader;
    WebSocket? display;
    try {
      await server.start(port: 0);
      final port = Uri.parse(server.url!).port;
      server.selectGame('tennis');
      expect(server.gameSelected,true);
      final revision = server.revision;
      server.selectGame('tennis');
      expect(server.revision,revision);
      display = await WebSocket.connect('ws://127.0.0.1:$port/stream',headers:{'Origin':'http://127.0.0.1:$port'});
      reader = StreamIterator(display);
      expect(await reader.moveNext(),true);
      expect(jsonDecode(reader.current),{'type':'game','game':'tennis','revision':revision});
      expect(await reader.moveNext(),true);
      expect(jsonDecode(reader.current)['type'],'motion');
      expect(server.restart(),true);
    } finally {
      await reader?.cancel();
      await display?.close();
      await server.stop();
    }
  },timeout:const Timeout(Duration(seconds:20)));
}
