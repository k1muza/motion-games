import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../desktop_controller.dart';
import 'desktop_theme.dart';
import 'game_view_slot.dart';

/// Developer diagnostics (Settings › Developer tools): live preview, recognizer decisions, landmark
/// confidence, gesture events and pipeline performance. Kept out of the normal player interface.
class DiagnosticsPage extends StatefulWidget {
  final DesktopController c;
  const DiagnosticsPage({super.key, required this.c});
  @override
  State<DiagnosticsPage> createState() => _DiagnosticsPageState();
}

class _DiagnosticsPageState extends State<DiagnosticsPage> {
  @override
  void initState() {
    super.initState();
    scheduleMicrotask(widget.c.enterCameraView);
  }

  @override
  void dispose() {
    // Deferred: the controller notifies listeners, which is not allowed while the tree is finalising.
    final c = widget.c;
    scheduleMicrotask(c.leaveCameraView);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.c;
    return LayoutBuilder(builder: (context, box) {
      final pad = (box.maxWidth * .025).clamp(16.0, 36.0);
      return Padding(
        padding: EdgeInsets.all(pad),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            const Text('Diagnostics', style: TextStyle(fontSize: 30, fontWeight: FontWeight.w900)),
            const SizedBox(width: 16),
            Flexible(child: TagChip('${c.selected.title} profile', icon: Icons.tune_rounded)),
            const Spacer(),
            TextButton.icon(onPressed: () => _copyReport(context), icon: const Icon(Icons.copy_rounded, size: 18), label: const Text('Copy report')),
            const SizedBox(width: 8),
            TextButton.icon(onPressed: () => c.calibrate(delayMs: 1500), icon: const Icon(Icons.my_location_rounded, size: 18), label: const Text('Recalibrate')),
          ]),
          SizedBox(height: pad * .6),
          Expanded(
            child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Expanded(
                flex: 5,
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Expanded(
                    flex: 3,
                    child: Center(
                      child: AspectRatio(
                        aspectRatio: c.cameraWidth > 0 ? c.cameraWidth / math.max(1, c.cameraHeight) : 4 / 3,
                        child: GameViewSlot(c: c, placeholder: const Center(child: Text('Starting camera…', style: TextStyle(color: Ui.soft)))),
                      ),
                    ),
                  ),
                  SizedBox(height: pad * .5),
                  Expanded(flex: 2, child: _Performance(c: c)),
                ]),
              ),
              SizedBox(width: pad * .7),
              Expanded(
                flex: 4,
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Expanded(flex: 3, child: SingleChildScrollView(child: _Recognizer(c: c))),
                  SizedBox(height: pad * .5),
                  Expanded(flex: 2, child: _EventLog(c: c)),
                ]),
              ),
            ]),
          ),
        ]),
      );
    });
  }

  void _copyReport(BuildContext context) {
    final c = widget.c;
    final p = c.perf;
    Map<String, Object?> window(Iterable<PerfSample> s) {
      final l = s.toList();
      double avg(double Function(PerfSample) f) => l.isEmpty ? 0 : l.map(f).reduce((a, b) => a + b) / l.length;
      return {
        'seconds': l.length,
        'poseFps': avg((e) => e.poseFps),
        'inferMs': avg((e) => e.inferMs),
        'inferP95Ms': avg((e) => e.inferP95),
        'renderFps': avg((e) => e.renderFps),
        'longFramesPerSec': avg((e) => e.longFrames.toDouble()),
      };
    }

    final report = {
      'generated': DateTime.now().toIso8601String(),
      'camera': {'label': c.cameraLabel, 'width': c.cameraWidth, 'height': c.cameraHeight},
      'delegate': c.delegate,
      'pipeline': c.settings.pipeline,
      'graphics': c.settings.graphics.name,
      'first10s': window(p.take(10)),
      'last10s': window(p.skip(math.max(0, p.length - 10))),
      'gestures': {'attacks': c.counts.attacks, 'blocked': c.counts.blocked, 'shields': c.counts.shields, 'advances': c.counts.advances, 'retreats': c.counts.retreats},
      'events': [for (final e in c.log.skip(math.max(0, c.log.length - 60))) '${e.at.toIso8601String()} ${e.text}'],
    };
    Clipboard.setData(ClipboardData(text: const JsonEncoder.withIndent('  ').convert(report)));
    ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Diagnostics report copied')));
  }
}

