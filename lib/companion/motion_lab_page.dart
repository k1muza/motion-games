import 'dart:async';
import 'dart:convert';
import 'dart:io' show Platform;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:webview_flutter/webview_flutter.dart';

import 'motion_platform.dart';
import 'wake_lock.dart';

/// Offline, bundled HTML lab. No pairing or browser motion permissions.
class MotionLabPage extends StatefulWidget {
  const MotionLabPage({super.key, this.golf = false});
  final bool golf;

  @override
  State<MotionLabPage> createState() => _MotionLabPageState();
}

class _MotionLabPageState extends State<MotionLabPage> {
  String get _asset => widget.golf
      ? 'assets/motion_lab/golf.html'
      : 'assets/motion_lab/index.html';
  static const _files = MethodChannel('companion/files');
  static const _haptics = MethodChannel('companion/lab_haptics');
  late final WebViewController _web;
  late final MotionCapabilityService _motion;
  StreamSubscription<MotionBatch>? _subscription;
  Timer? _timer;
  final List<Map<String, Object?>> _pending = [];
  bool _ready = false, _accept = false, _busy = false, _sending = false;
  bool _interrupted = false, _detectionMode = false;
  int _nativeDrops = 0, _bridgeDrops = 0;
  String? _error;

  @override
  void initState() {
    super.initState();
    if (!Platform.isAndroid) return;
    _motion = MotionCapabilityService(
      onLifecycleEvent: (event) {
        if (event == 'suspended' && _accept) {
          _interrupted = true;
          _accept = false;
          if (!_busy) unawaited(_interrupt());
        }
      },
    );
    _web = WebViewController();
    _subscription = _motion.batches.listen(_receive);
    _timer = Timer.periodic(const Duration(milliseconds: 50), (_) {
      if (!_sending && _pending.isNotEmpty) unawaited(_flush());
    });
    unawaited(_prepare());
  }

  Future<void> _prepare() async {
    try {
      await _web.setJavaScriptMode(JavaScriptMode.unrestricted);
      await _web.setBackgroundColor(const Color(0xff08131f));
      await _web.addJavaScriptChannel(
        'MotionLabNative',
        onMessageReceived: (message) => unawaited(_command(message.message)),
      );
      await _web.setNavigationDelegate(
        NavigationDelegate(
          onNavigationRequest: (request) =>
              request.isMainFrame &&
                  request.url == 'file:///android_asset/flutter_assets/$_asset'
              ? NavigationDecision.navigate
              : NavigationDecision.prevent,
          onWebResourceError: (error) {
            if (error.isForMainFrame != false && mounted) {
              setState(() => _error = error.description);
            }
          },
        ),
      );
      await _web.loadFlutterAsset(_asset);
      if (mounted) setState(() => _ready = true);
    } catch (error) {
      if (mounted) setState(() => _error = error.toString());
    }
  }

  void _receive(MotionBatch batch) {
    if (!_accept) return;
    _nativeDrops += batch.droppedSamples;
    for (final sample in batch.samples) {
      if (_pending.length >= 2400) {
        _bridgeDrops++;
        continue;
      }
      _pending.add({
        ...sample.toJson(),
        // Preserve exact monotonic nanoseconds across the JS number boundary.
        'timestampNs': sample.timestampNs.toString(),
      });
    }
    // Detection feedback is latency-sensitive; retain the timer as a fallback.
    if (_detectionMode && !_sending && _pending.isNotEmpty) unawaited(_flush());
  }

  Future<void> _send(String function, Object data) async {
    if (!mounted) return;
    final json = jsonEncode(data);
    await _web.runJavaScript('window.motionLab.$function($json)');
  }

  Future<void> _flush() async {
    if (_sending || _pending.isEmpty || !mounted) return;
    _sending = true;
    final items = List<Map<String, Object?>>.of(_pending);
    _pending.clear();
    try {
      await _send('batch', {
        'samples': items,
        'nativeDrops': _nativeDrops,
        'bridgeDrops': _bridgeDrops,
      });
    } catch (_) {
      _bridgeDrops += items.length;
    } finally {
      _sending = false;
    }
  }

