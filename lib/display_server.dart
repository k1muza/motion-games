import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'package:flutter/services.dart';
import 'package:flutter/foundation.dart';
import 'display_tls.dart';
import 'pad_hub.dart';

class DisplayServer extends ChangeNotifier {
  DisplayServer({
    Future<DisplayTlsMaterial> Function(List<String>)? tlsIssuer,
    Future<List<String>> Function()? addressProvider,
  }) : _tlsIssuer = tlsIssuer ?? DisplayTlsMaterial.issue,
       _addressProvider = addressProvider,
       _enableTls = tlsIssuer != null || Platform.isAndroid;
  final Future<DisplayTlsMaterial> Function(List<String>) _tlsIssuer;
  final Future<List<String>> Function()? _addressProvider;
  final bool _enableTls;
  HttpServer? _server, _secureServer;
  DisplayTlsMaterial? _tls;
  List<String> _secureAddresses = [];
  int _tlsGeneration = 0, _securePort = 8788;
  bool tlsStarting = false;
  String? tlsError;
  bool? displaySecure;
  String wakeLockStatus = 'inactive';
  String? get secureUrl => _secureServer == null || _secureAddresses.isEmpty
      ? null
      : 'https://${_secureAddresses.first}:${_secureServer!.port}/';
  String? get setupUrl =>
      url == null || _tls?.ca.isNotEmpty != true ? null : '${url}setup';
  String? get caFingerprint =>
      _tls?.ca.isNotEmpty == true ? _tls?.fingerprint : null;
  bool get secureControllerReady => _secureServer != null && _tls != null;

  void _resetDisplayStatus() {
    displaySecure = null;
    wakeLockStatus = 'inactive';
    displayAudio = null;
    golfState = const {};
    bowlingReady = false;
    bowlingMode = 'family';
    bowlingPhase = 'idle';
    bowlingEpoch = -1;
    bowlingPlayer = 0;
    bowlingMatchEpoch = -1;
    bowlingTurnEpoch = -1;
  }

  /// The TV page's audio state (`running`, `locked`, `unsupported`, `disabled`), or null before it reports.
  /// A host can let the TV be the only audio renderer while this is `running`.
  String? displayAudio;
  Map<String, dynamic> golfState = const {};
  bool bowlingReady = false;
  String bowlingMode = 'family';
  String bowlingPhase = 'idle';
  int bowlingEpoch = -1;
  int bowlingPlayer = 0;
  int bowlingMatchEpoch = -1;
  int bowlingTurnEpoch = -1;

  Future<List<String>> _lanAddresses() async {
    final interfaces = await NetworkInterface.list(
      type: InternetAddressType.IPv4,
      includeLoopback: false,
    );
    return rankAddresses([
      for (final i in interfaces)
        for (final a in i.addresses) (i.name, a.address),
    ]);
  }

  Future<List<String>> _readAddresses() =>
      _addressProvider?.call() ?? _lanAddresses();

  /// Private IPv4 addresses, most likely reachable from a phone or TV on the home network first.
  /// A computer often has several: Wi-Fi or Ethernet, but also virtual adapters (WSL, Hyper-V, VPNs,
  /// virtual machines), Windows Mobile Hotspot (192.168.137.x, only reachable from devices joined to
  /// that hotspot) and, on a phone, mobile data (which can use 10.x addresses). Shown addresses and
  /// QR codes use the first one, so a virtual or hotspot address must never come before the real LAN.
  static List<String> rankAddresses(List<(String, String)> candidates) {
    bool private(String a) =>
        a.startsWith('192.168.') ||
        a.startsWith('10.') ||
        RegExp(r'^172\.(1[6-9]|2\d|3[01])\.').hasMatch(a);
    int rank(String name, String address) {
      final n = name.toLowerCase();
      if (RegExp(
        r'vethernet|wsl|hyper-v|virtualbox|vbox|vmware|vmnet|docker|tailscale|zerotier|vpn|^tun|^tap|tap-windows|wireguard|utun|bluetooth|loopback',
      ).hasMatch(n))
        return 4;
      if (RegExp(r'rmnet|ccmni|pdp|wwan|cellular|mobile').hasMatch(n)) return 3;
      // Windows Mobile Hotspot / Internet Connection Sharing, and the Wi-Fi Direct virtual adapters behind it.
      if (address.startsWith('192.168.137.') ||
          n.startsWith('local area connection*'))
        return 2;
      if (RegExp(r'wi-?fi|wlan|wireless|ethernet|^eth|^en\d|^wl').hasMatch(n))
        return 0;
      return 1;
    }

    final seen = <String>{};
    final ranked = [
      for (final (name, address) in candidates)
        if (private(address) && seen.add(address))
          (rank(name, address), address),
    ];
    // Stable: interfaces of equal rank keep the operating system's order.
    final ordered = [
      for (var i = 0; i < ranked.length; i++) (ranked[i].$1, i, ranked[i].$2),
    ]..sort((a, b) => a.$1 != b.$1 ? a.$1 - b.$1 : a.$2 - b.$2);
    return [for (final r in ordered) r.$3];
  }

