import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:flutter/foundation.dart';

/// A touch button on a phone controller: a swing in tennis, an attack, kick or dodge in the fight games.
class PadAction {
  /// 0 = Player 1, 1 = Player 2.
  final int player;

  /// `swing`, `attack`, `punchA`, `punchB`, `kick` or `dodge`.
  final String action;
  final double power;

  /// Half the phone's measured round trip, in milliseconds (0 until measured).
  final int netMs;
  const PadAction(this.player, this.action, this.power, this.netMs);
}

/// One phone controller slot. Movement and guard are held while the button is held.
class PadSlot {
  final int player;
  final String token;
  PadSlot(this.player)
    : token = List.generate(
        4,
        (_) => Random.secure().nextInt(1 << 30).toRadixString(36),
      ).join();
  WebSocket? _socket;
  bool get connected => _socket != null;
  String move = 'neutral';
  bool guard = false;
  Map<String, double> bowling = {'x': 0, 'angle': 0, 'power': .72, 'spin': 0};
  int? rtt;
  DateTime _lastHeard = DateTime.now();
  final _actions = <DateTime>[];
  final _bowlingUpdateTimesUs = <int>[];

  void _reset() {
    move = 'neutral';
    guard = false;
    bowling = {'x': 0, 'angle': 0, 'power': .72, 'spin': 0};
    _bowlingUpdateTimesUs.clear();
    _actions.clear();
  }
}

/// Browser phone controllers (no app install): the phone scans a QR code, opens `/pad?k=TOKEN` from
/// this computer's [DisplayServer] and sends touch input over `/pad-stream`. Each player slot has its
/// own private token, so a phone only ever controls the player whose code it scanned. A phone that
/// reconnects (page reload, Wi-Fi blip) replaces the previous connection for its slot.
class PadHub extends ChangeNotifier {
  PadHub({this.staleAfter = const Duration(milliseconds: 1500)});

  /// Largest network delay credited to a tap: half the round trip, which is an estimate (spec 8.1).
  static const maxNetMs = 150;

  /// Messages larger than this, and taps beyond [maxActionsPerSecond], are dropped.
  static const maxMessageBytes = 1024, maxActionsPerSecond = 15;
  static const maxBowlingUpdatesPerSecond = 40;

  /// Held movement or guard is released if a phone goes quiet this long (it sends a heartbeat twice a second).
  final Duration staleAfter;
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
    void gone() {
      if (slot._socket != ws) return;
      slot._socket = null;
      slot.rtt = null;
      slot._reset();
      _stopWatchdogIfIdle();
      onInput?.call(slot.player);
      notifyListeners();
    }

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
      case 'action':
        final action = m['action'];
        if (action is! String ||
            !const [
              'swing',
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
        final power = (m['power'] is num ? (m['power'] as num).toDouble() : .7)
            .clamp(.15, 1.0);
        onAction?.call(
          PadAction(
            slot.player,
            action,
            power,
            ((slot.rtt ?? 0) / 2).round().clamp(0, maxNetMs),
          ),
        );
    }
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

  void _expireStale() {
    final now = DateTime.now();
    for (final s in slots) {
      final bowlingMoved = s.bowling.entries.any(
        (entry) =>
            (entry.value -
                    const {
                      'x': 0.0,
                      'angle': 0.0,
                      'power': .72,
                      'spin': 0.0,
                    }[entry.key]!)
                .abs() >
            .002,
      );
      if (s.connected &&
          (s.move != 'neutral' || s.guard || bowlingMoved) &&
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

  @override
  void dispose() {
    _watchdog?.cancel();
    _closeSockets();
    super.dispose();
  }
}
