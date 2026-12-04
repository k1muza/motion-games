import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import '../display_server.dart';
import 'cast_store.dart';
import 'cast.dart';
import 'cast_channel.dart';
import 'cast_discovery.dart';

/// Casts the game display with the Cast v2 protocol from Dart.
///
/// DashCast is the default: launch a third-party receiver with a local URL,
/// then let the existing browser WebSocket carry all gameplay. An optional
/// custom receiver instead uses [motionCastNamespace] for gameplay.
///
/// Recovery:
/// * a dropped or silent link is retried with backoff for [giveUpAfter],
///   rejoining the receiver that is still running on the TV;
/// * a new address for the same device (DHCP, Wi-Fi roam) is picked up from
///   discovery while retrying;
/// * after an app restart, [recoverLastSession] rejoins a receiver that is
///   still showing this phone's map;
/// * if someone stops the receiver or opens another app on the TV, casting
///   ends instead of taking the TV back.
///
/// DashCast differs once the page URL is sent: `force: true` replaces the
/// DashCast receiver with the game page, so the Cast control link may close
/// or stop listing DashCast's namespace. The page's WebSocket is then the
/// liveness signal. Losing the control link never releases a connected
/// page; the session ends when the page stays away for [dashPageTimeout]
/// or the user stops casting (which reopens a link to send STOP).
class IoCastController extends CastController {
  IoCastController({
    required this.feed,
    required this.discovery,
    required this.store,
    this.appId = castAppId,
    this.connector = secureCastConnector,
    this.pingEvery = const Duration(seconds: 5),
    this.deadAfter = const Duration(seconds: 16),
    this.retryDelays = const [
      Duration(seconds: 1),
      Duration(seconds: 2),
      Duration(seconds: 4),
      Duration(seconds: 8),
      Duration(seconds: 15),
    ],
    this.giveUpAfter = const Duration(minutes: 3),
    this.launchTimeout = const Duration(seconds: 30),
    this.recoverWithin = const Duration(hours: 2),
    this.recoverScanFor = const Duration(seconds: 10),
    this.dashPageTimeout = const Duration(seconds: 25),
  });

  final DisplayServer feed;
  final CastDiscovery discovery;
  final CastSessionStore store;
  final String appId;
  bool get isDashCast => appId == dashCastAppId;
  String? _loadedDashUrl, _loadedDashSession;
  Timer? _dashTimeout;
  bool _dashPageConnected = false;
  final CastConnector connector;
  final Duration pingEvery;
  final Duration deadAfter;
  final List<Duration> retryDelays;
  final Duration giveUpAfter;
  final Duration launchTimeout;
  final Duration recoverWithin;
  final Duration recoverScanFor;
  final Duration dashPageTimeout;

  /// True once DashCast has been told to open the game page. From then on
  /// the Cast control link is optional.
  bool get _dashLoaded => isDashCast && _loadedDashUrl != null;

  static const storeKey = 'castDevice';

  // Discovery
  final _found = <String, CastDevice>{};
  StreamSubscription<List<CastDevice>>? _discoverySub;
  int _scanHolds = 0;

  // Session
  CastDevice? _device;
  CastStatus _status = CastStatus.idle;
  String? _error;
  CastChannel? _channel;
  StreamSubscription<CastMessage>? _channelSub;
  String? _transportId;

  /// The receiver session this phone started (or rejoined); kept while
  /// reconnecting so another phone's session is never adopted.
  String? _session;

  /// Sessions this phone started, by device, so picking the same TV again
  /// rejoins instead of restarting.
  final _owned = <String, String>{};
  bool _wanted = false;
  bool _feedHeld = false;
  bool _reconnectScan = false;
  int _epoch = 0;
  int _attempt = 0;
  DateTime? _lostAt;
  Timer? _retry;
  Timer? _ending;
  bool _disposed = false;

  @override
  List<CastDevice> get devices =>
      _found.values.where((d) => d.video).toList()
        ..sort((a, b) => a.name.toLowerCase().compareTo(b.name.toLowerCase()));
  @override
  bool get scanning => _scanHolds > 0;
  @override
  CastDevice? get device => _device;
  @override
  CastStatus get status => isDashCast && _status == CastStatus.connected && !feed.browserConnected
      ? CastStatus.connecting : _status;
  @override
  String? get error => _error;

  // ---------------------------------------------------------------- scanning