  /// The address used in [url] (and so in QR codes), when the player picked one; else the best-ranked.
  String? preferredAddress;
  String? get host => addresses.isEmpty
      ? null
      : addresses.contains(preferredAddress)
      ? preferredAddress
      : addresses.first;

  // Renew the short-lived leaf when the IP changes or expiry approaches.
  Future<void> refreshSecure({bool force = false}) async {
    if (!_enableTls || _server == null || tlsStarting) return;
    final generation = ++_tlsGeneration;
    tlsStarting = true;
    tlsError = null;
    notifyListeners();
    try {
      final current = await _readAddresses();
      if (generation != _tlsGeneration || _server == null) return;
      addresses = current;
      if (current.isEmpty) throw StateError('Connect to private Wi-Fi.');
      if (!force &&
          _secureServer != null &&
          setEquals(current.toSet(), _secureAddresses.toSet()) &&
          (_tls?.expiresAt ?? 0) >
              DateTime.now()
                  .add(const Duration(days: 1))
                  .millisecondsSinceEpoch)
        return;
      final material = await _tlsIssuer(current);
      if (generation != _tlsGeneration || _server == null) return;
      final previous = _secureServer;
      _secureServer = null;
      _tls = null;
      _secureAddresses = [];
      if (displaySecure == true) {
        final display = _display;
        _display = null;
        _resetDisplayStatus();
        unawaited(display?.close());
      }
      await previous?.close(force: true);
      if (generation != _tlsGeneration || _server == null) return;
      final secure = await HttpServer.bindSecure(
        InternetAddress.anyIPv4,
        _securePort,
        material.context,
      );
      if (generation != _tlsGeneration || _server == null) {
        await secure.close(force: true);
        return;
      }
      _secureServer = secure;
      _tls = material;
      _secureAddresses = List.of(current);
      secure.listen((r) => _handle(r, secure: true));
    } catch (e) {
      if (generation == _tlsGeneration) {
        tlsError = Platform.isAndroid
            ? 'Secure TV unavailable: $e'
            : 'Secure companion pairing unavailable: $e';
      }
    } finally {
      if (generation == _tlsGeneration) {
        tlsStarting = false;
        notifyListeners();
      }
    }
  }

  WebSocket? _display;
  final Map<String, ByteData> _assets = {};
  final Map<String, String> _streamedGolfAssets = {};

  /// Browser phone controllers (`/pad`), when the host app offers them (Windows desktop).
  PadHub? pads;

  /// The shared browser/companion pairing URL for [player], or null before the
  /// secure companion endpoint is ready on platforms that provide one.
  String? padUrl(int player) {
    final base = url;
    final hub = pads;
    final fingerprint = _tls?.serverFingerprint;
    if (base == null || hub == null) return null;
    if (_enableTls &&
        (_secureServer == null || fingerprint == null || _tls == null)) {
      return null;
    }
    return Uri.parse(base)
        .replace(
          path: '/pad',
          queryParameters: {
            'k': hub.slots[player].token,
            if (_enableTls) 'fp': fingerprint!,
            if (_enableTls) 'sp': '${_secureServer!.port}',
          },
        )
        .toString();
  }

  List<String> addresses = [];
  bool _castReserved = false;
  String? _dashToken;
  bool get dashCastReserved => _dashToken != null;
  void Function(Map<String, dynamic>)? _castSend;
  bool get browserConnected => _display != null;
  bool get castReserved => _castReserved;
  bool get connected => browserConnected || _castSend != null;
  final String hostSession = List.generate(
    4,
    (_) => Random.secure().nextInt(1 << 30).toRadixString(16),
  ).join('-');

  // A single authoritative TV. Reserve Cast before launching so the browser
  // cannot reconnect and compete for the live command stream.
  void reserveCast() {
    _dashToken = null;
    _castReserved = true;
    final previous = _display;
    _display = null;
    unawaited(previous?.close());
    displayRtt = null;
    telemetry = null;
    _resetDisplayStatus();
    notifyListeners();
  }

