import 'dart:convert';

import 'package:basic_utils/basic_utils.dart';
import 'package:crypto/crypto.dart';

/// Verifies the exact leaf certificate delivered in a console pairing QR.
///
/// Self-signed local certificates are accepted only as explicit pins. Their
/// validity interval and server-auth purpose are still checked here.
class CertificatePin {
  const CertificatePin._();

  static bool matches({
    required List<int> certificateDer,
    required String expectedSha256,
    DateTime? now,
  }) {
    final expected = expectedSha256.replaceAll(':', '').toLowerCase();
    if (!RegExp(r'^[0-9a-f]{64}$').hasMatch(expected) ||
        sha256.convert(certificateDer).toString().toLowerCase() != expected) {
      return false;
    }
    try {
      final pem = _toPem(certificateDer);
      final certificate = X509Utils.x509CertificateFromPem(pem);
      final tbs = certificate.tbsCertificate;
      if (tbs == null) return false;
      final validity = tbs.validity;
      final usages = tbs.extensions?.extKeyUsage;
      final time = (now ?? DateTime.now()).toUtc();
      return usages?.contains(ExtendedKeyUsage.SERVER_AUTH) == true &&
          !time.isBefore(validity.notBefore) &&
          !time.isAfter(validity.notAfter);
    } catch (_) {
      return false;
    }
  }

  static String _toPem(List<int> der) {
    final body = base64
        .encode(der)
        .replaceAllMapped(RegExp(r'.{1,64}'), (match) => '${match[0]}\n');
    return '-----BEGIN CERTIFICATE-----\n$body-----END CERTIFICATE-----\n';
  }
}
