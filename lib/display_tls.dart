import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:basic_utils/basic_utils.dart';
import 'package:crypto/crypto.dart';
import 'package:flutter/services.dart';

/// The leaf private key remains in process and is never served by HTTP.
class DisplayTlsMaterial {
  DisplayTlsMaterial({
    required this.context,
    required this.ca,
    required this.fingerprint,
    required this.expiresAt,
    String? serverFingerprint,
    this.serverCertificate,
  }) : serverFingerprint = serverFingerprint ?? fingerprint;

  final SecurityContext context;

  /// Public CA DER used by the Android TV setup flow; empty for leaf-pinned
  /// companion sessions.
  final Uint8List ca;

  /// Existing Android TV trust-anchor fingerprint.
  final String fingerprint;

  /// SHA-256 of the exact TLS leaf certificate, normalized to lowercase hex.
  final String serverFingerprint;

  /// Public DER leaf certificate. The private key is never exposed here.
  final Uint8List? serverCertificate;
  final int expiresAt;

  static Future<DisplayTlsMaterial> issue(List<String> addresses) async {
    final data = await const MethodChannel(
      'motion/display_tls',
    ).invokeMapMethod<String, dynamic>('issue', {'addresses': addresses});
    if (data == null) throw StateError('Certificate material unavailable');
    final chain = data['chain'] as Uint8List, key = data['key'] as Uint8List;
    try {
      final leaf = _firstCertificateDer(chain);
      final context = SecurityContext(withTrustedRoots: false)
        ..useCertificateChainBytes(chain)
        ..usePrivateKeyBytes(key);
      return DisplayTlsMaterial(
        context: context,
        ca: data['ca'] as Uint8List,
        fingerprint: data['fingerprint'] as String,
        serverFingerprint: _fingerprint(leaf),
        serverCertificate: leaf,
        expiresAt: data['expiresAt'] as int,
      );
    } finally {
      key.fillRange(0, key.length, 0);
    }
  }

  /// Creates a short-lived, self-signed Windows companion certificate.
  ///
  /// The phone receives the certificate's SHA-256 fingerprint in the physical
  /// pairing QR and proceeds through a WebView TLS error only for that exact
  /// certificate. This is leaf pinning; the certificate is not installed as a
  /// trusted root and must not be used as a general browser identity.
  static Future<DisplayTlsMaterial> issuePinnedSelfSigned(
    List<String> addresses,
  ) async {
    if (addresses.isEmpty) {
      throw StateError('Connect to a private network before pairing a phone.');
    }
    final pair = CryptoUtils.generateRSAKeyPair(keySize: 2048);
    final privateKey = pair.privateKey as RSAPrivateKey;
    final publicKey = pair.publicKey as RSAPublicKey;
    final csr = X509Utils.generateRsaCsrPem(
      {'CN': 'Motion Games local controller ${addresses.first}'},
      privateKey,
      publicKey,
    );
    final random = Random.secure();
    final serialBytes = Uint8List.fromList(
      List<int>.generate(20, (_) => random.nextInt(256)),
    );
    serialBytes[0] &= 0x7f;
    final serialHex = serialBytes
        .map((value) => value.toRadixString(16).padLeft(2, '0'))
        .join();
    final certificatePem = X509Utils.generateSelfSignedCertificate(
      privateKey,
      csr,
      14,
      // No keyUsage: basic_utils encodes that bit string with a non-zero padding bit, which
      // BoringSSL (Flutter, Android WebView, Chrome) rejects as an unparseable leaf certificate.
      extKeyUsage: const [ExtendedKeyUsage.SERVER_AUTH],
      cA: false,
      serialNumber: BigInt.parse(serialHex, radix: 16).toString(),
      notBefore: DateTime.now().toUtc().subtract(const Duration(minutes: 5)),
    );
    final parsed = X509Utils.x509CertificateFromPem(certificatePem);
    final tbs = parsed.tbsCertificate;
    if (tbs == null ||
        !X509Utils.checkX509Signature(certificatePem) ||
        tbs.extensions?.extKeyUsage?.contains(ExtendedKeyUsage.SERVER_AUTH) !=
            true) {
      throw StateError('Could not issue a valid local controller certificate.');
    }
    final certificate = CryptoUtils.getBytesFromPEMString(certificatePem);
    final privatePem = CryptoUtils.encodeRSAPrivateKeyToPem(privateKey);
    final key = Uint8List.fromList(privatePem.codeUnits);
    try {
      final context = SecurityContext(withTrustedRoots: false)
        ..useCertificateChainBytes(Uint8List.fromList(certificatePem.codeUnits))
        ..usePrivateKeyBytes(key);
      return DisplayTlsMaterial(
        context: context,
        ca: Uint8List(0),
        fingerprint: _fingerprint(certificate),
        serverFingerprint: _fingerprint(certificate),
        serverCertificate: certificate,
        expiresAt: tbs.validity.notAfter.millisecondsSinceEpoch,
      );
    } finally {
      key.fillRange(0, key.length, 0);
    }
  }

  static Uint8List _firstCertificateDer(Uint8List chain) {
    final pem = utf8.decode(chain, allowMalformed: false);
    final match = RegExp(
      r'-----BEGIN CERTIFICATE-----\s*([A-Za-z0-9+/=\r\n]+?)\s*-----END CERTIFICATE-----',
    ).firstMatch(pem);
    if (match == null) {
      throw const FormatException('TLS leaf certificate missing.');
    }
    return Uint8List.fromList(
      base64.decode(match.group(1)!.replaceAll(RegExp(r'\s'), '')),
    );
  }

  static String _fingerprint(List<int> certificate) =>
      sha256.convert(certificate).toString().toLowerCase();
}