  @override
  void startScan() {
    if (_disposed) return;
    if (_scanHolds++ > 0) return;
    _discoverySub = discovery.devices.listen(_onDevices);
    unawaited(discovery.start());
    notifyListeners();
  }

  @override
  void stopScan({bool notify = true}) {
    if (_scanHolds == 0) return;
    if (--_scanHolds > 0) return;
    unawaited(_discoverySub?.cancel());
    _discoverySub = null;
    unawaited(discovery.stop());
    _found.clear();
    if (!_disposed && notify) notifyListeners();
  }

  void _onDevices(List<CastDevice> list) {
    _found
      ..clear()
      ..addEntries(list.map((d) => MapEntry(d.id, d)));
    // Follow the device we cast to if its address changed.
    final current = _device;
    final seen = current == null ? null : _found[current.id];
    if (current != null &&
        seen != null &&
        (seen.host != current.host || seen.port != current.port)) {
      _device = current.withAddress(seen.host, seen.port);
      if (_status == CastStatus.reconnecting) _retryNow();
    }
    notifyListeners();
  }

  // ------------------------------------------------------------- public API

  @override
  Future<void> connect(CastDevice device) async {
    if (_disposed) return;
    if (isDashCast) await feed.refreshAddresses();
    if (_disposed) return;
    if (isDashCast && feed.url == null) {
      _error = 'Connect to private Wi-Fi and start the TV browser server first.';
      notifyListeners();
      return;
    }
    if (_device?.id == device.id &&
        (_status == CastStatus.connected || _status == CastStatus.connecting)) {
      return;
    }
    if (_status != CastStatus.idle) await _stopCasting(stopApp: true);
    final epoch = ++_epoch;
    _device = device;
    _wanted = true;
    _error = null;
    _status = CastStatus.connecting;
    _holdFeed();
    notifyListeners();
    await _open(epoch, _Mode.start);
  }

  @override
  Future<void> disconnect() => _stopCasting(stopApp: true);

  @override
  Future<void> resumeFromBackground() async {
    if (_disposed || !_wanted) return;
    if (_status == CastStatus.reconnecting) {
      _lostAt = DateTime.now();
      _attempt = 0;
      _retryNow();
      return;
    }
    final ch = _channel;
    if (_status != CastStatus.connected || ch == null) return;
    // Sockets often die silently while the app is suspended; ask the device.
    try {
      final status = await ch.request(platformReceiverId, nsReceiver, {
        'type': 'GET_STATUS',
      }, timeout: const Duration(seconds: 3));
      _onReceiverStatus(status);
      if (_channel == ch) _sendState();
    } catch (_) {
      if (_channel == ch) {
        await ch.close();
      }
    }
  }

  @override
  Future<void> recoverLastSession() async {
    if (_disposed || _status != CastStatus.idle) return;
    // DashCast uses a fresh capability URL per phone process. Never adopt an
    // old third-party receiver automatically after a phone restart.
    if (isDashCast) { store.setValue(storeKey, null); return; }
    final raw = store.value(storeKey);
    if (raw == null) return;
    CastDevice saved;
    try {
      final j = jsonDecode(raw) as Map<String, dynamic>;
      final at = DateTime.fromMillisecondsSinceEpoch(j['at'] as int);
      if (DateTime.now().difference(at) > recoverWithin) {
        store.setValue(storeKey, null);
        return;
      }
      saved = CastDevice.fromJson(j);
      _session = j['session'] as String?;
    } catch (_) {
      store.setValue(storeKey, null);
      return;
    }
    final epoch = ++_epoch;
    _device = saved;
    _wanted = true;
    _error = null;
    _status = CastStatus.connecting;
    // Don't reserve the display yet: the TV may be off or showing something
    // else, and the browser display must keep working meanwhile. _attach
    // reserves it once the receiver is confirmed.
    notifyListeners();
    final first = await _open(epoch, _Mode.recover, quiet: true);
    if (first != _Opened.unreachable) {
      if (first == _Opened.ended) _endSilently();
      return;
    }
    // The address may have changed: look for the device by its ID.
    startScan();
    try {
      final deadline = DateTime.now().add(recoverScanFor);
      while (epoch == _epoch && DateTime.now().isBefore(deadline)) {
        final seen = _found[saved.id];
        if (seen != null &&
            (seen.host != saved.host || seen.port != saved.port)) {
          _device = seen;
          if (await _open(epoch, _Mode.recover, quiet: true) ==
              _Opened.connected) {
            return;
          }
          break;
        }
        await Future<void>.delayed(const Duration(milliseconds: 250));
      }
    } finally {
      stopScan();
    }
    if (epoch != _epoch) return;
    _endSilently();
  }

