import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../app_controller.dart';
import '../pose_engine.dart';
import 'restart_button.dart';
import 'theme.dart';

/// Pose performance lab is a developer tool: shown in debug builds, or in
/// release/profile builds compiled with `--dart-define=POSE_LAB=true`.
const showPoseLab = kDebugMode || bool.fromEnvironment('POSE_LAB');

/// Camera-based play screen with all gesture settings.
class MotionPage extends StatelessWidget {
  final AppController c;
  const MotionPage({super.key, required this.c});

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: c,
      builder: (context, _) {
        final game = c.game;
        return Scaffold(
          backgroundColor: Colors.transparent,
          body: AppBackground(
            glow: game.colors.first,
            child: SafeArea(
              child: ListView(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
                children: [
                  PageHeader(
                    title: 'Motion control',
                    subtitle: game.title,
                    trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                      StatusPill(
                        label: c.server.connected ? 'TV on' : 'No TV',
                        color: c.server.connected ? Palette.accent : Palette.warm,
                        icon: c.server.connected ? Icons.tv_rounded : Icons.tv_off_rounded,
                      ),
                      const SizedBox(width: 8),
                      RestartButton(c: c),
                    ]),
                  ),
                  const SizedBox(height: 16),
                  _CameraPanel(c: c),
                  const SizedBox(height: 12),
                  GlassCard(
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                    child: Row(children: [
                      Icon(game.icon, color: game.colors.first),
                      const SizedBox(width: 12),
                      Expanded(child: Text(c.motionHint, style: const TextStyle(fontSize: 13.5))),
                    ]),
                  ),
                  const SizedBox(height: 12),
                  Row(children: [
                    _Metric(label: 'Pose FPS', value: c.fps.toStringAsFixed(1), good: c.fps >= 18, warn: c.fps < 12 && c.running),
                    _Metric(label: 'Inference', value: '${c.latency.round()} ms', good: c.latency > 0 && c.latency < 35, warn: c.latency > 60),
                    _Metric(
                      label: 'TV delay',
                      value: c.server.displayRtt == null ? '—' : '${c.server.displayRtt} ms',
                      good: (c.server.displayRtt ?? 999) < 40,
                      warn: (c.server.displayRtt ?? 0) > 100,
                    ),
                    _Metric(label: game.hasGuard ? 'Attacks' : 'Swings', value: '${c.swings}'),
                  ]),
                  if (game.hasPlayStyles && c.swings > 0) ...[
                    const SizedBox(height: 8),
                    _SwingCheck(c: c),
                  ],
                  const SizedBox(height: 12),
                  Row(children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: c.running ? c.calibrate : null,
                        icon: const Icon(Icons.center_focus_strong_rounded),
                        label: const Text('Recalibrate'),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: c.starting ? null : (c.running ? c.stopCamera : c.startCamera),
                        icon: Icon(c.running ? Icons.videocam_off_rounded : Icons.videocam_rounded),
                        label: Text(c.running ? 'Stop camera' : 'Start camera'),
                      ),
                    ),
                  ]),
                  const SizedBox(height: 24),
                  if (showPoseLab) ...[
                    const SectionLabel('Pose performance lab'),
                    _PerformanceLab(c: c),
                    const SizedBox(height: 24),
                  ],
                  const SectionLabel('Gesture settings'),
                  _Settings(c: c),
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}

class _CameraPanel extends StatelessWidget {
  final AppController c;
  const _CameraPanel({required this.c});

