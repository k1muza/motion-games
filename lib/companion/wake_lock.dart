import 'package:flutter/services.dart';

/// Screen-only wake control. It never requests a partial CPU wake lock.
class CompanionWakeLock {
  static const _channel = MethodChannel('companion/wake_lock');

  static Future<void> setEnabled(bool enabled) async {
    try {
      await _channel.invokeMethod<void>('setEnabled', {'enabled': enabled});
    } on MissingPluginException {
      // The native implementation is currently Android-only.
    }
  }
}
