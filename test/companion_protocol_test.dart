import 'package:flutter_test/flutter_test.dart';
import 'package:motion_games/companion/certificate_pin.dart';
import 'package:motion_games/companion/controller_link.dart';
import 'package:motion_games/companion/motion_platform.dart';
import 'package:motion_games/display_tls.dart';

const _testPinA =
    'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const _testPinB =
    'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('companion pairing URL policy', () {
    test('accepts HTTPS and retains the session path and token', () {
      final link = ControllerLink.parse(
        'https://console.local/controller/bowling?k=private-token&fp=$_testPinA',
        debug: false,
      );
      expect(link.uri.path, '/controller/bowling');
      expect(link.uri.queryParameters['k'], 'private-token');
      expect(link.canUseNativeCapabilities, isTrue);
      expect(link.certificateFingerprint, _testPinA);
      expect(link.origin, 'https://console.local:443');
    });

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

    test('rejects LAN HTTP, credentials and fragments', () {
      expect(
        () => ControllerLink.parse(
          'http://192.168.1.20:8787/pad?k=token',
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
          'https://console.local/pad?k=token&fp=$_testPinA',
          debug: false,
        );
        expect(
          link.allowsMainFrame(
            Uri.parse('https://console.local/pad?k=token&fp=$_testPinA'),
          ),
          isTrue,
        );
        expect(
          link.allowsMainFrame(
            Uri.parse('https://console.local/other?k=token&fp=$_testPinA'),
          ),
          isFalse,
        );
        expect(
          link.allowsMainFrame(
            Uri.parse('https://console.local/pad?k=other&fp=$_testPinA'),
          ),
          isFalse,
        );
        expect(
          link.allowsMainFrame(
            Uri.parse('https://evil.example/pad?k=token&fp=$_testPinA'),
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
