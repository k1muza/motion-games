import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:motion_games/companion/certificate_pin.dart';
import 'package:motion_games/companion/controller_link.dart';
import 'package:motion_games/companion/motion_platform.dart';
import 'package:motion_games/display_server.dart';
import 'package:motion_games/display_tls.dart';
import 'package:motion_games/pad_hub.dart';

const _testPinA =
    'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const _testPinB =
    'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('companion pairing URL policy', () {
    test(
      'one player QR serves browser HTTP and resolves Companion to pinned HTTPS',
      () async {
        final pads = PadHub();
        final server = DisplayServer(
          tlsIssuer: DisplayTlsMaterial.issuePinnedSelfSigned,
          addressProvider: () async => const ['192.168.1.20'],
        )..pads = pads;
        try {
          await server.start(port: 0, securePort: 0);
          await Future.doWhile(() async {
            if (server.padUrl(0) != null || !server.tlsStarting) return false;
            await Future<void>.delayed(const Duration(milliseconds: 10));
            return true;
          }).timeout(const Duration(seconds: 10));
          final qr = Uri.parse(server.padUrl(0)!);
          expect(qr.scheme, 'http');
          expect(qr.path, '/pad');
          expect(qr.queryParameters['k'], pads.slots[0].token);
          expect(qr.queryParameters['fp'], matches(RegExp(r'^[0-9a-f]{64}$')));
          expect(
            qr.queryParameters['sp'],
            Uri.parse(server.secureUrl!).port.toString(),
          );

          final companion = ControllerLink.parse(qr.toString(), debug: false);
          expect(companion.uri.scheme, 'https');
          expect(companion.uri.path, qr.path);
          expect(companion.uri.queryParameters['k'], pads.slots[0].token);
          expect(companion.uri.port, Uri.parse(server.secureUrl!).port);
          expect(companion.canUseNativeCapabilities, isTrue);
        } finally {
          await server.stop();
          pads.dispose();
        }
      },
    );

    test(
      'the shared browser pairing URL resolves to the pinned HTTPS endpoint',
      () {
        final link = ControllerLink.parse(
          'http://192.168.1.20:8787/pad?k=private-token&fp=$_testPinA&sp=8788',
          debug: false,
        );
        expect(link.uri.scheme, 'https');
        expect(link.uri.host, '192.168.1.20');
        expect(link.uri.port, 8788);
        expect(link.uri.path, '/pad');
        expect(link.uri.queryParameters['k'], 'private-token');
        expect(link.uri.queryParameters['sp'], '8788');
        expect(link.canUseNativeCapabilities, isTrue);
        expect(link.certificateFingerprint, _testPinA);
        expect(link.origin, 'https://192.168.1.20:8788');
      },
    );

    test(
      'HTTPS without a console certificate pin cannot use native features',
      () {
        final link = ControllerLink.parse(
          'https://example.org/pad',
          debug: false,
        );
        expect(link.canUseNativeCapabilities, isFalse);
      },
    );

    test('rejects malformed and duplicated certificate pins', () {
      expect(
        () => ControllerLink.parse(
          'https://console.local/pad?fp=short',
          debug: false,
        ),
        throwsFormatException,
      );
      expect(
        () => ControllerLink.parse(
          'https://console.local/pad?fp=$_testPinA&fp=$_testPinB',
          debug: false,
        ),
        throwsFormatException,
      );
    });

    test('rejects unpinned LAN HTTP, credentials and fragments', () {
      expect(
        () => ControllerLink.parse(
          'http://192.168.1.20:8787/pad?k=token',
          debug: false,
        ),
        throwsFormatException,
      );
      expect(
        () => ControllerLink.parse(
          'http://192.168.1.20:8787/pad?k=token&fp=$_testPinA',
          debug: false,
        ),
        throwsFormatException,
        reason: 'the shared pairing link must carry its secure listener port',
      );
      expect(
        () => ControllerLink.parse(
          'http://192.168.1.20:8787/pad?k=token&fp=$_testPinA&sp=8788&sp=443',
          debug: false,
        ),
        throwsFormatException,
      );
      expect(
        () => ControllerLink.parse(
          'http://192.168.1.20:8787/pad?k=token&k=other&fp=$_testPinA&sp=8788',
          debug: false,
        ),
        throwsFormatException,
      );
      expect(
        () => ControllerLink.parse(
          'https://user:password@console.local/pad',
          debug: false,
        ),
        throwsFormatException,
      );
      expect(
        () => ControllerLink.parse(
          'https://console.local/pad#token',
          debug: false,
        ),
        throwsFormatException,
      );
    });

    test(
      'allows debug loopback only and confines navigation to the paired document',
      () {
        final loopback = ControllerLink.parse(
          'http://127.0.0.1:8080/demo',
          debug: true,
        );
        expect(loopback.canUseNativeCapabilities, isTrue);
        expect(
          () =>
              ControllerLink.parse('http://127.0.0.1:8080/demo', debug: false),
          throwsFormatException,
        );

        final link = ControllerLink.parse(
          'https://console.local:8788/pad?k=token&fp=$_testPinA&sp=8788',
          debug: false,
        );
        expect(
          link.allowsMainFrame(
            Uri.parse(
              'https://console.local:8788/pad?k=token&fp=$_testPinA&sp=8788',
            ),
          ),
          isTrue,
        );
        expect(
          link.allowsMainFrame(
            Uri.parse(
              'https://console.local:8788/other?k=token&fp=$_testPinA&sp=8788',
            ),
          ),
          isFalse,
        );
        expect(
          link.allowsMainFrame(
            Uri.parse(
              'https://console.local:8788/pad?k=other&fp=$_testPinA&sp=8788',
            ),
          ),
          isFalse,
        );
        expect(
          link.allowsMainFrame(
            Uri.parse(
              'https://evil.example:8788/pad?k=token&fp=$_testPinA&sp=8788',
            ),
          ),
          isFalse,
        );
      },
    );
  });

  group('local TLS certificate pin', () {
    test(
      'matches only the current server-auth certificate in its validity period',
      () async {
        final material = await DisplayTlsMaterial.issuePinnedSelfSigned(const [
          '192.168.1.20',
        ]);
        final certificate = material.serverCertificate!;
        expect(
          CertificatePin.matches(
            certificateDer: certificate,
            expectedSha256: material.serverFingerprint,
          ),
          isTrue,
        );
        expect(
          CertificatePin.matches(
            certificateDer: [...certificate, 0],
            expectedSha256: material.serverFingerprint,
          ),
          isFalse,
        );
        expect(
          CertificatePin.matches(
            certificateDer: certificate,
            expectedSha256: material.serverFingerprint,
            now: DateTime.fromMillisecondsSinceEpoch(
              material.expiresAt + 1000,
              isUtc: true,
            ),
          ),
          isFalse,
        );
      },
    );
  });

  group('local TLS handshake', () {
    // BoringSSL (Flutter here, Android WebView on the phone) is stricter than OpenSSL about
    // certificate encoding: a malformed extension fails the handshake as CANNOT_PARSE_LEAF_CERT,
    // which the Companion shows as net::ERR_SSL_PROTOCOL_ERROR. Only a real handshake catches it.
    test(
      'the pinned self-signed endpoint completes a TLS handshake and serves /pad',
      () async {
        HttpOverrides.global = null;
        final pads = PadHub();
        final server = DisplayServer(
          tlsIssuer: DisplayTlsMaterial.issuePinnedSelfSigned,
          addressProvider: () async => const ['127.0.0.1'],
        )..pads = pads;
        final client = HttpClient();
        try {
          await server.start(port: 0, securePort: 0);
          await Future.doWhile(() async {
            if (server.padUrl(0) != null || !server.tlsStarting) return false;
            await Future<void>.delayed(const Duration(milliseconds: 10));
            return true;
          }).timeout(const Duration(seconds: 10));
          expect(server.tlsError, isNull);
          final link = ControllerLink.parse(server.padUrl(0)!);
          X509Certificate? seen;
          client.badCertificateCallback = (certificate, host, port) {
            seen = certificate;
            return CertificatePin.matches(
              certificateDer: certificate.der,
              expectedSha256: link.certificateFingerprint!,
            );
          };
          final response = await (await client.getUrl(link.uri)).close();
          expect(response.statusCode, 200);
          await response.drain<void>();
          expect(
            seen,
            isNotNull,
            reason: 'the certificate is self-signed, so only the pin admits it',
          );
        } finally {
          client.close(force: true);
          await server.stop();
        }
      },
    );
  });

  group('motion protocol and diagnostics', () {
    test('validates request rate and at least one sensor', () {
      expect(
        MotionRequest.fromJson({
          'sampleRate': 100,
          'accelerometer': true,
          'gyroscope': false,
        }).sampleRateHz,
        100,
      );
      expect(
        () => MotionRequest.fromJson({'sampleRate': 201}),
        throwsFormatException,
      );
      expect(
        () => MotionRequest.fromJson({
          'accelerometer': false,
          'gyroscope': false,
          'orientation': false,
        }),
        throwsFormatException,
      );
      expect(
        () => MotionRequest.fromJson({'gyroscope': 'yes'}),
        throwsFormatException,
      );
    });

    test('keeps native batch age and records the Flutter receipt time', () {
      final batch = MotionBatch.fromMap({
        'type': 'batch',
        'requestedSampleRateHz': 100,
        'droppedSinceLastBatch': 2,
        'samples': [
          {
            'sensor': 'linearAcceleration',
            'timestampNs': 1_000_000,
            'x': 1.0,
            'y': 2.0,
            'z': 3.0,
            'queueAgeUs': 1200,
            'nativeBatchAgeUs': 6400,
          },
        ],
      });

      expect(batch.samples.single.queueAgeUs, 1200);
      expect(batch.samples.single.nativeBatchAgeUs, 6400);
      expect(batch.samples.single.toJson()['nativeBatchAgeUs'], 6400);
      expect(batch.receivedAtUs, greaterThan(0));
    });

    test(
      'measures cadence from native timestamps and reports bounded queue drops',
      () {
        final stats = MotionDiagnosticsAccumulator();
        stats.add(
          const MotionBatch(
            requestedSampleRateHz: 100,
            droppedSamples: 2,
            samples: [
              MotionSample(
                sensor: 'gyroscope',
                timestampNs: 1_000_000,
                x: 0,
                y: 0,
                z: 0,
                queueAgeUs: 1500,
              ),
              MotionSample(
                sensor: 'gyroscope',
                timestampNs: 11_000_000,
                x: 0,
                y: 0,
                z: 0,
                queueAgeUs: 1000,
              ),
              MotionSample(
                sensor: 'accelerometer',
                timestampNs: 5_000_000,
                x: 1,
                y: 2,
                z: 3,
                queueAgeUs: 500,
              ),
            ],
          ),
        );
        stats.add(
          const MotionBatch(
            requestedSampleRateHz: 100,
            droppedSamples: 1,
            samples: [
              MotionSample(
                sensor: 'gyroscope',
                timestampNs: 21_000_000,
                x: 0,
                y: 0,
                z: 0,
                queueAgeUs: 2000,
              ),
            ],
          ),
        );

        expect(stats.samplesFor('gyroscope'), 3);
        expect(stats.measuredHz('gyroscope'), closeTo(100, .01));
        expect(stats.p95IntervalMs('gyroscope'), 10);
        expect(stats.droppedSamples, 3);
        expect(stats.p95QueueAgeMs, 2);
      },
    );
  });
}