  /// DashCast transports gameplay through the existing browser WebSocket.
  /// Its private, per-session URL token distinguishes it from stale browser tabs.
  void reserveDashCast() {
    reserveCast();
    _dashToken = List.generate(
      6,
      (_) => Random.secure().nextInt(1 << 30).toRadixString(16).padLeft(8, '0'),
    ).join();
    _dashPageLoaded = false;
    _dashFiles = 0;
    _dashSocketTried = false;
    _dashRejected = null;
    _dashClient = null;
    notifyListeners();
  }

  /// Re-reads this phone's LAN addresses; DHCP renewals and Wi-Fi
  /// reconnects (with randomized MACs) change them while the app runs.
  Future<void> refreshAddresses() async {
    if (_server == null) return;
    final current = await _readAddresses();
    if (_server == null || listEquals(current, addresses)) return;
    addresses = current;
    notifyListeners();
  }

  // What the TV has fetched since DashCast was reserved, to explain a page
  // that never connects. Only counts, a client address and a short reason.
  bool _dashPageLoaded = false, _dashSocketTried = false;
  int _dashFiles = 0;
  String? _dashRejected, _dashClient;

  void _noteDashRequest(HttpRequest r, bool secure) {
    final path = r.uri.path;
    _dashClient ??= r.connectionInfo?.remoteAddress.address;
    if (path == '/stream') {
      _dashSocketTried = true;
    } else if ((path == '/' || path == '/index.html') &&
        r.uri.queryParameters['dash'] == _dashToken) {
      _dashPageLoaded = true;
    } else {
      _dashFiles++;
    }
  }

  /// A one-line account of how far the DashCast page got.
  String get dashCastDiagnosis {
    final from = _dashClient == null ? '' : ' (from $_dashClient)';
    if (!_dashPageLoaded && _dashFiles == 0 && !_dashSocketTried) {
      return 'The TV never requested the game page from this phone. DashCast may be unable to open local HTTP pages on this TV, or the TV cannot reach the phone.';
    }
    if (_dashRejected != null)
      return 'The TV opened the page$from but its game connection was refused: $_dashRejected.';
    if (!_dashSocketTried) {
      return 'The TV loaded the page$from (${_dashPageLoaded ? 'page' : 'no page'}, $_dashFiles files) but never opened the game connection. Its browser may not support this page.';
    }
    return 'The TV tried to open the game connection$from but it did not stay connected.';
  }

  /// The page URL for DashCast. [local] is this phone's end of the socket
  /// used to reach the TV. Preference: [local] when it is a listed LAN
  /// address; else a listed address on the TV's subnet ([peer]); else any
  /// usable [local] (the server listens on every IPv4 interface, e.g. a
  /// VPN); else the first listed address.
  String? dashCastUrl(InternetAddress local, {String? peer}) {
    final token = _dashToken, host = _server;
    if (token == null || host == null) return null;
    final usable = _usableIPv4(local);
    final chosen =
        (usable != null && addresses.contains(usable) ? usable : null) ??
        _sameSubnet(peer) ??
        usable ??
        (addresses.isEmpty ? null : addresses.first);
    if (chosen == null) return null;
    return Uri(
      scheme: 'http',
      host: chosen,
      port: host.port,
      path: '/',
      queryParameters: {'dash': token},
    ).toString();
  }

  static String? _usableIPv4(InternetAddress a) {
    var raw = a.rawAddress;
    // IPv4-mapped IPv6 (::ffff:a.b.c.d) from a dual-stack socket.
    if (a.type == InternetAddressType.IPv6 &&
        raw.length == 16 &&
        raw.sublist(0, 10).every((b) => b == 0) &&
        raw[10] == 0xff &&
        raw[11] == 0xff) {
      raw = raw.sublist(12);
    } else if (a.type != InternetAddressType.IPv4) {
      return null;
    }
    final ip = InternetAddress.fromRawAddress(raw);
    if (ip.isLoopback) return ip.address; // Tests and same-device receivers.
    if (ip.isLinkLocal || raw.every((b) => b == 0) || raw[0] >= 224)
      return null;
    return ip.address;
  }

  String? _sameSubnet(String? peer) {
    final p = peer == null ? null : InternetAddress.tryParse(peer);
    if (p == null || p.type != InternetAddressType.IPv4) return null;
    final prefix = p.address.substring(0, p.address.lastIndexOf('.') + 1);
    for (final a in addresses) {
      if (a.startsWith(prefix)) return a;
    }
    return null;
  }