  // ---------------------------------------------------------------- session

  /// Connects to [_device] and joins or launches the receiver. Failures
  /// update the status according to [mode], unless [quiet].
  Future<_Opened> _open(int epoch, _Mode mode, {bool quiet = false}) async {
    final target = _device!;
    CastChannel? ch;
    try {
      ch = await CastChannel.open(
        target.host,
        target.port,
        connector: connector,
        pingEvery: pingEvery,
        deadAfter: deadAfter,
      );
      if (epoch != _epoch) {
        unawaited(ch.close());
        return _Opened.cancelled;
      }
      final status = await ch.request(platformReceiverId, nsReceiver, {
        'type': 'GET_STATUS',
      });
      var app = _ourApp(status);
      if (app != null &&
          mode != _Mode.start &&
          _session != null &&
          app['sessionId'] != _session) {
        throw const _CastEnded('Another phone started casting to this TV.');
      }
      if (app != null &&
          mode == _Mode.start &&
          app['sessionId'] != _owned[target.id]) {
        // Another phone's (or a forgotten) map: start a fresh receiver so
        // only this phone drives the TV. The other phone is told.
        await ch.request(platformReceiverId, nsReceiver, {
          'type': 'STOP',
          'sessionId': app['sessionId'],
        });
        app = null;
      }
      if (app == null) {
        switch (mode) {
          case _Mode.recover:
            throw const _CastEnded(null);
          case _Mode.reconnect when !_tvIdle(status):
            throw const _CastEnded('The TV switched to another app.');
          case _Mode.reconnect:
          case _Mode.start:
            app = await _launch(ch, epoch);
        }
      } else if (!_ready(app)) {
        app = await _waitReady(ch, epoch);
      }
      if (epoch != _epoch) {
        unawaited(ch.close());
        return _Opened.cancelled;
      }
      // A TV browser connected while recovery was looking: the user has
      // picked that display, so don't take it over.
      if (mode == _Mode.recover && feed.browserConnected) {
        throw const _CastEnded(null);
      }
      _attach(ch, app);
      return _Opened.connected;
    } on _CastEnded catch (e) {
      unawaited(ch?.close());
      if (epoch != _epoch) return _Opened.cancelled;
      if (!quiet) _finish(e.message);
      return _Opened.ended;
    } on CastRequestException catch (e) {
      unawaited(ch?.close());
      if (epoch != _epoch) return _Opened.cancelled;
      if (e.type == 'LAUNCH_ERROR' || e.type == 'INVALID_REQUEST') {
        if (!quiet) _finish(_launchError(target, e.reason));
        return _Opened.ended;
      }
      if (!quiet) _failed(mode, target);
      return _Opened.unreachable;
    } catch (_) {
      // Socket errors, TLS failures, timeouts.
      unawaited(ch?.close());
      if (epoch != _epoch) return _Opened.cancelled;
      if (!quiet) _failed(mode, target);
      return _Opened.unreachable;
    }
  }

  void _failed(_Mode mode, CastDevice target) {
    if (mode == _Mode.reconnect) {
      _scheduleRetry();
    } else {
      _finish(
        'Couldn’t reach ${target.name}. Check that it’s on and on the same '
        'Wi-Fi as this phone.',
      );
    }
  }

  Future<Map<String, dynamic>> _launch(CastChannel ch, int epoch) async {
    final reply = await ch.request(platformReceiverId, nsReceiver, {
      'type': 'LAUNCH',
      'appId': appId,
    }, timeout: launchTimeout);
    final app = _ourApp(reply);
    if (app != null && _ready(app)) return app;
    return _waitReady(ch, epoch);
  }

  /// Waits until the receiver page has started and listens on our namespace.
  Future<Map<String, dynamic>> _waitReady(CastChannel ch, int epoch) async {
    final deadline = DateTime.now().add(launchTimeout);
    while (DateTime.now().isBefore(deadline)) {
      if (epoch != _epoch || ch.isClosed) throw CastRequestException('CLOSED');
      await Future<void>.delayed(const Duration(milliseconds: 400));
      final status = await ch.request(platformReceiverId, nsReceiver, {
        'type': 'GET_STATUS',
      });
      final app = _ourApp(status);
      if (app != null && _ready(app)) return app;
    }
    throw CastRequestException('LAUNCH_TIMEOUT');
  }