class _Performance extends StatelessWidget {
  final DesktopController c;
  const _Performance({required this.c});
  @override
  Widget build(BuildContext context) {
    final p = c.latestPerf;
    String f(double? v, [int digits = 1]) => v == null || v == 0 ? '—' : v.toStringAsFixed(digits);
    final history = c.perf.skip(math.max(0, c.perf.length - 120)).toList();
    return Panel(
      padding: const EdgeInsets.all(16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          const SectionLabel('Performance'),
          const Spacer(),
          Text(p == null ? '' : '${p.delegate} · ${p.pipeline} · ${p.width}×${p.height}', style: const TextStyle(color: Ui.muted, fontWeight: FontWeight.w700, fontSize: 12)),
        ]),
        Flexible(
          flex: 3,
          child: SingleChildScrollView(
            child: Wrap(spacing: 18, runSpacing: 8, children: [
          _Metric('Pose results', '${f(p?.poseFps)} /s'),
          _Metric('Inference', '${f(p?.inferMs)} ms', 'p95 ${f(p?.inferP95)}'),
          _Metric('Recognition', '${f(p?.recognitionMs, 2)} ms'),
          _Metric('Longest gap', '${f(p?.maxGapMs, 0)} ms'),
          _Metric('Render', '${f(p?.renderFps)} fps', '${p?.longFrames ?? 0} long'),
          _Metric('Frame → game', '${f(p?.deliverMs)} ms'),
          _Metric('Attack → animation', '${f(p?.attackMs)} ms', 'in game'),
          _Metric('JS heap', '${f(p?.heapMb, 0)} MB'),
            ]),
          ),
        ),
        const SizedBox(height: 10),
        Expanded(
          flex: 2,
          child: CustomPaint(
            painter: _Chart([
              (history.map((e) => e.poseFps).toList(), Ui.gold, 'pose /s'),
              (history.map((e) => e.renderFps).toList(), Ui.cyan, 'render fps'),
            ], max: 75),
            child: const SizedBox.expand(),
          ),
        ),
      ]),
    );
  }
}

class _Metric extends StatelessWidget {
  final String label, value;
  final String? detail;
  const _Metric(this.label, this.value, [this.detail]);
  @override
  Widget build(BuildContext context) => SizedBox(
        width: 128,
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label, style: const TextStyle(color: Ui.muted, fontWeight: FontWeight.w800, fontSize: 12)),
          Text(value, style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 19)),
          if (detail != null) Text(detail!, style: const TextStyle(color: Ui.muted, fontSize: 11.5, fontWeight: FontWeight.w700)),
        ]),
      );
}

class _Chart extends CustomPainter {
  final List<(List<double>, Color, String)> series;
  final double max;
  _Chart(this.series, {required this.max});
  @override
  void paint(Canvas canvas, Size size) {
    final grid = Paint()..color = Colors.white10;
    for (final v in [15.0, 30.0, 60.0]) {
      final y = size.height * (1 - v / max);
      canvas.drawLine(Offset(0, y), Offset(size.width, y), grid);
      final tp = TextPainter(text: TextSpan(text: '${v.round()}', style: const TextStyle(color: Ui.muted, fontSize: 10)), textDirection: TextDirection.ltr)..layout();
      tp.paint(canvas, Offset(2, y - 12));
    }
    var legendX = size.width - 4;
    for (final (values, color, label) in series.reversed) {
      final tp = TextPainter(text: TextSpan(text: label, style: TextStyle(color: color, fontSize: 11, fontWeight: FontWeight.w800)), textDirection: TextDirection.ltr)..layout();
      legendX -= tp.width + 12;
      tp.paint(canvas, Offset(legendX, 0));
      if (values.length < 2) continue;
      final path = Path();
      for (var i = 0; i < values.length; i++) {
        final x = size.width * i / (values.length - 1), y = size.height * (1 - (values[i] / max).clamp(0, 1));
        i == 0 ? path.moveTo(x, y) : path.lineTo(x, y);
      }
      canvas.drawPath(path, Paint()
        ..color = color
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2);
    }
  }

  @override
  bool shouldRepaint(_Chart old) => true;
}