  void attachCast(void Function(Map<String, dynamic>) send) {
    _castSend = send;
    displayRtt = null;
    _resetDisplayStatus();
    wakeLockStatus = 'cast';
    notifyListeners();
    syncCast();
  }

  void detachCast() {
    _castSend = null;
    displayRtt = null;
    _resetDisplayStatus();
    if (_castReserved) notifyListeners();
  }

  void releaseCast() {
    if (_dashToken != null) {
      final display = _display;
      _display = null;
      unawaited(display?.close());
      _dashToken = null;
    }
    _castSend = null;
    _castReserved = false;
    displayRtt = null;
    _resetDisplayStatus();
    notifyListeners();
  }

  void syncCast() {
    final send = _castSend;
    if (send == null) return;
    send(selection);
    for (final entry in _options.entries) {
      send({'type': 'options', 'game': entry.key, 'options': entry.value});
    }
    // Never replay a swing or stale live tracking on reconnection.
    if (gameSelected)
      send({..._latest, 'tracked': false, 'game': game, 'revision': revision});
    if (gameSelected && _paused) send(_pausePacket);
  }

  bool _send(Map<String, dynamic> packet) {
    try {
      if (_castSend != null) {
        _castSend!(packet);
        return true;
      }
      final display = _display;
      if (display == null) return false;
      display.add(jsonEncode(packet));
      return true;
    } catch (_) {
      return false;
    }
  }

  void receiveCast(Map<String, dynamic> packet) {
    if (_castSend == null) return;
    _receive(packet, (p) => _castSend?.call(p));
  }

  void _receive(
    Map<String, dynamic> b,
    void Function(Map<String, dynamic>) reply,
  ) {
    if (b['type'] == 'ping' && b['t'] is num)
      reply({'type': 'pong', 't': b['t']});
    if (b['type'] == 'rtt' && b['ms'] is num) {
      final ms = (b['ms'] as num).round();
      if (ms >= 0 && ms <= 10000) {
        displayRtt = ms;
        notifyListeners();
      }
    }
    if (b['type'] == 'wakeLock' &&
        browserConnected &&
        [
          'active',
          'inactive',
          'pending',
          'insecure',
          'unsupported',
          'denied',
          'released',
        ].contains(b['status'])) {
      final status = displaySecure == true ? b['status'] as String : 'insecure';
      if (wakeLockStatus != status) {
        wakeLockStatus = status;
        notifyListeners();
      }
    }
    if (b['type'] == 'audio' &&
        b['state'] is String &&
        const [
          'running',
          'locked',
          'unsupported',
          'disabled',
        ].contains(b['state'])) {
      if (displayAudio != b['state']) {
        displayAudio = b['state'] as String;
        notifyListeners();
      }
    }
    if (b['type'] == 'golf-state' &&
        game == 'golf' &&
        b['game'] == 'golf' &&
        b['revision'] == revision &&
        b['state'] is Map) {
      golfState = Map<String, dynamic>.from(b['state'] as Map);
      notifyListeners();
    }
    if (b['type'] == 'bowling-state' &&
        b['game'] == 'bowling' &&
        b['revision'] == revision &&
        b['state'] is Map) {
      final state = b['state'] as Map;
      final phase = state['phase'] is String
          ? state['phase'] as String
          : 'idle';
      final mode = const ['little', 'family', 'pro'].contains(state['mode'])
          ? state['mode'] as String
          : 'family';
      final epoch = (state['epoch'] as num?)?.toInt() ?? -1;
      final player = ((state['player'] as num?)?.toInt() ?? 0)
          .clamp(0, 3)
          .toInt();
      final matchEpoch = (state['matchEpoch'] as num?)?.toInt() ?? -1;
      final turnEpoch = (state['turnEpoch'] as num?)?.toInt() ?? epoch;
      final ready = state['ready'] == true && phase == 'aim' && !_paused;
      if (bowlingReady != ready ||
          bowlingMode != mode ||
          bowlingPhase != phase ||
          bowlingEpoch != epoch ||
          bowlingPlayer != player ||
          bowlingMatchEpoch != matchEpoch ||
          bowlingTurnEpoch != turnEpoch) {
        bowlingReady = ready;
        bowlingMode = mode;
        bowlingPhase = phase;
        bowlingEpoch = epoch;
        bowlingPlayer = player;
        bowlingMatchEpoch = matchEpoch;
        bowlingTurnEpoch = turnEpoch;
        notifyListeners();
      }
    }
    if (b['type'] == 'telemetry' && b['data'] is Map) {
      telemetry = Map<String, dynamic>.from(b['data'] as Map);
      notifyListeners();
    }
  }