  void _attach(CastChannel ch, Map<String, dynamic> app) {
    _holdFeed();
    _transportId = app['transportId'] as String;
    _session = app['sessionId'] as String?;
    if (_session != null) _owned[_device!.id] = _session!;
    _channel = ch;
    ch.send(_transportId!, nsConnection, {
      'type': 'CONNECT',
      'origin': <String, Object?>{},
      'userAgent': 'MotionGames',
      'senderInfo': {
        'sdkType': 2,
        'version': '1.0',
        'platform': Platform.isIOS ? 2 : 1,
        'connectionType': 1,
      },
    });
    _channelSub = ch.messages.listen((m) => _onMessage(ch, m));
    unawaited(ch.closed.then((reason) => _onClosed(ch)));
    _status = CastStatus.connected;
    _error = null;
    _attempt = 0;
    _lostAt = null;
    _releaseReconnectScan();
    store.setValue(
      storeKey,
      jsonEncode({
        ..._device!.toJson(),
        'session': _session,
        'at': DateTime.now().millisecondsSinceEpoch,
      }),
    );
    notifyListeners();
    if (!isDashCast) {
      feed.attachCast(_sendPacket);
    } else {
      InternetAddress? local;
      try { local = ch.localAddress; } catch (_) { /* Socket already gone. */ }
      final url = local == null
          ? null
          : feed.dashCastUrl(local, peer: _device?.host);
      if (url == null) {
        _finish('No reachable local display address '
            '(phone ${local?.address ?? 'unknown'}, TV ${_device?.host ?? 'unknown'}, '
            'known ${feed.addresses.isEmpty ? 'none' : feed.addresses.join(', ')}). '
            'Check Wi-Fi and retry.');
        return;
      }
      // Rejoin without reloading a healthy match. A new receiver session or
      // a changed local address needs a new URL. The token stays per session.
      if (url != _loadedDashUrl || _session != _loadedDashSession) {
        _loadedDashUrl = url;
        _loadedDashSession = _session;
        ch.send(_transportId!, dashCastNamespace, {
          ...dashCastLoad(url), 'sessionId': _session,
        });
      }
      _watchDashPage();
    }
  }

  void _onMessage(CastChannel ch, CastMessage m) {
    if (ch != _channel) return;
    final json = m.json;
    if (json == null) return;
    if (m.namespace == nsReceiver && json['type'] == 'RECEIVER_STATUS') {
      _onReceiverStatus(json);
    } else if (m.namespace == nsConnection &&
        json['type'] == 'CLOSE' &&
        m.source == _transportId) {
      if (_dashLoaded) {
        _dropDashControl();
      } else {
        _endSoon();
      }
    } else if (m.namespace == motionCastNamespace && m.source == _transportId) {
      if (json['type'] == 'sync') {
        _sendState();
      } else {
        feed.receiveCast(json);
      }
    }
  }

  void _onReceiverStatus(Map<String, dynamic> status) {
    if (_status != CastStatus.connected) return;
    final app = _ourApp(status);
    if (app == null && _dashLoaded) {
      // DashCast may vanish from the status after navigating to the page.
      // If the TV really switched away, the page's socket closes and the
      // page watchdog ends casting.
      _watchDashPage();
    } else if (app == null) {
      if (_tvIdle(status)) {
        _endSoon();
      } else {
        _finish('The TV switched to another app.');
      }
    } else if (_session != null && app['sessionId'] != _session) {
      _finish('Another phone started casting to this TV.');
    }
  }

  /// The receiver closed. Wait briefly before ending: when another phone
  /// takes over, the TV reports idle first and the new session right after,
  /// and the user deserves the accurate reason.
  void _endSoon() {
    _ending ??= Timer(const Duration(milliseconds: 1500), () {
      _ending = null;
      if (_status == CastStatus.connected) {
        _finish('Casting stopped on the TV.');
      }
    });
  }