  @override
  Widget build(BuildContext context) {
    final left = c.running ? c.calibrationSecondsLeft : 0;
    final calibrating = c.running && left == 0 && c.motion.tracked && !c.motion.calibrated;
    final statusColor = c.live ? Palette.accent : (c.running ? Palette.warm : Palette.muted);
    return ClipRRect(
      borderRadius: BorderRadius.circular(24),
      child: AspectRatio(
        aspectRatio: 3 / 4,
        child: Stack(fit: StackFit.expand, children: [
          const ColoredBox(color: Color(0xff0a2530)),
          AndroidView(viewType: 'smash/preview', onPlatformViewCreated: (_) => c.previewCreated()),
          if (c.running && !c.cameraPreview)
            const ColoredBox(color: Color(0xff0a2530), child: Center(child: Text('Preview off · pose tracking active'))),
          if (c.running && c.frame != null) IgnorePointer(child: CustomPaint(painter: SkeletonPainter(c.frame!, c.front))),
          if (!c.running)
            ColoredBox(
              color: const Color(0xee0a2530),
              child: Center(
                child: Column(mainAxisSize: MainAxisSize.min, children: [
                  Icon(c.starting ? Icons.hourglass_top_rounded : Icons.videocam_outlined, size: 56, color: Palette.muted),
                  const SizedBox(height: 12),
                  Text(c.starting ? 'Starting camera…' : 'Camera is off', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                  if (c.error.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(24, 8, 24, 0),
                      child: Text(c.error, textAlign: TextAlign.center, style: const TextStyle(color: Palette.danger, fontSize: 12.5)),
                    ),
                  if (!c.starting) ...[
                    const SizedBox(height: 16),
                    FilledButton.icon(onPressed: c.startCamera, icon: const Icon(Icons.videocam_rounded), label: const Text('Start camera')),
                  ],
                ]),
              ),
            ),
          if (left > 0)
            Center(
              child: Container(
                width: 120,
                height: 120,
                decoration: BoxDecoration(color: Colors.black.withValues(alpha: .45), shape: BoxShape.circle, border: Border.all(color: Palette.warm, width: 3)),
                child: Center(child: Text('$left', style: const TextStyle(fontSize: 56, fontWeight: FontWeight.w800, color: Palette.warm))),
              ),
            ),
          if (c.running)
            Positioned(
              top: 12,
              left: 12,
              right: 12,
              child: Align(
                alignment: Alignment.topLeft,
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  decoration: BoxDecoration(color: Colors.black.withValues(alpha: .55), borderRadius: BorderRadius.circular(99)),
                  child: Row(mainAxisSize: MainAxisSize.min, children: [
                    Container(width: 9, height: 9, decoration: BoxDecoration(color: statusColor, shape: BoxShape.circle)),
                    const SizedBox(width: 8),
                    Flexible(child: Text(c.motionStatus, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13))),
                  ]),
                ),
              ),
            ),
          if (calibrating)
            Positioned(
              left: 0,
              right: 0,
              bottom: 0,
              child: LinearProgressIndicator(value: c.motion.progress, minHeight: 5, color: Palette.warm, backgroundColor: Colors.black26),
            ),
        ]),
      ),
    );
  }
}

class _Metric extends StatelessWidget {
  final String label, value;
  final bool good, warn;
  const _Metric({required this.label, required this.value, this.good = false, this.warn = false});

  @override
  Widget build(BuildContext context) {
    final color = warn ? Palette.warm : (good ? Palette.accent : Palette.text);
    return Expanded(
      child: Container(
        margin: const EdgeInsets.symmetric(horizontal: 3),
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 12),
        decoration: BoxDecoration(color: Palette.card, borderRadius: BorderRadius.circular(16), border: Border.all(color: Palette.cardBorder)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11, color: Palette.muted)),
          const SizedBox(height: 4),
          FittedBox(fit: BoxFit.scaleDown, child: Text(value, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: color))),
        ]),
      ),
    );
  }
}

class _PerformanceLab extends StatelessWidget {
  final AppController c;
  const _PerformanceLab({required this.c});
  @override
  Widget build(BuildContext context) {
    final p = c.perf;
    String n(String key) => (p[key] as num?)?.toStringAsFixed(1) ?? '—';
    return GlassCard(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text('Using ${c.delegate} · ${c.videoMode ? 'VIDEO' : 'LIVE_STREAM'}',
          style: const TextStyle(fontWeight: FontWeight.w700)),
      const SizedBox(height: 8),
      Text(p.isEmpty ? 'Wait for a five-second measurement window.' :
          'Analyzer: ${n('cameraFps')} FPS · submitted: ${n('submittedFps')} FPS\n'
          'Native results: ${n('nativePoseFps')} FPS · with landmarks: ${n('validPoseFps')} FPS\n'
          'Camera frame: ${p['width']} × ${p['height']}\n'
          'MediaPipe input: ${p['inputWidth']} × ${p['inputHeight']}\n'
          'Preparation: ${n('prepMs')} ms · inference mean: ${n('inferenceMs')} ms · p95: ${n('p95Ms')} ms\n'
          'Sensor → analyzer: ${n('sensorMs')} ms (-1 = clock unusable) · capture → result: ${n('ageMs')} ms\n'
          'Busy drops: ${p['busyDrops']} · errors: ${p['errors']}'),
      const Divider(height: 24),
      _Row(icon: Icons.memory_rounded, title: 'GPU delegate',
          child: Switch(value: c.gpu, onChanged: c.starting ? null : c.setGpu)),
      _Row(icon: Icons.aspect_ratio, title: 'Analysis size cap',
          subtitle: 'Requested camera size; longest model input edge capped.',
          child: DropdownButton<int>(value: c.cameraWidth,
              items: [320, 480, 640].map((w) => DropdownMenuItem(value: w, child: Text('$w×${w * 3 ~/ 4}'))).toList(),
              onChanged: c.starting ? null : (v) { if (v != null) c.setCameraWidth(v); })),
      _Row(icon: Icons.videocam_outlined, title: 'Bind live preview',
          subtitle: 'Off removes the camera preview stream; landmarks remain visible.',
          child: Switch(value: c.cameraPreview, onChanged: c.starting ? null : c.setCameraPreview)),
      _Row(icon: Icons.speed, title: 'Synchronous VIDEO mode',
          subtitle: 'Compare CameraX-only scheduling against LIVE_STREAM.',
          child: Switch(value: c.videoMode, onChanged: c.starting ? null : c.setVideoMode)),
      _Row(icon: Icons.timer_outlined, title: 'Request fixed 30 FPS',
          child: Switch(value: c.fixedFps, onChanged: c.starting ? null : c.setFixedFps)),
      const SizedBox(height: 8),
      const Text('Changing a setting restarts tracking and calibration. Compare one variable at a time.',
          style: TextStyle(fontSize: 12, color: Palette.muted)),
      TextButton.icon(onPressed: p.isEmpty ? null : () async {
        await Clipboard.setData(ClipboardData(text: c.perfSummary));
        if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Performance sample copied')));
      }, icon: const Icon(Icons.copy), label: const Text('Copy benchmark sample')),
    ]));
  }
}