  Future<void> _status(String state, [String? detail]) => _send('status', {
    'state': state,
    'detail': detail,
    'nativeDrops': _nativeDrops,
    'bridgeDrops': _bridgeDrops,
  });

  Future<void> _interrupt() async {
    _busy = true;
    try {
      await _finish('Interrupted by app backgrounding');
    } finally {
      _busy = false;
    }
  }

  Future<void> _command(String message) async {
    if (!mounted || _busy) return;
    _busy = true;
    try {
      final data = jsonDecode(message);
      if (data is! Map) return;
      switch (data['command']) {
        case 'ready':
          await _send('capabilities', await _motion.discover());
          break;
        case 'start':
          if (_motion.active || _accept) return;
          while (_sending && mounted) {
            await Future<void>.delayed(const Duration(milliseconds: 10));
          }
          if (!mounted) return;
          _pending.clear();
          _nativeDrops = _bridgeDrops = 0;
          _interrupted = false;
          _detectionMode =
              data['mode'] == 'detection' || data['mode'] == 'position';
          _accept = true;
          final result = await _motion.start(
            MotionRequest(
              sampleRateHz: data['rate'] == 50 ? 50 : 100,
              linearAcceleration: true,
              orientation: true,
            ),
          );
          if (!mounted) return;
          if (_interrupted || !_motion.active) {
            await _finish('Interrupted while starting');
            break;
          }
          await CompanionWakeLock.setEnabled(true);
          if (_interrupted) {
            await _finish('Interrupted while starting');
            break;
          }
          await _send('started', result);
          await _status('recording');
          break;
        case 'cue':
          if (!_accept || !_motion.active) return;
          final kind = data['kind'];
          final token = data['token'];
          if ((kind != 'ready' &&
                  kind != 'captured' &&
                  kind != 'release' &&
                  kind != 'lock') ||
              token is! int)
            return;
          final cue = await _haptics.invokeMapMethod<String, Object?>('cue', {
            'kind': kind,
          });
          await _send('cue', {'token': token, ...?cue});
          break;
        case 'stop':
          await _finish('Capture stopped');
          break;
        case 'export':
          if (_accept || _motion.active) return;
          final contents = data['contents'];
          if (contents is! String || contents.length > 8 * 1024 * 1024) {
            throw const FormatException('Recording is too large or invalid.');
          }
          final stamp = DateTime.now().millisecondsSinceEpoch;
          await _files.invokeMethod<void>('shareJson', {
            'name': '${widget.golf ? 'golf' : 'bowling'}-motion-$stamp.json',
            'contents': contents,
          });
          await _status('stopped', 'Android share sheet opened');
          break;
      }
    } catch (error) {
      if (_accept || _motion.active) await _finish('Capture failed');
      await _status('error', error.toString());
    } finally {
      _busy = false;
    }
  }

  Future<void> _finish(String reason) async {
    _accept = false;
    await _motion.stop();
    await CompanionWakeLock.setEnabled(false);
    while (_sending && mounted) {
      await Future<void>.delayed(const Duration(milliseconds: 10));
    }
    await _flush();
    await _status('stopped', reason);
  }

  @override
  void dispose() {
    if (Platform.isAndroid) {
      _accept = false;
      _timer?.cancel();
      unawaited(_subscription?.cancel());
      _motion.dispose();
      unawaited(CompanionWakeLock.setEnabled(false));
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: const Color(0xff08131f),
    appBar: AppBar(
      title: Text(widget.golf ? 'Golf Motion Playground' : 'Motion Lab'),
    ),
    body: SafeArea(
      child: !Platform.isAndroid
          ? const Center(child: Text('Native motion lab requires Android.'))
          : _error != null
          ? Center(child: Text(_error!))
          : _ready
          ? WebViewWidget(controller: _web)
          : const Center(child: CircularProgressIndicator()),
    ),
  );
}