  void _onClosed(CastChannel ch) {
    if (ch != _channel || _disposed) return;
    if (_wanted && _dashLoaded) {
      _dropDashControl();
      return;
    }
    _detach();
    if (!_wanted) return;
    _status = CastStatus.reconnecting;
    _lostAt ??= DateTime.now();
    _attempt = 0;
    if (!_reconnectScan) {
      _reconnectScan = true;
      startScan();
    }
    notifyListeners();
    _scheduleRetry();
  }

  void _scheduleRetry() {
    _retry?.cancel();
    if (!_wanted || _disposed) return;
    final lostAt = _lostAt ??= DateTime.now();
    if (DateTime.now().difference(lostAt) >= giveUpAfter) {
      _finish('Lost the connection to ${_device?.name ?? 'the TV'}.');
      return;
    }
    final delay = retryDelays[min(_attempt, retryDelays.length - 1)];
    _attempt++;
    _retry = Timer(delay, _retryNow);
  }

  void _retryNow() {
    _retry?.cancel();
    _retry = null;
    if (!_wanted || _disposed || _status != CastStatus.reconnecting) return;
    final epoch = ++_epoch;
    unawaited(_open(epoch, _Mode.reconnect));
  }

  void _sendState() {
    if (isDashCast) {
      // On resume the browser may still be connected. Do not reload it.
      _watchDashPage();
    } else {
      feed.syncCast();
    }
  }

  void _watchDashPage() {
    if (!isDashCast || !_wanted || _status != CastStatus.connected) return;
    _dashTimeout?.cancel();
    if (!feed.browserConnected) {
      _dashTimeout = Timer(dashPageTimeout, () {
        if (_wanted && _status == CastStatus.connected && !feed.browserConnected) {
          _finish('DashCast opened but the TV did not connect to the game page. '
              '${feed.dashCastDiagnosis} Page: ${_loadedDashUrl?.split('?').first ?? 'not sent'}');
        }
      });
    }
  }

  /// The DashCast control link closed, or the TV closed it, after the page
  /// URL was sent. Keep casting on the page's WebSocket alone.
  void _dropDashControl() {
    final ch = _channel, transport = _transportId;
    _detach();
    if (ch != null) unawaited(ch.close(connections: [?transport]));
    if (!_wanted) return;
    _status = CastStatus.connected;
    _watchDashPage();
    if (!_disposed) notifyListeners();
  }

  /// Stops the DashCast app over a fresh link when the original one is
  /// gone. Best effort: the TV may be off or already showing something else.
  Future<void> _stopDashApp(CastDevice device, String session) async {
    CastChannel? ch;
    try {
      ch = await CastChannel.open(device.host, device.port,
          connector: connector, pingEvery: pingEvery, deadAfter: deadAfter,
          timeout: const Duration(seconds: 3));
      await ch.request(platformReceiverId, nsReceiver, {
        'type': 'STOP',
        'sessionId': session,
      }, timeout: const Duration(seconds: 3));
    } catch (_) {
      // Nothing else to do.
    } finally {
      await ch?.close();
    }
  }

  void _onDashPageChanged() {
    final connected = feed.browserConnected;
    if (_dashPageConnected == connected) return;
    _dashPageConnected = connected;
    _watchDashPage();
    if (!_disposed) notifyListeners();
  }

  void _sendPacket(Map<String, dynamic> packet) {
    final ch = _channel, transport = _transportId;
    if (ch == null || transport == null || _status != CastStatus.connected || ch.isClosed) {
      return;
    }
    // Direct command delivery: no periodic state batching or replay of swing events.
    ch.send(transport, motionCastNamespace, packet);
  }

  // --------------------------------------------------------------- teardown

  Future<void> _stopCasting({required bool stopApp}) async {
    ++_epoch;
    final ch = _channel, transport = _transportId, session = _session;
    final device = _device, dashLoaded = _dashLoaded;
    _wanted = false;
    _detach();
    if (ch == null && stopApp && dashLoaded && device != null && session != null) {
      await _stopDashApp(device, session);
    }
    if (ch != null && stopApp && transport != null) {
      if (!isDashCast) ch.sendRaw(transport, motionCastNamespace, '{"type":"ended"}');
      if (session != null) {
        try {
          await ch.request(platformReceiverId, nsReceiver, {
            'type': 'STOP',
            'sessionId': session,
          }, timeout: const Duration(seconds: 3));
        } catch (_) {
          // The TV may already be gone; nothing else to do.
        }
      }
    }
    await ch?.close(connections: [?transport]);
    store.setValue(storeKey, null);
    _reset(null);
  }

