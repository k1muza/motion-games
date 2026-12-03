import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

const int minimumMotionRateHz = 15;
const int maximumMotionRateHz = 200;
const int defaultMotionRateHz = 100;

const _motionMethods = MethodChannel('companion/motion');
const _motionEvents = EventChannel('companion/motion/events');
final Stopwatch _motionMonotonicClock = Stopwatch()..start();
int motionMonotonicNowUs() => _motionMonotonicClock.elapsedMicroseconds;

@immutable
class MotionRequest {
  const MotionRequest({
    this.accelerometer = true,
    this.gyroscope = true,
    this.linearAcceleration = false,
    this.orientation = false,
    this.sampleRateHz = defaultMotionRateHz,
  });

  final bool accelerometer;
  final bool gyroscope;
  final bool linearAcceleration;
  final bool orientation;
  final int sampleRateHz;

  Map<String, Object> toPlatformArguments() => {
    'sampleRate': sampleRateHz,
    'sensors': {
      'accelerometer': accelerometer,
      'gyroscope': gyroscope,
      'linearAcceleration': linearAcceleration,
      'orientation': orientation,
    },
  };

  Map<String, Object> toJson() => {
    'accelerometer': accelerometer,
    'gyroscope': gyroscope,
    'linearAcceleration': linearAcceleration,
    'orientation': orientation,
    'sampleRate': sampleRateHz,
  };

  factory MotionRequest.fromJson(Object? value) {
    if (value is! Map) {
      throw const FormatException('Motion options must be an object.');
    }
    final rate = value['sampleRate'] ?? defaultMotionRateHz;
    if (rate is! num ||
        rate.toInt() != rate ||
        rate.toInt() < minimumMotionRateHz ||
        rate.toInt() > maximumMotionRateHz) {
      throw FormatException(
        'sampleRate must be between $minimumMotionRateHz and $maximumMotionRateHz Hz.',
      );
    }
    bool flag(String key, {required bool fallback}) {
      final item = value[key];
      if (item == null) {
        return fallback;
      }
      if (item is! bool) {
        throw FormatException('$key must be true or false.');
      }
      return item;
    }

    final request = MotionRequest(
      accelerometer: flag('accelerometer', fallback: true),
      gyroscope: flag('gyroscope', fallback: true),
      linearAcceleration: flag('linearAcceleration', fallback: false),
      orientation: flag('orientation', fallback: false),
      sampleRateHz: rate.toInt(),
    );
    if (!request.accelerometer &&
        !request.gyroscope &&
        !request.linearAcceleration &&
        !request.orientation) {
      throw const FormatException('Select at least one motion sensor.');
    }
    return request;
  }
}

@immutable
class MotionSample {
  const MotionSample({
    required this.sensor,
    required this.timestampNs,
    required this.x,
    required this.y,
    required this.z,
    this.w,
    this.queueAgeUs = 0,
    this.nativeBatchAgeUs = 0,
  });

  final String sensor;
  final int timestampNs;
  final double x;
  final double y;
  final double z;
  final double? w;
  final int queueAgeUs;
  final int nativeBatchAgeUs;

  Map<String, Object> toJson() => {
    'sensor': sensor,
    'timestampNs': timestampNs,
    'x': x,
    'y': y,
    'z': z,
    'w': ?w,
    'queueAgeUs': queueAgeUs,
    'nativeBatchAgeUs': nativeBatchAgeUs,
  };

  factory MotionSample.fromMap(Object? value) {
    if (value is! Map ||
        value['sensor'] is! String ||
        value['timestampNs'] is! num) {
      throw const FormatException('Invalid motion sample.');
    }
    double number(String key) {
      final item = value[key];
      if (item is! num || !item.toDouble().isFinite) {
        throw FormatException('Invalid motion sample field: $key.');
      }
      return item.toDouble();
    }

    final w = value['w'];
    if (w != null && (w is! num || !w.toDouble().isFinite)) {
      throw const FormatException('Invalid orientation quaternion.');
    }
    return MotionSample(
      sensor: value['sensor'] as String,
      timestampNs: (value['timestampNs'] as num).toInt(),
      x: number('x'),
      y: number('y'),
      z: number('z'),
      w: (w as num?)?.toDouble(),
      queueAgeUs: value['queueAgeUs'] is num
          ? (value['queueAgeUs'] as num).toInt()
          : 0,
      nativeBatchAgeUs: value['nativeBatchAgeUs'] is num
          ? (value['nativeBatchAgeUs'] as num).toInt()
          : 0,
    );
  }
}

