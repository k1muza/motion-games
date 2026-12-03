import 'dart:async';

import 'package:flutter/material.dart';

import '../ui/theme.dart';
import 'motion_platform.dart';

class CompanionDiagnosticsPage extends StatefulWidget {
  const CompanionDiagnosticsPage({super.key, this.service});

  /// Pass the live controller service to inspect its stream without starting a second subscription.
  final MotionCapabilityService? service;

  @override
  State<CompanionDiagnosticsPage> createState() =>
      _CompanionDiagnosticsPageState();
}

class _CompanionDiagnosticsPageState extends State<CompanionDiagnosticsPage> {
  late final MotionCapabilityService _service =
      widget.service ?? MotionCapabilityService();
  final List<(double, double, double)> _trace = [];
  StreamSubscription<MotionBatch>? _subscription;

  @override
  void initState() {
    super.initState();
    unawaited(_service.discover());
    _subscription = _service.batches.listen(_collect);
  }

  void _collect(MotionBatch batch) {
    final samples = batch.samples.where(
      (sample) => sample.sensor == 'accelerometer',
    );
    if (samples.isEmpty || !mounted) return;
    setState(() {
      for (final sample in samples) {
        _trace.add((sample.x, sample.y, sample.z));
        if (_trace.length > 160) _trace.removeAt(0);
      }
    });
  }

  Future<void> _togglePreview() async {
    try {
      if (_service.active) {
        await _service.stop();
      } else {
        await _service.start(
          const MotionRequest(
            accelerometer: true,
            gyroscope: true,
            orientation: true,
            sampleRateHz: defaultMotionRateHz,
          ),
        );
      }
    } catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(error.toString())));
    }
  }

  @override
  void dispose() {
    unawaited(_subscription?.cancel());
    if (widget.service == null) _service.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: Palette.bgBottom,
    appBar: AppBar(title: const Text('Motion diagnostics')),
    body: AppBackground(
      child: SafeArea(
        child: ListenableBuilder(
          listenable: _service,
          builder: (context, _) {
            final caps = _service.capabilityMap;
            return ListView(
              padding: const EdgeInsets.fromLTRB(18, 12, 18, 28),
              children: [
                GlassCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          const Icon(
                            Icons.sensors_rounded,
                            color: Palette.accent,
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Text(
                              _service.active
                                  ? 'Motion stream active'
                                  : 'Motion stream stopped',
                              style: const TextStyle(
                                fontWeight: FontWeight.w800,
                                fontSize: 17,
                              ),
                            ),
                          ),
                          StatusPill(
                            label: _service.active ? 'LIVE' : 'IDLE',
                            color: _service.active
                                ? Palette.accent
                                : Palette.muted,
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Text(
                        'Platform: ${caps['platform'] ?? 'checking'} · requested rate: ${_service.startResult['requestedSampleRateHz'] ?? '—'} Hz',
                        style: const TextStyle(color: Palette.muted),
                      ),
                      if (_service.error != null) ...[
                        const SizedBox(height: 8),
                        Text(
                          _service.error!,
                          style: const TextStyle(color: Palette.danger),
                        ),
                      ],
                      const SizedBox(height: 14),
                      SizedBox(
                        width: double.infinity,
                        child: FilledButton.icon(
                          onPressed: _togglePreview,
                          icon: Icon(
                            _service.active
                                ? Icons.stop_rounded
                                : Icons.play_arrow_rounded,
                          ),
                          label: Text(
                            _service.active
                                ? 'Stop sensor preview'
                                : 'Start sensor preview',
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 14),
                GlassCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'Available hardware',
                        style: TextStyle(
                          fontWeight: FontWeight.w800,
                          fontSize: 17,
                        ),
                      ),
                      const SizedBox(height: 12),
                      _CapabilityRow(
                        name: 'Accelerometer',
                        value: caps['accelerometer'],
                      ),
                      _CapabilityRow(
                        name: 'Gyroscope',
                        value: caps['gyroscope'],
                      ),
                      _CapabilityRow(
                        name: 'Gravity compensated',
                        value: caps['linearAcceleration'],
                      ),
                      _CapabilityRow(
                        name: 'Device orientation',
                        value: caps['orientation'],
                      ),
                      const SizedBox(height: 8),
                      Text(
                        'Timestamps: ${caps['monotonicClock'] ?? 'unavailable'}',
                        style: const TextStyle(
                          color: Palette.muted,
                          fontSize: 12,
                        ),
                      ),
                      Text(
                        'Requested rates are best effort. This panel measures intervals from native sensor timestamps.',
                        style: const TextStyle(
                          color: Palette.muted,
                          fontSize: 12,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 14),
                GlassCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'Accelerometer trace · m/s²',
                        style: TextStyle(
                          fontWeight: FontWeight.w800,
                          fontSize: 17,
                        ),
                      ),
                      const SizedBox(height: 12),
                      SizedBox(
                        height: 150,
                        width: double.infinity,
                        child: CustomPaint(
                          painter: _MotionTracePainter(List.of(_trace)),
                        ),
                      ),
                      const SizedBox(height: 10),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceAround,
                        children: const [
                          _Legend(color: Color(0xff3ee6b8), label: 'X'),
                          _Legend(color: Color(0xffffc857), label: 'Y'),
                          _Legend(color: Color(0xff69a8ff), label: 'Z'),
                        ],
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 14),
                GlassCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'Delivered samples',
                        style: TextStyle(
                          fontWeight: FontWeight.w800,
                          fontSize: 17,
                        ),
                      ),
                      const SizedBox(height: 10),
                      for (final sensor in const [
                        'accelerometer',
                        'gyroscope',
                        'linearAcceleration',
                        'orientation',
                      ])
                        _RateRow(
                          label: sensor,
                          count: _service.diagnostics.samplesFor(sensor),
                          hz: _service.diagnostics.measuredHz(sensor),
                          p95: _service.diagnostics.p95IntervalMs(sensor),
                        ),
                      const Divider(height: 22),
                      _MetricRow(
                        label: 'Samples dropped from bounded native queue',
                        value: '${_service.diagnostics.droppedSamples}',
                      ),
                      _MetricRow(
                        label: 'Native queue age P95',
                        value: _formatMs(_service.diagnostics.p95QueueAgeMs),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                const Text(
                  'No motion is recorded or uploaded. The graph keeps a short in-memory trace and clears when the page closes.',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: Palette.muted, fontSize: 12),
                ),
              ],
            );
          },
        ),
      ),
    ),
  );
}