  /// Ends casting without touching the TV, showing [message] to the user.
  void _finish(String? message) {
    ++_epoch;
    final ch = _channel, transport = _transportId;
    _detach();
    if (ch != null) unawaited(ch.close(connections: [?transport]));
    store.setValue(storeKey, null);
    _reset(message);
  }

  void _endSilently() {
    store.setValue(storeKey, null);
    _reset(null);
  }

  void _detach() {
    _ending?.cancel();
    _ending = null;
    _retry?.cancel();
    _retry = null;
    unawaited(_channelSub?.cancel());
    _channelSub = null;
    _channel = null;
    _transportId = null;
    _dashTimeout?.cancel();
    _dashTimeout = null;
    if (_feedHeld && !isDashCast) feed.detachCast();
  }

  void _reset(String? message) {
    _wanted = false;
    _retry?.cancel();
    _retry = null;
    _attempt = 0;
    _lostAt = null;
    _status = CastStatus.idle;
    _error = message;
    _session = null;
    _releaseReconnectScan();
    if (_feedHeld) {
      _feedHeld = false;
      if (isDashCast) feed.removeListener(_onDashPageChanged);
      feed.releaseCast();
      _loadedDashUrl = null; _loadedDashSession = null; _dashPageConnected = false;
    }
    if (!_disposed) notifyListeners();
  }

  void _holdFeed() {
    if (_feedHeld) return;
    _feedHeld = true;
    if (isDashCast) {
      feed.reserveDashCast();
      _dashPageConnected = false;
      feed.addListener(_onDashPageChanged);
    } else {
      feed.reserveCast();
    }
  }

  void _releaseReconnectScan() {
    if (!_reconnectScan) return;
    _reconnectScan = false;
    stopScan();
  }

  @override
  void dispose() {
    _disposed = true;
    ++_epoch;
    final ch = _channel, transport = _transportId;
    _detach();
    // Leave the receiver running: it shows "reconnecting" and closes itself
    // later, or the next app start rejoins it (recoverLastSession).
    if (ch != null) unawaited(ch.close(connections: [?transport]));
    _reset(null);
    while (_scanHolds > 0) {
      stopScan();
    }
    super.dispose();
  }

  // ----------------------------------------------------------------- status

  Map<String, dynamic>? _ourApp(Map<String, dynamic> status) {
    final apps = (status['status'] as Map?)?['applications'];
    if (apps is! List) return null;
    for (final a in apps) {
      if (a is Map<String, dynamic> &&
          a['appId'] == appId &&
          a['transportId'] is String) {
        return a;
      }
    }
    return null;
  }

  /// True when the receiver page has registered our message namespace.
  bool _ready(Map<String, dynamic> app) {
    final ns = app['namespaces'];
    return ns is List &&
        ns.any((n) => n is Map && n['name'] == (isDashCast ? dashCastNamespace : motionCastNamespace));
  }

  /// True when nothing but the idle screen (Backdrop/ambient) is running.
  static bool _tvIdle(Map<String, dynamic> status) {
    final apps = (status['status'] as Map?)?['applications'];
    if (apps is! List) return true;
    return apps.every(
      (a) =>
          a is Map &&
          (a['isIdleScreen'] == true || a['appId'] == _backdropAppId),
    );
  }

  static const _backdropAppId = 'E8C28D3C';

  String _launchError(CastDevice d, String? reason) => isDashCast
      ? '${d.name} couldn’t open DashCast. Check the TV’s internet connection and Cast support, or use the browser fallback.'
      :
      reason == 'NOT_FOUND' || reason == 'NOT_ALLOWED'
      ? '${d.name} couldn’t open the Motion Games receiver. Until the Cast app '
            'is published, only TVs registered as Cast test devices can open '
            'it.'
      : '${d.name} couldn’t open the game display'
            '${reason == null ? '' : ' (${reason.toLowerCase()})'}.';
}

enum _Mode {
  /// The user picked a TV: launch the receiver, replacing whatever runs.
  start,

  /// Lost link: rejoin, or relaunch only if the TV went back to idle.
  reconnect,

  /// App restart: rejoin a running receiver, never launch.
  recover,
}

enum _Opened { connected, ended, unreachable, cancelled }

class _CastEnded implements Exception {
  const _CastEnded(this.message);
  final String? message;
}
