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
      final wsUrl = 'ws://127.0.0.1:'+port.toString()+'/stream?session=';
      await expectLater(WebSocket.connect(wsUrl+'00000000',headers:{'Origin':base}),throwsA(anything));
      display = await WebSocket.connect(wsUrl+server.token,headers:{'Origin':base});
      reader=StreamIterator(display);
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

  test('saved pairing code is reused and a new code disconnects the TV', () async {
    HttpOverrides.global = null;
    expect(DisplayServer(token:'12345678').token,'12345678');
    expect(DisplayServer(token:'bad').token,isNot('bad'));
    final server = DisplayServer(token:'12345678');
    try {
      await server.start(port: 0);
      final port = Uri.parse(server.url!).port;
      final base = 'http://127.0.0.1:$port';
      final display = await WebSocket.connect('ws://127.0.0.1:$port/stream?session=12345678',headers:{'Origin':base});
      final closed = display.drain<void>();
      await Future<void>.delayed(const Duration(milliseconds:50));
      expect(server.connected,true);
      await server.changeToken('87654321');
      await closed.timeout(const Duration(seconds:5));
      expect(server.connected,false);
      await expectLater(WebSocket.connect('ws://127.0.0.1:$port/stream?session=12345678',headers:{'Origin':base}),throwsA(anything));
      final again = await WebSocket.connect('ws://127.0.0.1:$port/stream?session=87654321',headers:{'Origin':base});
      await again.close();
    } finally {
      await server.stop();
    }
  },timeout:const Timeout(Duration(seconds:20)));
}
