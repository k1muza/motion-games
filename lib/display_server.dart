import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/services.dart';
import 'package:flutter/foundation.dart';

class DisplayServer extends ChangeNotifier {
  HttpServer? _server;
  WebSocket? _display;
  final Map<String, ByteData> _assets = {};
  List<String> addresses = [];
  bool get connected => _display != null;
  int? displayRtt;
  int _id = 0;
  /// Game shown on the phone. The TV only loads it once [gameSelected] is true;
  /// until then it shows a waiting screen.
  String game = 'tennis';
  bool gameSelected = false;
  int revision = 0;
  Map<String,dynamic> get selection => {'type':'game','game':gameSelected?game:null,'revision':revision};
  Map<String, dynamic> _latest = {'type':'motion','tracked':false,'calibrated':false,'x':0};
  /// Per-game options chosen on the phone (e.g. tennis play style and CPU level), forwarded to the TV.
  final Map<String, Map<String, Object>> _options = {};
  /// Last gameplay telemetry reported by the TV (e.g. how a swing was judged), for on-phone diagnostics.
  Map<String, dynamic>? telemetry;
  /// Sends [options] for [gameId] to the TV now and again whenever it reconnects.
  void setOptions(String gameId, Map<String, Object> options) {
    _options[gameId] = Map.of(options);
    _sendOptions(gameId);
  }
  void _sendOptions(String gameId) {
    final o = _options[gameId];
    if (o == null) return;
    try { _display?.add(jsonEncode({'type':'options','game':gameId,'options':o})); } catch (_) {}
  }
  String? get url => addresses.isEmpty || _server==null ? null : 'http://'+addresses.first+':'+_server!.port.toString()+'/';
  Future<void> start({int port=8787}) async {
    if (_server != null) return;
    final manifest=await AssetManifest.loadFromAssetBundle(rootBundle);
    for (final path in manifest.listAssets().where((v)=>v.startsWith('assets/display/'))) {
      _assets['/'+path.substring('assets/display/'.length)] = await rootBundle.load(path);
    }
    // Home-screen artwork shared with the phone UI, used by the TV waiting screen.
    for (final path in manifest.listAssets().where((v)=>v.startsWith('assets/images/'))) {
      _assets['/images/${path.substring('assets/images/'.length)}'] = await rootBundle.load(path);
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
        // No pairing code: intended for a private, trusted Wi-Fi network. The same-origin check still
        // stops other web pages open in the TV's browser from opening the control socket.
        if (origin!='http://$host' || !WebSocketTransformer.isUpgradeRequest(r)) {
          r.response.statusCode=403; await r.response.close(); return;
        }
        if (_display != null) { r.response.statusCode=409; await r.response.close(); return; }
        final ws=await WebSocketTransformer.upgrade(r); _display=ws; ws.pingInterval=const Duration(seconds:5);
        ws.add(jsonEncode(selection));
        for (final id in _options.keys) { _sendOptions(id); }
        if (gameSelected) ws.add(jsonEncode({..._latest,'game':game,'revision':revision}));
        ws.listen((data) {
          try {
            final b=jsonDecode(data as String);
            if(b['type']=='ping') ws.add(jsonEncode({'type':'pong','t':b['t']}));
            if(b['type']=='rtt' && b['ms'] is num) {displayRtt=(b['ms'] as num).round();notifyListeners();}
            if(b['type']=='telemetry' && b['data'] is Map) {telemetry=Map<String,dynamic>.from(b['data'] as Map);notifyListeners();}
          } catch (_) {}
        },onDone:(){if(_display==ws){_display=null;notifyListeners();}},onError:(Object e){if(_display==ws){_display=null;notifyListeners();}});
        notifyListeners();return;
      }
      if(r.method!='GET'&&r.method!='HEAD'){r.response.statusCode=405;await r.response.close();return;}
      final path=r.uri.path=='/'?'/index.html':r.uri.path;
      final bytes=_assets[path];
      if(bytes==null){r.response.statusCode=404;await r.response.close();return;}
      final mime=path.endsWith('.js')?'text/javascript':path.endsWith('.html')?'text/html':path.endsWith('.css')?'text/css':path.endsWith('.json')?'application/json':path.endsWith('.glb')?'model/gltf-binary':path.endsWith('.png')?'image/png':path.endsWith('.jpg')?'image/jpeg':path.endsWith('.ttf')?'font/ttf':'application/octet-stream';
      r.response.headers.set('Content-Type',mime);
      r.response.headers.set('Cache-Control','no-cache');
      r.response.contentLength=bytes.lengthInBytes;
      if(r.method=='GET')r.response.add(bytes.buffer.asUint8List(bytes.offsetInBytes,bytes.lengthInBytes));
      await r.response.close();
    } catch (_) {try{await r.response.close();}catch(_){}}
  }
  /// [z] is optional court depth (0 = baseline, positive = toward the net); omit it to leave depth to the game.
  /// [swingAge] is how long ago (ms) the swing actually happened on the phone, so the display can judge timing.
  void motion({required bool tracked,required bool calibrated,required double x,double? z,double? swing,int swingAge=0,String stroke='auto',bool guard=false}) {
    _latest={'type':'motion','tracked':tracked,'calibrated':calibrated,'x':x,'z':?z,'guard':tracked&&calibrated&&guard,'game':game,'revision':revision};
    final packet={..._latest,if(swing!=null && tracked && calibrated) 'shot':{'id':++_id,'power':swing,'stroke':stroke,'age':swingAge}};
    try{_display?.add(jsonEncode(packet));}catch(_){}
  }
  /// Asks the TV to start a fresh match of the current game. Returns false when no TV is connected.
  bool restart() {
    final display=_display;
    if(display==null||!gameSelected)return false;
    try{display.add(jsonEncode({'type':'restart','game':game,'revision':revision}));return true;}catch(_){return false;}
  }
  void selectGame(String id) {
    if (!['tennis','fight'].contains(id)||(gameSelected&&id==game)) return;
    game=id;gameSelected=true;revision++;
    _latest={'type':'motion','tracked':false,'calibrated':false,'x':0,'guard':false,'game':game,'revision':revision};
    try{_display?.add(jsonEncode(selection));_display?.add(jsonEncode(_latest));}catch(_){}
    notifyListeners();
  }
  Future<void> stop() async {
    await _display?.close();_display=null;
    await _server?.close(force:true);_server=null;addresses=[];notifyListeners();
  }
}
