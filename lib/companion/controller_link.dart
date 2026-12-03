import 'package:flutter/foundation.dart';

/// The existing browser pairing URL, resolved to its secure host endpoint for WebView use.
///
/// The shared QR remains an HTTP URL for ordinary browsers. It carries the host
/// certificate pin and secure listener port as inert query parameters; the
/// companion resolves that same `/pad` session to HTTPS before loading it.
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
    final scannedUri = Uri.tryParse(value);
    if (scannedUri == null ||
        !scannedUri.hasScheme ||
        scannedUri.host.isEmpty) {
      throw const FormatException('Enter a complete controller URL.');
    }
    if (scannedUri.userInfo.isNotEmpty || scannedUri.hasFragment) {
      throw const FormatException(
        'Controller links cannot contain a username, password, or fragment.',
      );
    }
    String? fingerprint;
    final fingerprintValues = scannedUri.queryParametersAll['fp'];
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
    final securePortValues = scannedUri.queryParametersAll['sp'];
    int? securePort;
    if (securePortValues != null) {
      if (securePortValues.length != 1 ||
          !RegExp(r'^\d{1,5}$').hasMatch(securePortValues.single)) {
        throw const FormatException('The secure pairing port is ambiguous.');
      }
      securePort = int.tryParse(securePortValues.single);
      if (securePort == null || securePort < 1 || securePort > 65535) {
        throw const FormatException('The secure pairing port is invalid.');
      }
    }
    final tokenValues = scannedUri.queryParametersAll['k'];
    final hasSingleSessionToken =
        tokenValues != null &&
        tokenValues.length == 1 &&
        tokenValues.single.isNotEmpty;
    final loopback =
        debug &&
        scannedUri.scheme == 'http' &&
        const {
          'localhost',
          '127.0.0.1',
          '::1',
        }.contains(scannedUri.host.toLowerCase());
    final sharedPairingLink =
        scannedUri.scheme == 'http' &&
        scannedUri.path == '/pad' &&
        hasSingleSessionToken &&
        fingerprint != null &&
        securePort != null;
    if (scannedUri.scheme != 'https' && !loopback && !sharedPairingLink) {
      throw const FormatException(
        'Scan the console’s shared controller QR so the companion can verify its secure host connection.',
      );
    }
    final uri = sharedPairingLink
        ? scannedUri.replace(scheme: 'https', port: securePort)
        : scannedUri;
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