class _Recognizer extends StatelessWidget {
  final DesktopController c;
  const _Recognizer({required this.c});
  @override
  Widget build(BuildContext context) {
    final s = c.status;
    const joints = [(0, 'Nose'), (11, 'L sh'), (12, 'R sh'), (13, 'L el'), (14, 'R el'), (15, 'L wr'), (16, 'R wr'), (23, 'L hip'), (24, 'R hip')];
    return Panel(
      padding: const EdgeInsets.all(16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        const SectionLabel('Recognizer'),
        _Row('Tracking', s.tracked ? (s.calibrated ? 'Tracked · calibrated' : 'Tracked · calibrating ${(s.progress * 100).round()}%') : (s.stalled ? 'No camera frames' : 'Not tracked')),
        _Row('Attack decision', s.decision.isEmpty ? '—' : s.decision),
        _Bar('Wrist speed', s.wristSpeed, s.threshold * 2, mark: s.threshold, text: '${s.wristSpeed.toStringAsFixed(2)} / ${s.threshold.toStringAsFixed(2)}'),
        _Row('Shield', s.guard ? 'RAISED' : s.guardPending ? 'Holding…' : s.guardDecision),
        _Row('Movement', '${s.move.toUpperCase()} · ${s.moveReason}'),
        if (s.moveSignal != null && s.moveEntry != null)
          _Bar('Movement signal', s.moveSignal! + s.moveEntry! * 2, s.moveEntry! * 4,
              mark: s.moveEntry! * 3, mark2: s.moveEntry!, text: '${s.moveSignal!.toStringAsFixed(3)} (±${s.moveEntry!.toStringAsFixed(3)})'),
        const SizedBox(height: 8),
        const SectionLabel('Landmark confidence'),
        Wrap(spacing: 6, runSpacing: 6, children: [
          for (final (j, name) in joints)
            Container(
              width: 62,
              padding: const EdgeInsets.symmetric(vertical: 4),
              decoration: BoxDecoration(
                color: ((s.visibility[j] ?? 0) >= .55 ? Ui.good : Ui.bad).withValues(alpha: .15),
                borderRadius: BorderRadius.circular(8),
              ),
              child: Column(children: [
                Text(name, style: const TextStyle(fontSize: 11, color: Ui.muted, fontWeight: FontWeight.w800)),
                Text('${((s.visibility[j] ?? 0) * 100).round()}%', style: const TextStyle(fontWeight: FontWeight.w900)),
              ]),
            ),
        ]),
        const SizedBox(height: 10),
        Text('Attacks ${c.counts.attacks} · held back by shield ${c.counts.blocked} · shields ${c.counts.shields} · advances ${c.counts.advances} · retreats ${c.counts.retreats}',
            style: const TextStyle(color: Ui.soft, fontWeight: FontWeight.w800, fontSize: 13)),
      ]),
    );
  }
}

class _Row extends StatelessWidget {
  final String label, value;
  const _Row(this.label, this.value);
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 3),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          SizedBox(width: 130, child: Text(label, style: const TextStyle(color: Ui.muted, fontWeight: FontWeight.w800, fontSize: 13))),
          Expanded(child: Text(value, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5))),
        ]),
      );
}

class _Bar extends StatelessWidget {
  final String label, value;
  final double v, max, mark;
  final double? mark2;
  const _Bar(this.label, this.v, this.max, {required this.mark, this.mark2, required String text}) : value = text;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 3),
        child: Row(children: [
          SizedBox(width: 130, child: Text(label, style: const TextStyle(color: Ui.muted, fontWeight: FontWeight.w800, fontSize: 13))),
          Expanded(
            child: LayoutBuilder(builder: (context, box) {
              double x(double t) => box.maxWidth * (t / (max <= 0 ? 1 : max)).clamp(0, 1);
              return SizedBox(
                height: 14,
                child: Stack(children: [
                  Container(decoration: BoxDecoration(color: Colors.white10, borderRadius: BorderRadius.circular(7))),
                  Container(width: x(v), decoration: BoxDecoration(color: v >= mark ? Ui.gold : Ui.cyan, borderRadius: BorderRadius.circular(7))),
                  Positioned(left: x(mark) - 1, top: 0, bottom: 0, child: Container(width: 2, color: Colors.white)),
                  if (mark2 != null) Positioned(left: x(mark2!) - 1, top: 0, bottom: 0, child: Container(width: 2, color: Colors.white)),
                ]),
              );
            }),
          ),
          const SizedBox(width: 10),
          SizedBox(width: 120, child: Text(value, textAlign: TextAlign.right, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 12.5))),
        ]),
      );
}

class _EventLog extends StatelessWidget {
  final DesktopController c;
  const _EventLog({required this.c});
  @override
  Widget build(BuildContext context) {
    final entries = c.log.reversed.take(120).toList();
    return Panel(
      padding: const EdgeInsets.all(16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        const SectionLabel('Events'),
        Expanded(
          child: ListView.builder(
            itemCount: entries.length,
            itemBuilder: (context, i) {
              final e = entries[i];
              final t = '${e.at.hour.toString().padLeft(2, '0')}:${e.at.minute.toString().padLeft(2, '0')}:${e.at.second.toString().padLeft(2, '0')}';
              return Padding(
                padding: const EdgeInsets.symmetric(vertical: 2),
                child: Text.rich(TextSpan(children: [
                  TextSpan(text: '$t  ', style: const TextStyle(color: Ui.muted, fontFeatures: [FontFeature.tabularFigures()])),
                  TextSpan(text: e.text),
                ]), style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
              );
            },
          ),
        ),
      ]),
    );
  }
}