@immutable
class MotionBatch {
  const MotionBatch({
    required this.requestedSampleRateHz,
    required this.droppedSamples,
    required this.samples,
    this.receivedAtUs = 0,
  });

  final int requestedSampleRateHz;
  final int droppedSamples;
  final List<MotionSample> samples;
  final int receivedAtUs;

  factory MotionBatch.fromMap(Object? value) {
    if (value is! Map ||
        value['type'] != 'batch' ||
        value['samples'] is! List) {
      throw const FormatException('Invalid motion batch.');
    }
    return MotionBatch(
      requestedSampleRateHz:
          (value['requestedSampleRateHz'] as num?)?.toInt() ?? 0,
      droppedSamples: (value['droppedSinceLastBatch'] as num?)?.toInt() ?? 0,
      samples: (value['samples'] as List)
          .map(MotionSample.fromMap)
          .toList(growable: false),
      receivedAtUs: motionMonotonicNowUs(),
    );
  }
}

/// Bounded, timestamp-based measurements; requested sampling rate is never used as a proxy for delivery.
class MotionDiagnosticsAccumulator {
  final Map<String, int> _count = {};
  final Map<String, int> _lastTimestamp = {};
  final Map<String, List<double>> _intervalMs = {};
  final List<double> _queueAgeMs = [];
  int _dropped = 0;

  int get droppedSamples => _dropped;
  int samplesFor(String sensor) => _count[sensor] ?? 0;

  double? measuredHz(String sensor) {
    final values = _intervalMs[sensor];
    if (values == null || values.isEmpty) return null;
    final mean = values.reduce((a, b) => a + b) / values.length;
    return mean <= 0 ? null : 1000 / mean;
  }

  double? p95IntervalMs(String sensor) => _percentile(_intervalMs[sensor], .95);
  double? get p95QueueAgeMs => _percentile(_queueAgeMs, .95);

  void add(MotionBatch batch) {
    _dropped += batch.droppedSamples;
    for (final sample in batch.samples) {
      final previous = _lastTimestamp[sample.sensor];
      if (previous != null && sample.timestampNs > previous) {
        _boundedAdd(
          _intervalMs.putIfAbsent(sample.sensor, () => []),
          (sample.timestampNs - previous) / 1e6,
        );
      }
      if (previous == null || sample.timestampNs > previous) {
        _lastTimestamp[sample.sensor] = sample.timestampNs;
      }
      _count.update(sample.sensor, (value) => value + 1, ifAbsent: () => 1);
      _boundedAdd(_queueAgeMs, sample.queueAgeUs / 1000);
    }
  }

  void reset() {
    _count.clear();
    _lastTimestamp.clear();
    _intervalMs.clear();
    _queueAgeMs.clear();
    _dropped = 0;
  }

  static void _boundedAdd(List<double> list, double value) {
    if (list.length == 256) list.removeAt(0);
    list.add(value);
  }

  static double? _percentile(List<double>? values, double p) {
    if (values == null || values.isEmpty) return null;
    final sorted = List<double>.of(values)..sort();
    return sorted[((sorted.length * p).ceil() - 1)
        .clamp(0, sorted.length - 1)
        .toInt()];
  }
}