class _Settings extends StatelessWidget {
  final AppController c;
  const _Settings({required this.c});

  @override
  Widget build(BuildContext context) {
    final e = c.engine;
    final manual = !c.assisted;
    return GlassCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        if (c.game.hasPlayStyles) ...[
          _Row(
            icon: Icons.family_restroom_rounded,
            title: 'Play style',
            subtitle: c.assisted ? 'Player runs to the ball · just swing' : 'Move and time shots yourself',
            child: SegmentedButton<String>(
              showSelectedIcon: false,
              segments: const [ButtonSegment(value: 'family', label: Text('Family')), ButtonSegment(value: 'advanced', label: Text('Advanced'))],
              selected: {c.tennisStyle},
              onSelectionChanged: (v) => c.setTennisStyle(v.first),
            ),
          ),
          const Divider(height: 28, color: Palette.cardBorder),
          _Row(
            icon: Icons.speed_rounded,
            title: 'CPU level',
            child: SegmentedButton<String>(
              showSelectedIcon: false,
              segments: const [ButtonSegment(value: 'easy', label: Text('Easy')), ButtonSegment(value: 'normal', label: Text('Normal')), ButtonSegment(value: 'hard', label: Text('Hard'))],
              selected: {c.tennisLevel},
              onSelectionChanged: (v) => c.setTennisLevel(v.first),
            ),
          ),
          const Divider(height: 28, color: Palette.cardBorder),
        ],
        if (c.supportsDuel) ...[
          _Row(
            icon: Icons.people_alt_rounded,
            title: 'Two players',
            subtitle: c.duel ? 'Both in front of this camera · the left person is player 1' : 'Play the CPU, or add a friend on this camera',
            child: Switch(value: c.duel, onChanged: c.starting ? null : (v) => c.setDuel(v)),
          ),
          const Divider(height: 28, color: Palette.cardBorder),
        ],
        if (manual) ...[
        _Row(
          icon: Icons.back_hand_rounded,
          title: c.game.hasGuard ? 'Sword hand' : 'Racket hand',
          child: SegmentedButton<bool>(
            showSelectedIcon: false,
            segments: const [ButtonSegment(value: false, label: Text('Left')), ButtonSegment(value: true, label: Text('Right'))],
            selected: {e.rightHand},
            onSelectionChanged: (v) => c.setRightHand(v.first),
          ),
        ),
        const Divider(height: 28, color: Palette.cardBorder),
        ],
        _Row(
          icon: Icons.cameraswitch_rounded,
          title: 'Camera',
          child: SegmentedButton<bool>(
            showSelectedIcon: false,
            segments: const [ButtonSegment(value: true, label: Text('Front')), ButtonSegment(value: false, label: Text('Rear'))],
            selected: {c.front},
            onSelectionChanged: c.starting ? null : (v) => c.setFront(v.first),
          ),
        ),
        if (c.game.hasDepth && manual) ...[
          const Divider(height: 28, color: Palette.cardBorder),
          _Row(
            icon: Icons.swap_vert_rounded,
            title: 'Forward / back movement',
            subtitle: 'Step toward the camera to approach the net',
            child: Switch(value: e.depth, onChanged: c.setDepth),
          ),
        ],
        const Divider(height: 28, color: Palette.cardBorder),
        _Row(
          icon: Icons.memory_rounded,
          title: 'GPU acceleration',
          subtitle: 'Using ${c.delegate}',
          child: Switch(value: c.gpu, onChanged: c.starting ? null : c.setGpu),
        ),
        const Divider(height: 28, color: Palette.cardBorder),
        if (manual) ...[
          _SliderRow(
            icon: Icons.swap_horiz_rounded,
            title: 'Movement sensitivity',
            value: e.movementSensitivity,
            min: .5,
            max: 1.5,
            onChanged: c.setMovementSensitivity,
          ),
          const SizedBox(height: 8),
        ],
        _SliderRow(
          icon: Icons.bolt_rounded,
          title: 'Swing sensitivity',
          value: e.swingSensitivity,
          min: .6,
          max: 1.4,
          onChanged: c.setSwingSensitivity,
        ),
      ]),
    );
  }
}

