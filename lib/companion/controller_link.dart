import 'package:flutter/foundation.dart';

/// A controller URL plus the exact page the user paired with.
///
/// The companion intentionally does not accept plain HTTP LAN URLs. The current
/// Windows host still creates browser-only HTTP links; a native bridge must not
/// grant sensor access to content that can be replaced on the local network.
@immutable
class ControllerLink {
  const ControllerLink._(
    this.uri, {
    required this.developmentLoopback,
    required this.certificateFingerprint,
  });

  final Uri uri;
  final bool developmentLoopback;
  final String? certificateFingerprint;

  bool get canUseNativeCapabilities =>
      developmentLoopback ||
      (uri.scheme == 'https' && certificateFingerprint != null);
  String get origin => '${uri.scheme}://${uri.host}:${uri.port}';

  static ControllerLink parse(String raw, {bool debug = kDebugMode}) {
    final value = raw.trim();
    final uri = Uri.tryParse(value);
    if (uri == null || !uri.hasScheme || uri.host.isEmpty) {
      throw const FormatException('Enter a complete controller URL.');
    }
    if (uri.userInfo.isNotEmpty || uri.hasFragment) {
      throw const FormatException(
        'Controller links cannot contain a username, password, or fragment.',
      );
    }
    String? fingerprint;
    final fingerprintValues = uri.queryParametersAll['fp'];
    if (fingerprintValues != null) {
      if (fingerprintValues.length != 1) {
        throw const FormatException('The certificate pin is ambiguous.');
      }
      fingerprint = fingerprintValues.single.replaceAll(':', '').toLowerCase();
      if (!RegExp(r'^[0-9a-f]{64}$').hasMatch(fingerprint)) {
        throw const FormatException(
          'The certificate pin must be a SHA-256 fingerprint.',
        );
      }
    }
    final loopback =
        debug &&
        uri.scheme == 'http' &&
        const {
          'localhost',
          '127.0.0.1',
          '::1',
        }.contains(uri.host.toLowerCase());
    if (uri.scheme != 'https' && !loopback) {
      throw const FormatException(
        'This link uses HTTP. Use a secure HTTPS pairing link to continue.',
      );
    }
    if (uri.path.isEmpty) {
      return ControllerLink._(
        uri.replace(path: '/'),
        developmentLoopback: loopback,
        certificateFingerprint: fingerprint,
      );
    }
    return ControllerLink._(
      uri,
      developmentLoopback: loopback,
      certificateFingerprint: fingerprint,
    );
  }

  /// Reject top-level redirects, frames, and page switches. A controller switch
  /// returns to Flutter's selector and starts a new authorised document.
  bool allowsMainFrame(Uri candidate) {
    return _sameOrigin(uri, candidate) &&
        candidate.path == uri.path &&
        candidate.query == uri.query &&
        !candidate.hasFragment &&
        candidate.userInfo.isEmpty;
  }

  bool allowsResourceOrigin(Uri candidate) => _sameOrigin(uri, candidate);

  static bool _sameOrigin(Uri a, Uri b) =>
      a.scheme.toLowerCase() == b.scheme.toLowerCase() &&
      a.host.toLowerCase() == b.host.toLowerCase() &&
      a.port == b.port;
}