class MotionCapabilityService extends ChangeNotifier
    with WidgetsBindingObserver {
  MotionCapabilityService({this.onLifecycleEvent}) {
    WidgetsBinding.instance.addObserver(this);
  }

  final void Function(String type)? onLifecycleEvent;
  final diagnostics = MotionDiagnosticsAccumulator();
  final _batches = StreamController<MotionBatch>.broadcast();
  StreamSubscription<Object?>? _subscription;
  Map<String, Object?> capabilityMap = const {};
  Map<String, Object?> startResult = const {};
  String? error;
  bool active = false;
  bool suspended = false;
  bool disposed = false;
  bool _starting = false;
  int _startGeneration = 0;

  Stream<MotionBatch> get batches => _batches.stream;

  Future<Map<String, Object?>> discover() async {
    try {
      capabilityMap =
          await _motionMethods.invokeMapMethod<String, Object?>(
            'capabilities',
          ) ??
          const {};
      error = null;
    } on MissingPluginException {
      capabilityMap = const {'platform': 'unsupported'};
      error = 'Native motion sensing is not available on this platform yet.';
    } on PlatformException catch (e) {
      error = e.message ?? 'Motion capability discovery failed.';
    }
    if (!disposed) notifyListeners();
    return capabilityMap;
  }

  Future<Map<String, Object?>> start(MotionRequest request) async {
    if (request.sampleRateHz < minimumMotionRateHz ||
        request.sampleRateHz > maximumMotionRateHz) {
      throw const FormatException('Unsupported sensor sampling rate.');
    }
    if (disposed) {
      throw StateError('Motion service is disposed.');
    }
    if (_starting || active) {
      throw const MotionCapabilityException(
        'ALREADY_ACTIVE',
        'Stop the current motion subscription before starting another.',
      );
    }
    _starting = true;
    final generation = ++_startGeneration;
    try {
      await _subscription?.cancel();
      if (disposed || generation != _startGeneration) {
        throw const MotionCapabilityException(
          'SESSION_ENDED',
          'The controller page stopped while sensors were starting.',
        );
      }
      _subscription = _motionEvents.receiveBroadcastStream().listen(
        _receive,
        onError: _receiveError,
      );
      final value = await _motionMethods.invokeMapMethod<String, Object?>(
        'start',
        request.toPlatformArguments(),
      );
      if (disposed || generation != _startGeneration) {
        await _motionMethods.invokeMethod<void>('stop');
        throw const MotionCapabilityException(
          'SESSION_ENDED',
          'The controller page stopped while sensors were starting.',
        );
      }
      startResult = value ?? const {};
      active = true;
      suspended = false;
      diagnostics.reset();
      error = null;
      notifyListeners();
      return startResult;
    } catch (e) {
      await _subscription?.cancel();
      _subscription = null;
      if (generation == _startGeneration) {
        active = false;
        error = e is PlatformException
            ? e.message ?? e.code
            : e is MotionCapabilityException
            ? e.message
            : 'Motion sensors could not be started.';
      }
      if (!disposed) notifyListeners();
      rethrow;
    } finally {
      _starting = false;
    }
  }

  Future<void> stop({bool requireFreshStart = false}) async {
    _startGeneration++;
    active = false;
    try {
      await _motionMethods.invokeMethod<void>('stop');
    } on MissingPluginException {
      // The service is also used by the cross-platform companion shell.
    } on PlatformException catch (e) {
      error = e.message ?? 'Motion sensors could not be stopped.';
    }
    await _subscription?.cancel();
    _subscription = null;
    if (requireFreshStart) suspended = true;
    if (!disposed) notifyListeners();
  }

  void _receive(Object? value) {
    if (!active || disposed) return;
    try {
      final batch = MotionBatch.fromMap(value);
      diagnostics.add(batch);
      _batches.add(batch);
      notifyListeners();
    } on FormatException catch (e) {
      error = e.message;
      notifyListeners();
    }
  }

  void _receiveError(Object error) {
    if (disposed) return;
    this.error = error.toString();
    notifyListeners();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.inactive ||
        state == AppLifecycleState.hidden ||
        state == AppLifecycleState.paused ||
        state == AppLifecycleState.detached) {
      if (active || _starting) {
        unawaited(stop(requireFreshStart: true));
        unawaited(_clearWakeLock());
        onLifecycleEvent?.call('suspended');
      }
    } else if (state == AppLifecycleState.resumed && suspended) {
      onLifecycleEvent?.call('resumed');
      suspended = false;
    }
  }

  Future<void> _clearWakeLock() async {
    const channel = MethodChannel('companion/wake_lock');
    try {
      await channel.invokeMethod<void>('setEnabled', {'enabled': false});
    } on MissingPluginException {
      // The native implementation is currently Android-only.
    }
  }

  @override
  void dispose() {
    disposed = true;
    WidgetsBinding.instance.removeObserver(this);
    unawaited(_disposeAsync());
    super.dispose();
  }

  Future<void> _disposeAsync() async {
    await stop();
    await _batches.close();
  }
}

class MotionCapabilityException implements Exception {
  const MotionCapabilityException(this.code, this.message);

  final String code;
  final String message;
}
