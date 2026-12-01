import 'dart:async';
import 'package:flutter/services.dart';

// Small native preference adapter; memory mode keeps socket tests deterministic.
class CastSessionStore {
  CastSessionStore({this.persist = true});
  final bool persist;
  static const _channel = MethodChannel('motion/settings');
  static const _key = 'castDevice';
  String? _saved;
  int _version = 0;
  String? value(String key) => key == _key ? _saved : null;

  Future<void> load() async {
    if (!persist) return;
    final version = _version;
    try {
      final value = await _channel.invokeMethod<String>('getString', {'key':_key});
      if (_version == version) _saved = value;
    } catch (_) { /* Native storage unavailable in tests. */ }
  }

  void setValue(String key, String? value) {
    if (key != _key) return;
    _saved = value;
    _version++;
    if (persist) unawaited(_save(value));
  }
  Future<void> _save(String? value) async {
    try {
      await _channel.invokeMethod<void>('setString', {'key':_key,'value':value});
    } catch (_) { /* Current in-memory session is still valid. */ }
  }
}
