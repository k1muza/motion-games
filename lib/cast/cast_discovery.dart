import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

import 'cast.dart';

/// Finds Cast receivers (`_googlecast._tcp`) on the local network.
abstract class CastDiscovery {
  /// The full device list each time it changes.
  Stream<List<CastDevice>> get devices;
  Future<void> start();
  Future<void> stop();
}

/// Discovery through the native DNS-SD browsers: NsdManager on Android
/// (MainActivity.kt) and NetServiceBrowser on iOS (AppDelegate.swift). Both
/// report the whole list as `devices` calls on [channelName].
class PlatformCastDiscovery implements CastDiscovery {
  PlatformCastDiscovery({MethodChannel? channel})
    : _channel = channel ?? const MethodChannel(channelName) {
    _channel.setMethodCallHandler(_onCall);
  }

  static const channelName = 'motion_games/cast_discovery';

  final MethodChannel _channel;
  final _controller = StreamController<List<CastDevice>>.broadcast();

  @override
  Stream<List<CastDevice>> get devices => _controller.stream;

  Future<Object?> _onCall(MethodCall call) async {
    if (call.method != 'devices') return null;
    _controller.add(parseDevices(call.arguments));
    return null;
  }

  /// Turns the native maps into devices, skipping malformed entries.
  @visibleForTesting
  static List<CastDevice> parseDevices(Object? raw) {
    final out = <CastDevice>[];
    if (raw is! List) return out;
    for (final e in raw) {
      if (e is! Map) continue;
      final id = e['id'], host = e['host'], port = e['port'];
      if (id is! String || id.isEmpty || host is! String || host.isEmpty) {
        continue;
      }
      if (port is! int || port <= 0 || port > 65535) continue;
      final caps = e['ca'];
      out.add(
        CastDevice(
          id: id,
          name: (e['name'] as String?)?.trim().isNotEmpty == true
              ? (e['name'] as String).trim()
              : 'Cast device',
          model: e['model'] as String? ?? '',
          host: host,
          port: port,
          // Capability bit 0 is "video out"; speakers and audio groups lack it.
          video: caps is! int || caps & 1 == 1,
        ),
      );
    }
    return out;
  }

  @override
  Future<void> start() async {
    try {
      await _channel.invokeMethod<void>('start');
    } on MissingPluginException {
      // Platforms without a native browser simply find nothing.
    }
  }

  @override
  Future<void> stop() async {
    try {
      await _channel.invokeMethod<void>('stop');
    } on MissingPluginException {
      // See start().
    }
  }
}
