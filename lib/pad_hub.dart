import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:flutter/foundation.dart';

/// A touch button on a phone controller: a swing in tennis, an attack, kick or dodge in the fight games.
class PadAction {
  /// 0 = Player 1, 1 = Player 2.
  final int player;

  /// `swing`, `bowlAdvance`, `attack`, `punchA`, `punchB`, `kick` or `dodge`.
  final String action;
  final double power;

  /// Half the phone's measured round trip, in milliseconds (0 until measured).
  final int netMs;
  final double? estimatedReleaseAgeMs;
  final int? matchEpoch;
  final int? matchPlayer;
  final int? turnEpoch;
  final int? deliveryId;
  final int? controllerSlot;
  const PadAction(
    this.player,
    this.action,
    this.power,
    this.netMs, {
    this.estimatedReleaseAgeMs,
    this.matchEpoch,
    this.matchPlayer,
    this.turnEpoch,
    this.deliveryId,
    this.controllerSlot,
  });
}

int? _safeInteger(Object? value) =>
    value is int && value.abs() <= 9007199254740991 ? value : null;

/// One phone controller slot. Movement and guard are held while the button is held.
class PadSlot {
  final int player;
  String _token = _newToken();
  String get token => _token;
  PadSlot(this.player);
  static String _newToken() => List.generate(
    4, (_) => Random.secure().nextInt(1 << 30).toRadixString(36),
  ).join();
  WebSocket? _socket;
  bool get connected => _socket != null;
  String move = 'neutral';
  bool guard = false;

  /// Bowling aim, plus what the phone's motion sensors read (`motion` 1 while they drive the aim):
  /// tilt in radians, `armed` 0/1 and swing `energy` (1 = swing threshold). The game draws these.
  static const idleBowling = <String, double>{
    'x': 0,
    'angle': 0,
    'power': .72,
    'spin': 0,
    'motion': 0,
    'yaw': 0,
    'pitch': 0,
    'roll': 0,
    'armed': 0,
    'energy': 0,
    'gestureStage': 0,
    'progress': 0,
  };
  Map<String, double> bowling = Map.of(idleBowling);
  Map<String, double> golf = const {'angle': 0, 'power': 0, 'epoch': -1};
  int? rtt;
  DateTime _lastHeard = DateTime.now();
  final _actions = <DateTime>[];
  final _bowlingUpdateTimesUs = <int>[];

  void _reset() {
    move = 'neutral';
    guard = false;
    golf = const {'angle': 0, 'power': 0, 'epoch': -1};
    bowling = Map.of(PadSlot.idleBowling);
    _bowlingUpdateTimesUs.clear();
    _actions.clear();
  }
}

/// Phone controllers join the existing `/pad-stream` session from the shared player QR. A browser
/// opens `/pad` over HTTP for touch input; Companion resolves that same URL to the pinned HTTPS
/// listener and negotiates native capabilities in the page. Both clients use the same slot token,
/// so a phone only controls the player whose QR it scanned. Reconnecting replaces that slot.
class PadHub extends ChangeNotifier {
  PadHub({this.staleAfter = const Duration(milliseconds: 1500),
    this.disconnectAfter = const Duration(seconds: 4)});

  /// Largest network delay credited to a tap: half the round trip, which is an estimate (spec 8.1).
  static const maxNetMs = 150;

  /// Messages larger than this, and taps beyond [maxActionsPerSecond], are dropped.
  static const maxMessageBytes = 1024, maxActionsPerSecond = 15;
  static const maxBowlingUpdatesPerSecond = 40;

  /// Held inputs and changed bowling aim are reset if a phone goes quiet this long.
  final Duration staleAfter;
  /// Application heartbeats, not just transport-level TCP/WebSocket liveness.
  final Duration disconnectAfter;
  final slots = [PadSlot(0), PadSlot(1)];
  final Stopwatch _clock = Stopwatch()..start();
  Timer? _watchdog;
  Map<String, Object?> _state = const {'type': 'state'};

  /// Movement or guard changed, or a phone connected or left.
  void Function(int player)? onInput;
  void Function(PadAction action)? onAction;

  PadSlot? slotForToken(String? token) {
    if (token == null) return null;
    for (final s in slots) {
      if (s.token == token) return s;
    }
    return null;
  }

  /// The phone URL for [player] on this computer's [base] address (`http://IP:PORT/`).
  String url(String base, int player) => '${base}pad?k=${slots[player].token}';