  int? displayRtt;
  int _id = 0;

  /// Game shown on the phone. The TV only loads it once [gameSelected] is true;
  /// until then it shows a waiting screen.
  String game = 'tennis';
  bool gameSelected = false;
  int revision = 0;

  /// Which player's point of view the TV renders (`p2`: Smash Tennis from Player 2's end, fed by
  /// [mirror] snapshots of a match simulated elsewhere). Null for the normal, playable game.
  String? view;
  Map<String, dynamic> get selection => {
    'type': 'game',
    'game': gameSelected ? game : null,
    'revision': revision,
    'hostSession': hostSession,
    if (gameSelected && view != null) 'view': view,
  };
  Map<String, dynamic> _latest = {
    'type': 'motion',
    'tracked': false,
    'calibrated': false,
    'x': 0,
  };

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
    _send({'type': 'options', 'game': gameId, 'options': o});
  }

  String? get url =>
      host == null || _server == null ? null : 'http://$host:${_server!.port}/';
  Future<void> start({int port = 8787, int? securePort}) async {
    if (_server != null) return;
    final manifest = await AssetManifest.loadFromAssetBundle(rootBundle);
    for (final path in manifest.listAssets().where(
      (v) => v.startsWith('assets/display/'),
    )) {
      final route = '/${path.substring('assets/display/'.length)}';
      if (route.startsWith('/games/golf/holes/') && route.endsWith('.glb')) {
        _streamedGolfAssets[route] = path;
      } else {
        _assets[route] = await rootBundle.load(path);
      }
    }
    // Home-screen artwork shared with the phone UI, used by the TV waiting screen.
    for (final path in manifest.listAssets().where(
      (v) => v.startsWith('assets/images/'),
    )) {
      _assets['/images/${path.substring('assets/images/'.length)}'] =
          await rootBundle.load(path);
    }
    addresses = await _readAddresses();
    _securePort = securePort ?? (port == 0 ? 0 : 8788);
    _server = await HttpServer.bind(InternetAddress.anyIPv4, port);
    _server!.listen((r) => _handle(r, secure: false));
    notifyListeners();
    if (Platform.isAndroid) {
      await refreshSecure();
    } else if (_enableTls) {
      // Both clients use the same HTTP pairing URL. The QR appears as soon as
      // its pinned TLS endpoint is ready for the Companion WebView to upgrade it.
      unawaited(refreshSecure());
    }
  }

  Future<void> _handle(HttpRequest r, {required bool secure}) async {
    try {
      if (_dashToken != null) _noteDashRequest(r, secure);
      if (r.uri.path == '/pad-stream') {
        final hub = pads;
        if (hub == null) {
          r.response.statusCode = 404;
          await r.response.close();
          return;
        }
        await hub.accept(r, secure: secure);
        return;
      }
      if (r.uri.path == '/stream') {
        final origin = r.headers.value('origin'),
            host = r.headers.value('host');
        // No pairing code: intended for a private, trusted Wi-Fi network. The same-origin check still
        // stops other web pages open in the TV's browser from opening the control socket.
        if (origin != '${secure ? 'https' : 'http'}://$host' ||
            !WebSocketTransformer.isUpgradeRequest(r)) {
          if (_dashToken != null)
            _dashRejected =
                'origin ${origin ?? 'missing'} for host ${host ?? 'missing'}';
          r.response.statusCode = 403;
          await r.response.close();
          return;
        }
        final token = r.uri.queryParameters['dash'];
        bool permitted() => _castReserved
            ? _dashToken != null && token == _dashToken && !secure
            : token == null;
        if (_display != null || !permitted()) {
          if (_dashToken != null) {
            _dashRejected = _display != null
                ? 'another display is connected'
                : secure
                ? 'secure connection'
                : token == null
                ? 'no session token'
                : 'stale session token';
          }
          r.response.statusCode = 409;
          await r.response.close();
          return;
        }
        final ws = await WebSocketTransformer.upgrade(r);
        if (!permitted() || _display != null) {
          await ws.close();
          return;
        }
        _display = ws;
        displaySecure = secure;
        wakeLockStatus = secure ? 'pending' : 'insecure';
        ws.pingInterval = const Duration(seconds: 5);
        ws.add(jsonEncode(selection));
        for (final id in _options.keys) {
          _sendOptions(id);
        }
        if (gameSelected)
          ws.add(jsonEncode({..._latest, 'game': game, 'revision': revision}));
        if (gameSelected && _paused) ws.add(jsonEncode(_pausePacket));
        ws.listen(
          (data) {
            try {
              final b = jsonDecode(data as String);
              if (_display == ws && b is Map<String, dynamic>)
                _receive(b, (p) => ws.add(jsonEncode(p)));
            } catch (_) {}
          },
          onDone: () {
            if (_display == ws) {
              _display = null;
              _resetDisplayStatus();
              notifyListeners();
            }
          },
          onError: (Object e) {
            if (_display == ws) {
              _display = null;
              _resetDisplayStatus();
              notifyListeners();
            }
          },
        );
        notifyListeners();
        return;
      }
      if (r.method != 'GET' && r.method != 'HEAD') {
        r.response.statusCode = 405;
        await r.response.close();
        return;
      }
      if (r.uri.path == '/setup' || r.uri.path == '/motion-games-ca.crt') {
        final material = _tls;
        final target = secureUrl;
        if (material == null || target == null || material.ca.isEmpty) {
          r.response.statusCode = 404;
          await r.response.close();
          return;
        }
        r.response.headers.set('Cache-Control', 'no-store');
        r.response.headers.set('X-Content-Type-Options', 'nosniff');
        if (r.uri.path.endsWith('.crt')) {
          // Public DER certificate only. No private key is served.
          r.response.headers.set('Content-Type', 'application/x-x509-ca-cert');
          r.response.headers.set(
            'Content-Disposition',
            'attachment; filename="motion-games-ca.crt"',
          );
          r.response.contentLength = material.ca.length;
          if (r.method == 'GET') r.response.add(material.ca);
        } else {
          r.response.headers.contentType = ContentType.html;
          if (r.method == 'GET')
            r.response.write(_setupPage(target, material.fingerprint));
        }
        await r.response.close();
        return;
      }
      final path = r.uri.path == '/'
          ? '/index.html'
          : r.uri.path == '/pad' && pads != null
          ? '/pad.html'
          : r.uri.path;
      final golfAsset = _streamedGolfAssets[path];
      final bytes =
          _assets[path] ??
          (golfAsset == null ? null : await rootBundle.load(golfAsset));
      if (bytes == null) {
        r.response.statusCode = 404;
        await r.response.close();
        return;
      }
      // Controller pages receive the native JavaScript capability bridge in the
      // companion WebView. Keep them frame-free and same-origin so a third-party
      // frame or script cannot inherit that bridge. Ordinary browser touch input
      // remains available on the existing /pad route.
      if (r.uri.path == '/pad' || path == '/pad.html') {
        final host = r.headers.value('host') ?? '';
        final socketScheme = secure ? 'wss' : 'ws';
        final socketSource =
            RegExp(r'^[A-Za-z0-9.:[\]-]+(:\d+)?$').hasMatch(host)
            ? '$socketScheme://$host'
            : '';
        r.response.headers.set('X-Frame-Options', 'DENY');
        r.response.headers.set(
          'Content-Security-Policy',
          "default-src 'self'; base-uri 'self'; form-action 'self'; object-src 'none'; frame-src 'none'; child-src 'none'; frame-ancestors 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' blob:; connect-src 'self'${socketSource.isEmpty ? '' : ' $socketSource'}",
        );
      }
      final mime = (path.endsWith('.js') || path.endsWith('.mjs'))
          ? 'text/javascript'
          : path.endsWith('.html')
          ? 'text/html'
          : path.endsWith('.css')
          ? 'text/css'
          : path.endsWith('.json')
          ? 'application/json'
          : path.endsWith('.glb')
          ? 'model/gltf-binary'
          : path.endsWith('.png')
          ? 'image/png'
          : path.endsWith('.jpg')
          ? 'image/jpeg'
          : path.endsWith('.ttf')
          ? 'font/ttf'
          : path.endsWith('.ogg')
          ? 'audio/ogg'
          : path.endsWith('.mp3')
          ? 'audio/mpeg'
          : path.endsWith('.wav')
          ? 'audio/wav'
          : 'application/octet-stream';
      r.response.headers.set('Content-Type', mime);
      r.response.headers.set('Cache-Control', 'no-cache');
      r.response.contentLength = bytes.lengthInBytes;
      if (r.method == 'GET')
        r.response.add(
          bytes.buffer.asUint8List(bytes.offsetInBytes, bytes.lengthInBytes),
        );
      await r.response.close();
    } catch (_) {
      try {
        await r.response.close();
      } catch (_) {}
    }
  }

  /// [z] is optional court depth (0 = baseline, positive = toward the net); omit it to leave depth to the game.
  /// [swingAge] is how long ago (ms) the swing actually happened on the phone, so the display can judge timing.
  /// [p2] is the second player in a same-camera duel. Its presence (even untracked) tells the game
  /// that player 2 is camera-controlled; omit it for one-player input.
  void motion({
    required bool tracked,
    required bool calibrated,
    required double x,
    double? z,
    double? swing,
    int swingAge = 0,
    String stroke = 'auto',
    bool guard = false,
    Map<String, double>? bowling,
    ({
      bool tracked,
      bool calibrated,
      double x,
      double? swing,
      int swingAge,
      bool guard,
    })?
    p2,
  }) {
    final second = p2 == null
        ? null
        : {
            'tracked': p2.tracked,
            'calibrated': p2.calibrated,
            'x': p2.x,
            'guard': p2.tracked && p2.calibrated && p2.guard,
          };
    _latest = {
      'type': 'motion',
      'tracked': tracked,
      'calibrated': calibrated,
      'x': x,
      'z': ?z,
      'guard': tracked && calibrated && guard,
      'p2': ?second,
      if (bowling != null && game == 'bowling') 'bowling': bowling,
      'game': game,
      'revision': revision,
    };
    final packet = {
      ..._latest,
      if (swing != null && tracked && calibrated)
        'shot': {
          'id': ++_id,
          'power': swing,
          'stroke': stroke,
          'age': swingAge,
        },
      if (second != null)
        'p2': {
          ...second,
          if (p2!.swing != null && p2.tracked && p2.calibrated)
            'shot': {
              'id': ++_id,
              'power': p2.swing,
              'stroke': 'auto',
              'age': p2.swingAge,
            },
        },
    };
    _send(packet);
  }

  /// Forwards a motion packet recognised elsewhere (the Windows desktop host runs pose recognition
  /// in its own page) under this server's game and revision. A swing gets this server's next shot
  /// id, so the TV's duplicate check stays consistent across reconnections.
  void relayMotion(Map<String, dynamic> p) {
    final tracked = p['tracked'] == true,
        calibrated = p['calibrated'] == true,
        live = tracked && calibrated;
    final z = p['z'], move = p['move'], shot = p['shot'];
    final p2 = p['p2'] is Map
        ? Map<String, dynamic>.from(p['p2'] as Map)
        : null;
    final second = p2 == null ? null : _relayPlayer(p2);
    _latest = {
      'type': 'motion',
      'tracked': tracked,
      'calibrated': calibrated,
      'x': (p['x'] as num?)?.toDouble() ?? 0,
      if (z is num) 'z': z.toDouble(),
      'guard': live && p['guard'] == true,
      if (move is String) 'move': move,
      if (p['pad'] == true) 'pad': true,
      'p2': ?second,
      'game': game,
      'revision': revision,
      if (game == 'golf' && p['golf'] is Map) 'golf': p['golf'],
      if (game == 'bowling') ...{
        if (p['controllerMode'] is String)
          'controllerMode': p['controllerMode'],
        if (p['controllerSlot'] is int) 'controllerSlot': p['controllerSlot'],
        if (p['padSlot'] is int) 'padSlot': p['padSlot'],
        if (p['bowling'] is Map) 'bowling': p['bowling'],
      },
    };
    final p2Shot = p2?['shot'];
    final p2Advance = p2?['advance'];
    _send({
      ..._latest,
      if (shot is Map && live)
        'shot': game == 'bowling'
            ? Map<String, dynamic>.from(shot)
            : {...Map<String, dynamic>.from(shot), 'id': ++_id},
      if (p['advance'] is Map && live)
        'advance': game == 'bowling'
            ? Map<String, dynamic>.from(p['advance'] as Map)
            : {...Map<String, dynamic>.from(p['advance'] as Map), 'id': ++_id},
      if (second != null)
        'p2': {
          ...second,
          if (p2Shot is Map &&
              second['tracked'] == true &&
              second['calibrated'] == true)
            'shot': game == 'bowling'
                ? Map<String, dynamic>.from(p2Shot)
                : {...Map<String, dynamic>.from(p2Shot), 'id': ++_id},
          if (p2Advance is Map &&
              second['tracked'] == true &&
              second['calibrated'] == true)
            'advance': game == 'bowling'
                ? Map<String, dynamic>.from(p2Advance)
                : {...Map<String, dynamic>.from(p2Advance), 'id': ++_id},
        },
    });
  }

  static Map<String, dynamic> _relayPlayer(Map<String, dynamic> p) {
    final tracked = p['tracked'] == true,
        calibrated = p['calibrated'] == true,
        move = p['move'];
    return {
      'tracked': tracked,
      'calibrated': calibrated,
      'x': (p['x'] as num?)?.toDouble() ?? 0,
      'guard': tracked && calibrated && p['guard'] == true,
      if (move is String) 'move': move,
      if (p['pad'] == true) 'pad': true,
      if (p['padSlot'] is int) 'padSlot': p['padSlot'],
      if (p['controllerSlot'] is int) 'controllerSlot': p['controllerSlot'],
      if (p['bowling'] is Map) 'bowling': p['bowling'],
    };
  }

  /// Forwards one snapshot of a match simulated elsewhere to a TV showing it from another [view].
  void mirror(Map<String, dynamic> data) {
    if (!gameSelected || view == null) return;
    _send({'type': 'mirror', 'game': game, 'revision': revision, 'data': data});
  }

  bool _paused = false;
  Map<String, dynamic> get _pausePacket => {
    'type': 'pause',
    'game': game,
    'paused': _paused,
  };

  /// Freezes or resumes the match on the TV (games that support pausing).
  void pause(bool paused) {
    _paused = paused;
    if (gameSelected) _send(_pausePacket);
  }

  /// Returns the TV to its waiting screen.
  void clearGame() {
    if (!gameSelected) return;
    gameSelected = false;
    _paused = false;
    revision++;
    view = null;
    _latest = {
      'type': 'motion',
      'tracked': false,
      'calibrated': false,
      'x': 0,
      'guard': false,
    };
    _send(selection);
    notifyListeners();
  }

  /// Asks the TV to start a fresh match of the current game. Returns false when no TV is connected.
  bool restart() {
    if (!connected || !gameSelected) return false;
    return _send({'type': 'restart', 'game': game, 'revision': revision});
  }

  void selectGame(String id, {String? view}) {
    if (!['tennis', 'fight', 'bowling', 'golf'].contains(id) ||
        (gameSelected && id == game && view == this.view))
      return;
    golfState = const {};
    game = id;
    gameSelected = true;
    revision++;
    _paused = false;
    this.view = view;
    _latest = {
      'type': 'motion',
      'tracked': false,
      'calibrated': false,
      'x': 0,
      'guard': false,
      'game': game,
      'revision': revision,
    };
    _send(selection);
    _send(_latest);
    notifyListeners();
  }

  Future<void> stop() async {
    ++_tlsGeneration;
    tlsStarting = false;
    final http = _server, https = _secureServer, display = _display;
    _server = null;
    _secureServer = null;
    _display = null;
    _dashToken = null;
    _castReserved = false;
    _tls = null;
    _secureAddresses = [];
    addresses = [];
    tlsError = null;
    _resetDisplayStatus();
    await display?.close();
    await https?.close(force: true);
    await http?.close(force: true);
    notifyListeners();
  }

  String _setupPage(String target, String fingerprint) {
    final url = const HtmlEscape().convert(target),
        fp = const HtmlEscape().convert(fingerprint);
    return '<!doctype html><html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1"><title>Motion Games secure TV</title>'
        '<style>body{font:20px system-ui,sans-serif;background:#0a1f3d;color:white;margin:5vw;line-height:1.5}'
        'a{color:#8be6ff}code{overflow-wrap:anywhere}li{margin:1em 0}</style></head><body>'
        '<h1>Keep your TV awake</h1><p>Install this phone’s public CA certificate once on your TV.</p>'
        '<ol><li>Compare the SHA-256 fingerprint with the fingerprint in Motion Games on your phone: '
        '<p><code>$fp</code></p></li><li><a href="/motion-games-ca.crt">Get the CA certificate (.crt)</a>. '
        'If your TV cannot save the file, use a USB drive to transfer the certificate.</li>'
        '<li>In Android TV settings, find Security / Credentials / Install CA certificate (names vary). '
        'Verify the certificate fingerprint in the installer or on a trusted computer before trusting it. '
        'A trusted CA can validate more than this app; install only on your own devices.</li>'
        '<li>Close any old HTTP gameplay tab, then <a href="$url">open the secure TV display</a>. '
        'Do not bypass certificate warnings.</li></ol>'
        '<p>Wake lock requires browser support and cannot override the TV firmware sleep timer. '
        'Remove the CA from TV settings if you stop using this phone.</p></body></html>';
  }
}