/// Last swing as seen by the phone and judged by the TV, for physical play-testing.
class _SwingCheck extends StatelessWidget {
  final AppController c;
  const _SwingCheck({required this.c});
  @override
  Widget build(BuildContext context) {
    final t = c.server.telemetry;
    final verdict = t == null ? null : (t['verdict'] as String?)?.toUpperCase();
    final offset = (t?['offset'] as num?)?.round();
    final timing = offset == null ? '' : offset < 0 ? ' · ${-offset} ms early' : ' · $offset ms late';
    return GlassCard(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Text(
        'Last swing: detected in ${c.lastSwingDetect} ms (avg ${c.swingDetectAvg.round()}) · pipeline ${c.lastSwingLag} ms'
        '${verdict == null ? '' : '\nTV: $verdict$timing · network ${t!['net'] ?? '—'} ms'}',
        style: const TextStyle(fontSize: 12.5, color: Palette.muted),
      ),
    );
  }
}

class _Row extends StatelessWidget {
  final IconData icon;
  final String title;
  final String? subtitle;
  final Widget child;
  const _Row({required this.icon, required this.title, required this.child, this.subtitle});

  @override
  Widget build(BuildContext context) {
    return Row(children: [
      Icon(icon, color: Palette.muted, size: 22),
      const SizedBox(width: 12),
      Expanded(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(title, style: const TextStyle(fontWeight: FontWeight.w700)),
          if (subtitle != null) Text(subtitle!, style: const TextStyle(color: Palette.muted, fontSize: 12)),
        ]),
      ),
      child,
    ]);
  }
}

class _SliderRow extends StatelessWidget {
  final IconData icon;
  final String title;
  final double value, min, max;
  final ValueChanged<double> onChanged;
  const _SliderRow({required this.icon, required this.title, required this.value, required this.min, required this.max, required this.onChanged});

  @override
  Widget build(BuildContext context) {
    return Column(children: [
      Row(children: [
        Icon(icon, color: Palette.muted, size: 22),
        const SizedBox(width: 12),
        Expanded(child: Text(title, style: const TextStyle(fontWeight: FontWeight.w700))),
        Text('${(value * 100).round()}%', style: const TextStyle(color: Palette.accent, fontWeight: FontWeight.w800)),
      ]),
      Slider(min: min, max: max, value: value, onChanged: onChanged),
    ]);
  }
}

class SkeletonPainter extends CustomPainter {
  final PoseFrame frame;
  final bool mirror;
  SkeletonPainter(this.frame, this.mirror);

  @override
  void paint(Canvas canvas, Size size) {
    final aspect = frame.width / frame.height,
        w = size.width / size.height > aspect ? size.height * aspect : size.width,
        h = w / aspect;
    final ox = (size.width - w) / 2, oy = (size.height - h) / 2;
    final dot = Paint()..color = Palette.warm;
    // In a two-player duel the second person is drawn in the warm colour.
    for (final (n, p) in [frame.points, ...frame.others].indexed) {
      if (p.length < 33) continue;
      Offset pt(int i) => Offset(ox + (mirror ? 1 - p[i][0] : p[i][0]) * w, oy + p[i][1] * h);
      final line = Paint()
        ..color = n == 0 ? Palette.accent : Palette.warm
        ..strokeWidth = 4
        ..strokeCap = StrokeCap.round;
      for (final e in [(11, 12), (11, 13), (13, 15), (12, 14), (14, 16), (11, 23), (12, 24), (23, 24), (23, 25), (25, 27), (24, 26), (26, 28)]) {
        if (p[e.$1][3] > .45 && p[e.$2][3] > .45) canvas.drawLine(pt(e.$1), pt(e.$2), line);
      }
      for (final i in [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) {
        if (p[i][3] > .45) canvas.drawCircle(pt(i), 4.5, dot);
      }
    }
  }

  @override
  bool shouldRepaint(covariant SkeletonPainter oldDelegate) => true;
}
