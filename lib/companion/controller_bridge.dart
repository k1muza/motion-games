import 'dart:async';
import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:webview_flutter/webview_flutter.dart';

import 'controller_link.dart';
import 'motion_platform.dart';
import 'wake_lock.dart';

const int controllerBridgeVersion = 1;
const int _maxExportBytes = 16 * 1024 * 1024;
const int _maxBridgeMessageChars = _maxExportBytes + 8192;

/// Validates and dispatches requests made by an authorised controller document.
class ControllerBridgeDispatcher {
  ControllerBridgeDispatcher({
    required this.webView,
    required this.link,
    required this.motion,
  }) {
    _sampleSubscription = motion.batches.listen(_sendBatch);
  }

  final WebViewController webView;
  final ControllerLink link;
  final MotionCapabilityService motion;
  StreamSubscription<MotionBatch>? _sampleSubscription;
  final Stopwatch _clock = Stopwatch()..start();
  final List<int> _requestTimesUs = [];
  final List<int> _hapticTimesUs = [];
  bool _documentAuthorised = false;
  bool _certificatePinVerified = false;
  bool _keepAwake = false;
  bool _closed = false;
  int _documentGeneration = 0;
  MotionBatch? _pendingBatch;
  bool _drainingBatches = false;
  int _coalescedBridgeSamples = 0;

  bool get _nativeTrustReady =>
      link.developmentLoopback ||
      (link.certificateFingerprint != null && _certificatePinVerified);

  void certificatePinVerified() => _certificatePinVerified = true;

  void documentStarted(String url) {
    _documentGeneration++;
    _pendingBatch = null;
    _coalescedBridgeSamples = 0;
    final uri = Uri.tryParse(url);
    _documentAuthorised = uri != null && link.allowsMainFrame(uri);
    if (!_documentAuthorised) _certificatePinVerified = false;
    unawaited(motion.stop());
    unawaited(_setKeepAwake(false));
  }

  void documentFinished(String url) {
    final uri = Uri.tryParse(url);
    _documentAuthorised = uri != null && link.allowsMainFrame(uri);
  }

  Future<void> handle(JavaScriptMessage message) async {
    if (_closed || message.message.length > _maxBridgeMessageChars) return;
    Object? decoded;
    try {
      decoded = jsonDecode(message.message);
    } on FormatException {
      return;
    }
    if (decoded is! Map<String, dynamic>) return;
    final id = decoded['id'];
    if (id is! String || id.length > 64) return;
    if (!_documentAuthorised) {
      _reply(
        id,
        errorCode: 'PAGE_NOT_AUTHORISED',
        message: 'The current page is not authorised.',
      );
      return;
    }
    final nowUs = _clock.elapsedMicroseconds;
    _trim(_requestTimesUs, nowUs);
    if (_requestTimesUs.length >= 40) {
      _reply(
        id,
        errorCode: 'RATE_LIMITED',
        message: 'Too many bridge requests.',
      );
      return;
    }
    _requestTimesUs.add(nowUs);
    if (decoded['v'] != controllerBridgeVersion) {
      _reply(
        id,
        errorCode: 'UNSUPPORTED_VERSION',
        message: 'Unsupported controller bridge version.',
      );
      return;
    }
    final method = decoded['method'];
    final params = decoded['params'] ?? const <String, Object?>{};
    if (method is! String || params is! Map) {
      _reply(
        id,
        errorCode: 'INVALID_MESSAGE',
        message: 'The bridge request has an invalid shape.',
      );
      return;
    }
    if (method != 'files.exportJson' && message.message.length > 8192) return;

    final generation = _documentGeneration;
    try {
      final value = await _dispatch(method, Map<String, Object?>.from(params));
      if (_closed || generation != _documentGeneration) {
        if (method == 'motion.start') await motion.stop();
        if (method == 'screen.keepAwake') await _setKeepAwake(false);
        return;
      }
      _reply(id, value: value);
    } on BridgeRequestException catch (e) {
      _reply(id, errorCode: e.code, message: e.message);
    } on PlatformException catch (e) {
      _reply(
        id,
        errorCode: e.code,
        message: e.message ?? 'Native request failed.',
      );
    } on MotionCapabilityException catch (e) {
      _reply(id, errorCode: e.code, message: e.message);
    } on FormatException catch (e) {
      _reply(id, errorCode: 'INVALID_ARGUMENT', message: e.message);
    } catch (_) {
      _reply(
        id,
        errorCode: 'NATIVE_ERROR',
        message: 'The native capability request failed.',
      );
    }
  }