  Future<void> accept(HttpRequest r, {required bool secure}) async {
    final origin = r.headers.value('origin'), host = r.headers.value('host');
    final slot = slotForToken(r.uri.queryParameters['k']);
    if (slot == null ||
        origin != '${secure ? 'https' : 'http'}://$host' ||
        !WebSocketTransformer.isUpgradeRequest(r)) {
      r.response.statusCode = 403;
      await r.response.close();
      return;
    }
    final ws = await WebSocketTransformer.upgrade(r);
    if (slot.token != r.uri.queryParameters['k']) {
      await ws.close();
      return;
    }
    final previous = slot._socket;
    slot._socket = ws;
    slot._reset();
    slot._lastHeard = DateTime.now();
    ws.pingInterval = const Duration(seconds: 5);
    _watchdog ??= Timer.periodic(
      const Duration(seconds: 1),
      (_) => _expireStale(),
    );
    if (previous != null) {
      _sendTo(previous, {'type': 'replaced'});
      unawaited(previous.close());
    }
    _sendTo(ws, _stateFor(slot));
    void gone() => _disconnect(slot, ws);

    ws.listen(
      (data) {
        if (slot._socket != ws ||
            data is! String ||
            data.length > maxMessageBytes) {
          return;
        }
        try {
          final m = jsonDecode(data);
          if (m is Map<String, dynamic>) _receive(slot, ws, m);
        } catch (_) {}
      },
      onDone: gone,
      onError: (Object _) => gone(),
    );
    onInput?.call(slot.player);
    notifyListeners();
  }

  void _receive(PadSlot slot, WebSocket ws, Map<String, dynamic> m) {
    slot._lastHeard = DateTime.now();
    switch (m['type']) {
      case 'leave':
        _disconnect(slot, ws, close: true);
      case 'ping':
        if (m['t'] is num) _sendTo(ws, {'type': 'pong', 't': m['t']});
      case 'rtt':
        final ms = m['ms'];
        if (ms is num && ms >= 0 && ms < 5000) slot.rtt = ms.round();
      case 'input':
        final move = ['advance', 'retreat', 'neutral'].contains(m['move'])
            ? m['move'] as String
            : 'neutral';
        final guard = m['guard'] == true;
        if (move != slot.move || guard != slot.guard) {
          slot.move = move;
          slot.guard = guard;
          onInput?.call(slot.player);
        }
      case 'bowling':
        if (_allowBowlingUpdate(slot) && _applyBowlingState(slot, m['state'])) {
          onInput?.call(slot.player);
        }
      case 'golf':
        if (_allowBowlingUpdate(slot) && _applyGolfState(slot, m['state'])) {
          onInput?.call(slot.player);
        }
      case 'action':
        final action = m['action'];
        if (action is! String ||
            !const [
              'swing',
              'bowlAdvance',
              'golfStart',
              'golfPutt',
              'golfNext',
              'attack',
              'punchA',
              'punchB',
              'kick',
              'dodge',
            ].contains(action)) {
          return;
        }
        final now = DateTime.now();
        slot._actions.removeWhere(
          (t) => now.difference(t) > const Duration(seconds: 1),
        );
        if (slot._actions.length >= maxActionsPerSecond) return;
        slot._actions.add(now);
        if (m.containsKey('bowling') &&
            _allowBowlingUpdate(slot) &&
            _applyBowlingState(slot, m['bowling'])) {
          onInput?.call(slot.player);
        }
        if (action.startsWith('golf')) {
          if (!_applyGolfState(slot, m['golf'])) return;
        }
        final power = (m['power'] is num ? (m['power'] as num).toDouble() : .7)
            .clamp(.15, 1.0);
        final releaseAge = m['releaseAgeMs'] is num
            ? (m['releaseAgeMs'] as num).toDouble().clamp(0, 2000).toDouble()
            : null;
        final matchEpoch = _safeInteger(m['matchEpoch']);
        final matchPlayer = _safeInteger(m['player']);
        final turnEpoch = _safeInteger(m['turnEpoch']);
        final deliveryId = _safeInteger(m['deliveryId']);
        final controllerSlot = _safeInteger(m['controllerSlot']);
        onAction?.call(
          PadAction(
            slot.player,
            action,
            power,
            ((slot.rtt ?? 0) / 2).round().clamp(0, maxNetMs),
            estimatedReleaseAgeMs: releaseAge,
            matchEpoch: matchEpoch,
            matchPlayer: matchPlayer,
            turnEpoch: turnEpoch,
            deliveryId: deliveryId,
            controllerSlot: controllerSlot,
          ),
        );
    }
  }

  bool _applyGolfState(PadSlot slot, Object? value) {
    if (value is! Map) return false;
    final angle = value['angle'],
        power = value['power'],
        epoch = value['epoch'];
    if (angle is! num ||
        !angle.isFinite ||
        power is! num ||
        !power.isFinite ||
        epoch is! num ||
        !epoch.isFinite ||
        epoch < 0 ||
        epoch > 9007199254740991 ||
        epoch != epoch.round())
      return false;
    slot.golf = {
      'angle': angle.toDouble().clamp(-pi, pi),
      'power': power.toDouble().clamp(0, 1),
      'epoch': epoch.toDouble(),
    };
    return true;
  }