class _CapabilityRow extends StatelessWidget {
  const _CapabilityRow({required this.name, required this.value});
  final String name;
  final Object? value;

  @override
  Widget build(BuildContext context) {
    final available = value is Map;
    final sensorInfo = value;
    final details = sensorInfo is Map ? sensorInfo['name'] as String? : null;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Row(
        children: [
          Icon(
            available
                ? Icons.check_circle_rounded
                : Icons.remove_circle_outline,
            size: 18,
            color: available ? Palette.accent : Palette.muted,
          ),
          const SizedBox(width: 9),
          Expanded(child: Text(name)),
          Text(
            available ? details ?? 'Available' : 'Unavailable',
            style: const TextStyle(color: Palette.muted, fontSize: 12),
          ),
        ],
      ),
    );
  }
}

class _RateRow extends StatelessWidget {
  const _RateRow({
    required this.label,
    required this.count,
    required this.hz,
    required this.p95,
  });
  final String label;
  final int count;
  final double? hz;
  final double? p95;

  @override
  Widget build(BuildContext context) => _MetricRow(
    label: '$label · $count samples',
    value:
        '${hz == null ? '—' : '${hz!.toStringAsFixed(1)} Hz'}  ·  P95 ${_formatMs(p95)}',
  );
}

class _MetricRow extends StatelessWidget {
  const _MetricRow({required this.label, required this.value});
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 5),
    child: Row(
      children: [
        Expanded(
          child: Text(
            label,
            style: const TextStyle(color: Palette.muted, fontSize: 13),
          ),
        ),
        Text(
          value,
          style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
        ),
      ],
    ),
  );
}

class _Legend extends StatelessWidget {
  const _Legend({required this.color, required this.label});
  final Color color;
  final String label;

  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      Container(width: 10, height: 3, color: color),
      const SizedBox(width: 6),
      Text(label, style: const TextStyle(color: Palette.muted, fontSize: 12)),
    ],
  );
}

String _formatMs(double? value) =>
    value == null ? '—' : '${value.toStringAsFixed(2)} ms';

class _MotionTracePainter extends CustomPainter {
  _MotionTracePainter(this.samples);
  final List<(double, double, double)> samples;

  @override
  void paint(Canvas canvas, Size size) {
    final grid = Paint()
      ..color = Colors.white12
      ..strokeWidth = 1;
    for (var line = 0; line <= 4; line++) {
      final y = size.height * line / 4;
      canvas.drawLine(Offset(0, y), Offset(size.width, y), grid);
    }
    if (samples.length < 2) return;
    final colors = [
      const Color(0xff3ee6b8),
      const Color(0xffffc857),
      const Color(0xff69a8ff),
    ];
    for (var axis = 0; axis < 3; axis++) {
      final paint = Paint()
        ..color = colors[axis]
        ..strokeWidth = 2
        ..style = PaintingStyle.stroke
        ..strokeCap = StrokeCap.round;
      final path = Path();
      for (var i = 0; i < samples.length; i++) {
        final value = switch (axis) {
          0 => samples[i].$1,
          1 => samples[i].$2,
          _ => samples[i].$3,
        };
        final x = size.width * i / (samples.length - 1);
        final y = size.height * (.5 - value.clamp(-20, 20) / 40);
        if (i == 0) {
          path.moveTo(x, y);
        } else {
          path.lineTo(x, y);
        }
      }
      canvas.drawPath(path, paint);
    }
  }

  @override
  bool shouldRepaint(covariant _MotionTracePainter oldDelegate) =>
      !identical(oldDelegate.samples, samples);
}
