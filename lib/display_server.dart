import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'package:flutter/services.dart';
import 'package:flutter/foundation.dart';

class DisplayServer extends ChangeNotifier {
  HttpServer? _server;
  WebSocket? _display;
  /// 8-digit pairing code the TV must present. Persisted by the app so a TV pairs once.
  String token;
  DisplayServer({String? token}) : token = token != null && isValidToken(token) ? token : generateToken();
  static String generateToken() => (10000000+Random.secure().nextInt(90000000)).toString();
  static bool isValidToken(String v) => RegExp(r"^[1-9][0-9]{7}$").hasMatch(v);
  /// Replaces the pairing code and disconnects the current TV, which must pair again.
  Future<void> changeToken(String value) async {
    token = value;
    final display=_display;_display=null;
    await display?.close();
    notifyListeners();
  }
  final Map<String, ByteData> _assets = {};
  List<String> addresses = [];
  bool get connected => _display != null;
  int? displayRtt;
  int _id = 0;
  String game = 'tennis';
  int revision = 0;
  Map<String,dynamic> get selection => {'type':'game','game':game,'revision':revision};
  Map<String, dynamic> _latest = {'type':'motion','tracked':false,'calibrated':false,'x':0};
  String? get url => addresses.isEmpty || _server==null ? null : 'http://'+addresses.first+':'+_server!.port.toString()+'/';
  Future<void> start({int port=8787}) async {
    if (_server != null) return;
    final manifest=await AssetManifest.loadFromAssetBundle(rootBundle);
    for (final path in manifest.listAssets().where((v)=>v.startsWith('assets/display/'))) {
      _assets['/'+path.substring('assets/display/'.length)] = await rootBundle.load(path);
    }
    final interfaces=await NetworkInterface.list(type:InternetAddressType.IPv4, includeLoopback:false);
    addresses=interfaces.expand((i)=>i.addresses).map((i)=>i.address).where((a)=>a.startsWith('192.168.')||a.startsWith('10.')||RegExp(r'^172\.(1[6-9]|2\d|3[01])\.').hasMatch(a)).toList();
    _server=await HttpServer.bind(InternetAddress.anyIPv4,port);
    _server!.listen(_handle);
    notifyListeners();
  }
  Future<void> _handle(HttpRequest r) async {
    try {
      if (r.uri.path=='/stream') {
        final origin=r.headers.value('origin'), host=r.headers.value('host');
        if (r.uri.queryParameters['session']!=token || origin!='http://$host' || !WebSocketTransformer.isUpgradeRequest(r)) {
          r.response.statusCode=403; await r.response.close(); return;
        }
        if (_display != null) { r.response.statusCode=409; await r.response.close(); return; }
        final ws=await WebSocketTransformer.upgrade(r); _display=ws; ws.pingInterval=const Duration(seconds:5);
        ws.add(jsonEncode(selection));
        ws.add(jsonEncode({..._latest,'game':game,'revision':revision}));
        ws.listen((data) {
          try {
            final b=jsonDecode(data as String);
            if(b['type']=='ping') ws.add(jsonEncode({'type':'pong','t':b['t']}));
            if(b['type']=='rtt' && b['ms'] is num) {displayRtt=(b['ms'] as num).round();notifyListeners();}
          } catch (_) {}
        },onDone:(){if(_display==ws){_display=null;notifyListeners();}},onError:(Object e){if(_display==ws){_display=null;notifyListeners();}});
        notifyListeners();return;
      }
      if(r.method!='GET'&&r.method!='HEAD'){r.response.statusCode=405;await r.response.close();return;}
      final path=r.uri.path=='/'?'/index.html':r.uri.path;
      final bytes=_assets[path];
      if(bytes==null){r.response.statusCode=404;await r.response.close();return;}
      final mime=path.endsWith('.js')?'text/javascript':path.endsWith('.html')?'text/html':path.endsWith('.css')?'text/css':path.endsWith('.json')?'application/json':path.endsWith('.glb')?'model/gltf-binary':'application/octet-stream';
      r.response.headers.set('Content-Type',mime);
      r.response.headers.set('Cache-Control','no-cache');
      r.response.contentLength=bytes.lengthInBytes;
      if(r.method=='GET')r.response.add(bytes.buffer.asUint8List(bytes.offsetInBytes,bytes.lengthInBytes));
      await r.response.close();
    } catch (_) {try{await r.response.close();}catch(_){}}
  }
  /// [z] is optional court depth (0 = baseline, positive = toward the net); omit it to leave depth to the game.
  void motion({required bool tracked,required bool calibrated,required double x,double? z,double? swing,String stroke='auto',bool guard=false}) {
    _latest={'type':'motion','tracked':tracked,'calibrated':calibrated,'x':x,'z':?z,'guard':tracked&&calibrated&&guard,'game':game,'revision':revision};
    final packet={..._latest,if(swing!=null && tracked && calibrated) 'shot':{'id':++_id,'power':swing,'stroke':stroke}};
    try{_display?.add(jsonEncode(packet));}catch(_){}
  }
  /// Asks the TV to start a fresh match of the current game. Returns false when no TV is connected.
  bool restart() {
    final display=_display;
    if(display==null)return false;
    try{display.add(jsonEncode({'type':'restart','game':game,'revision':revision}));return true;}catch(_){return false;}
  }
  void selectGame(String id) {
    if (!['tennis','fight'].contains(id)||id==game) return;
    game=id;revision++;
    _latest={'type':'motion','tracked':false,'calibrated':false,'x':0,'guard':false,'game':game,'revision':revision};
    try{_display?.add(jsonEncode(selection));_display?.add(jsonEncode(_latest));}catch(_){}
    notifyListeners();
  }
  Future<void> stop() async {
    await _display?.close();_display=null;
    await _server?.close(force:true);_server=null;addresses=[];notifyListeners();
  }
}