  bool _allowBowlingUpdate(PadSlot slot) {
    final nowUs = _clock.elapsedMicroseconds;
    slot._bowlingUpdateTimesUs.removeWhere((time) => nowUs - time >= 1000000);
    if (slot._bowlingUpdateTimesUs.length >= maxBowlingUpdatesPerSecond) {
      return false;
    }
    slot._bowlingUpdateTimesUs.add(nowUs);
    return true;
  }

  bool _applyBowlingState(PadSlot slot, Object? value) {
    if (value is! Map) return false;
    double read(String key, double fallback, double minimum, double maximum) {
      final item = value[key];
      if (item is! num || !item.toDouble().isFinite) return fallback;
      return item.toDouble().clamp(minimum, maximum);
    }

    final next = <String, double>{
      'x': read('x', slot.bowling['x']!, -.43, .43),
      'angle': read('angle', slot.bowling['angle']!, -.065, .065),
      'power': read('power', slot.bowling['power']!, .12, 1),
      'spin': read('spin', slot.bowling['spin']!, -1, 1),
      'motion': read('motion', slot.bowling['motion']!, 0, 1).roundToDouble(),
      'yaw': read('yaw', slot.bowling['yaw']!, -pi, pi),
      'pitch': read('pitch', slot.bowling['pitch']!, -pi, pi),
      'roll': read('roll', slot.bowling['roll']!, -pi, pi),
      'armed': read('armed', slot.bowling['armed']!, 0, 1).roundToDouble(),
      'energy': read('energy', slot.bowling['energy']!, 0, 3),
      'gestureStage': read(
        'gestureStage',
        slot.bowling['gestureStage']!,
        0,
        4,
      ).roundToDouble(),
      'progress': read('progress', slot.bowling['progress']!, 0, 1),
    };
    final changed = next.entries.any(
      (entry) => (entry.value - slot.bowling[entry.key]!).abs() > .002,
    );
    if (changed) slot.bowling = next;
    return changed;
  }

  void _stopWatchdogIfIdle() {
    if (slots.any((s) => s.connected)) return;
    _watchdog?.cancel();
    _watchdog = null;
  }

  void _disconnect(PadSlot slot, WebSocket ws, {bool close = false}) {
    if (slot._socket != ws) return;
    slot._socket = null;
    slot.rtt = null;
    slot._reset();
    if (close) unawaited(ws.close());
    _stopWatchdogIfIdle();
    onInput?.call(slot.player);
    notifyListeners();
  }

  void _expireStale() {
    final now = DateTime.now();
    for (final s in slots) {
      final ws = s._socket;
      if (ws != null && now.difference(s._lastHeard) > disconnectAfter) {
        _disconnect(s, ws, close: true);
        continue;
      }
      final bowlingMoved = s.bowling.entries.any(
        (entry) => (entry.value - PadSlot.idleBowling[entry.key]!).abs() > .002,
      );
      if (s.connected &&
          (s.move != 'neutral' ||
              s.guard ||
              bowlingMoved ||
              s.golf['epoch']! >= 0) &&
          now.difference(s._lastHeard) > staleAfter) {
        s._reset();
        onInput?.call(s.player);
      }
    }
  }

  Map<String, Object?> _stateFor(PadSlot s) => {
    ..._state,
    'type': 'state',
    'player': s.player + 1,
  };

  /// What the phones show: the game, whether it is being played, and so on. Re-sent on every connection.
  void setState(Map<String, Object?> state) {
    if (mapEquals(state, _state)) return;
    _state = Map.of(state);
    for (final s in slots) {
      final ws = s._socket;
      if (ws != null) _sendTo(ws, _stateFor(s));
    }
  }

  /// Tells [player]'s phone how a tennis swing was judged (great, good, early, late, miss).
  void feedback(int player, String verdict) {
    final ws = slots[player]._socket;
    if (ws != null) _sendTo(ws, {'type': 'feedback', 'verdict': verdict});
  }

  void _sendTo(WebSocket ws, Map<String, Object?> m) {
    try {
      ws.add(jsonEncode(m));
    } catch (_) {}
  }

  void _closeSockets() {
    for (final s in slots) {
      final ws = s._socket;
      s._socket = null;
      s.rtt = null;
      s._reset();
      if (ws != null) unawaited(ws.close());
    }
    _stopWatchdogIfIdle();
  }

  void closeAll() {
    _closeSockets();
    notifyListeners();
  }

  /// Explicit re-pair: invalidate both QR tokens before closing any old socket.
  void resetPairing() {
    for (final s in slots) { s._token = PadSlot._newToken(); }
    for (final s in slots) {
      final ws = s._socket;
      if (ws != null) {
        _sendTo(ws, {'type': 'reset'});
        _disconnect(s, ws, close: true);
      } else {
        s._reset();
        s.rtt = null;
        onInput?.call(s.player);
      }
    }
    notifyListeners();
  }

  @override
  void dispose() {
    _watchdog?.cancel();
    _closeSockets();
    super.dispose();
  }
}
