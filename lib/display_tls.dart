import 'dart:io';
import 'dart:typed_data';
import 'package:flutter/services.dart';

/// The leaf private key remains in process and is never served by HTTP.
class DisplayTlsMaterial {
  DisplayTlsMaterial({required this.context, required this.ca, required this.fingerprint, required this.expiresAt});
  final SecurityContext context;
  final Uint8List ca;
  final String fingerprint;
  final int expiresAt;

  static Future<DisplayTlsMaterial> issue(List<String> addresses) async {
    final data = await const MethodChannel('motion/display_tls')
        .invokeMapMethod<String, dynamic>('issue', {'addresses': addresses});
    if (data == null) throw StateError('Certificate material unavailable');
    final chain = data['chain'] as Uint8List, key = data['key'] as Uint8List;
    try {
      final context = SecurityContext(withTrustedRoots: false)
        ..useCertificateChainBytes(chain)
        ..usePrivateKeyBytes(key);
      return DisplayTlsMaterial(context: context, ca: data['ca'] as Uint8List,
          fingerprint: data['fingerprint'] as String, expiresAt: data['expiresAt'] as int);
    } finally {
      key.fillRange(0, key.length, 0);
    }
  }
}