  Future<Object?> _dispatch(String method, Map<String, Object?> params) async {
    switch (method) {
      case 'capabilities.get':
        final native = _nativeTrustReady
            ? await motion.discover()
            : const <String, Object?>{};
        return <String, Object?>{
          'native': _nativeTrustReady,
          'bridgeVersion': controllerBridgeVersion,
          'platform': native['platform'] ?? 'webview',
          'sensors': native,
          'haptics': _nativeTrustReady,
          'screenWake': _nativeTrustReady,
          'fileExport': _nativeTrustReady,
          'permission': !_nativeTrustReady
              ? 'not_available'
              : native['runtimePermissionRequired'] == false
              ? 'not_required'
              : 'platform_managed',
        };
      case 'motion.start':
        _requireNativeTrust();
        final request = MotionRequest.fromJson(params);
        return await motion.start(request);
      case 'motion.stop':
        await motion.stop();
        return const {'stopped': true};
      case 'haptics.trigger':
        _requireNativeTrust();
        _checkHapticRate();
        final effect = params['effect'] ?? 'light';
        if (effect is! String ||
            !const {
              'light',
              'medium',
              'heavy',
              'success',
              'warning',
            }.contains(effect)) {
          throw const FormatException(
            'effect must be light, medium, heavy, success, or warning.',
          );
        }
        switch (effect) {
          case 'light':
            await HapticFeedback.lightImpact();
          case 'medium':
          case 'success':
            await HapticFeedback.mediumImpact();
          case 'heavy':
          case 'warning':
            await HapticFeedback.heavyImpact();
        }
        return const {'triggered': true};
      case 'screen.keepAwake':
        _requireNativeTrust();
        final enabled = params['enabled'];
        if (enabled is! bool) {
          throw const FormatException('enabled must be true or false.');
        }
        await _setKeepAwake(enabled);
        return {'enabled': _keepAwake};
      case 'files.exportJson':
        _requireNativeTrust();
        final name = params['name'];
        final contents = params['contents'];
        if (name is! String ||
            !RegExp(
              r'^[A-Za-z0-9][A-Za-z0-9._-]{0,79}\.json$',
            ).hasMatch(name)) {
          throw const FormatException('name must be a safe JSON filename.');
        }
        if (contents is! String ||
            contents.length > _maxExportBytes ||
            utf8.encode(contents).length > _maxExportBytes) {
          throw const FormatException(
            'The JSON export is too large or invalid.',
          );
        }
        try {
          jsonDecode(contents);
        } on FormatException {
          throw const FormatException('The export must contain valid JSON.');
        }
        await const MethodChannel(
          'companion/files',
        ).invokeMethod<void>('shareJson', {'name': name, 'contents': contents});
        return const {'shared': true};
      default:
        throw const BridgeRequestException(
          'METHOD_NOT_SUPPORTED',
          'The requested controller capability is not supported.',
        );
    }
  }

  void _requireNativeTrust() {
    if (!_nativeTrustReady || !_documentAuthorised) {
      throw const BridgeRequestException(
        'SECURE_SESSION_REQUIRED',
        'Native capabilities need a secure paired controller page.',
      );
    }
  }

  void _checkHapticRate() {
    final now = _clock.elapsedMicroseconds;
    _trim(_hapticTimesUs, now);
    if (_hapticTimesUs.length >= 8) {
      throw const BridgeRequestException(
        'RATE_LIMITED',
        'Haptic requests are limited to eight per second.',
      );
    }
    _hapticTimesUs.add(now);
  }

  Future<void> _setKeepAwake(bool enabled) async {
    if (_keepAwake == enabled) return;
    _keepAwake = enabled;
    await CompanionWakeLock.setEnabled(enabled);
  }

  void _sendBatch(MotionBatch batch) {
    if (_closed || !_documentAuthorised) return;
    final old = _pendingBatch;
    if (old != null) {
      _coalescedBridgeSamples += old.samples.length + old.droppedSamples;
    }
    _pendingBatch = batch;
    if (!_drainingBatches) unawaited(_drainBatches());
  }

  Future<void> _drainBatches() async {
    if (_drainingBatches) return;
    _drainingBatches = true;
    final generation = _documentGeneration;
    try {
      while (!_closed &&
          generation == _documentGeneration &&
          _pendingBatch != null) {
        final batch = _pendingBatch!;
        _pendingBatch = null;
        final dropped = batch.droppedSamples + _coalescedBridgeSamples;
        _coalescedBridgeSamples = 0;
        final value = {
          'type': 'motion.sample',
          'payload': {
            'requestedSampleRateHz': batch.requestedSampleRateHz,
            'droppedSamples': dropped,
            'bridgeAgeUs': (motionMonotonicNowUs() - batch.receivedAtUs)
                .clamp(0, 0x7fffffff)
                .toInt(),
            'samples': batch.samples
                .map((sample) => sample.toJson())
                .toList(growable: false),
          },
        };
        await webView.runJavaScript(
          'window.__ControllerBridge?.receive(${jsonEncode(value)});',
        );
      }
    } catch (_) {
      // A page can be navigating while a batch is in the WebView queue.
    } finally {
      _drainingBatches = false;
      if (!_closed && _documentAuthorised && _pendingBatch != null) {
        unawaited(_drainBatches());
      }
    }
  }

  void sendLifecycle(String type) {
    if (type == 'suspended' || type == 'resumed') {
      _send({'type': 'lifecycle.$type', 'payload': const {}});
    }
  }

  void _reply(String id, {Object? value, String? errorCode, String? message}) {
    _send({
      'id': id,
      'ok': errorCode == null,
      if (errorCode == null) 'value': value,
      if (errorCode != null)
        'error': {'code': errorCode, 'message': message ?? errorCode},
    });
  }

  void _send(Map<String, Object?> value) {
    if (_closed || !_documentAuthorised) return;
    final encoded = jsonEncode(value);
    unawaited(
      webView
          .runJavaScript('window.__ControllerBridge?.receive($encoded);')
          .catchError((_) {}),
    );
  }

  static void _trim(List<int> values, int nowUs) =>
      values.removeWhere((value) => nowUs - value >= 1000000);

  Future<void> close() async {
    if (_closed) return;
    _closed = true;
    _documentGeneration++;
    _documentAuthorised = false;
    _pendingBatch = null;
    await motion.stop();
    await _setKeepAwake(false);
    await _sampleSubscription?.cancel();
    _sampleSubscription = null;
  }
}

class BridgeRequestException implements Exception {
  const BridgeRequestException(this.code, this.message);
  final String code;
  final String message;
}
