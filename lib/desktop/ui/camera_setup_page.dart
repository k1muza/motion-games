import 'dart:async';

import 'package:flutter/material.dart';

import '../desktop_controller.dart';
import 'desktop_theme.dart';
import 'game_view_slot.dart';

/// Camera and motion setup: choose a camera, check framing, calibrate, try each move and tune
/// sensitivity, with the live mirrored preview and skeleton beside the steps.
class CameraSetupPage extends StatefulWidget {
  final DesktopController c;
  final VoidCallback onDone;
  const CameraSetupPage({super.key, required this.c, required this.onDone});
  @override
  State<CameraSetupPage> createState() => _CameraSetupPageState();
}

class _CameraSetupPageState extends State<CameraSetupPage> {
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
      final w = box.maxWidth, h = box.maxHeight;
      final pad = (w * .03).clamp(20.0, 48.0);
      final panelW = (w * .34).clamp(340.0, 480.0);
      return Padding(
        padding: EdgeInsets.all(pad),
        child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              const Text('Camera & motion', style: TextStyle(fontSize: 34, fontWeight: FontWeight.w900)),
              const SizedBox(height: 4),
              Text(
                'Place the camera at chest height, facing you. Stand or sit about 1.5–2.5 m away so your head and both hands stay in view.',
                style: TextStyle(color: Ui.soft, fontWeight: FontWeight.w600, fontSize: h < 700 ? 14 : 16),
              ),
              SizedBox(height: pad * .6),
              Expanded(
                child: Center(
                  child: AspectRatio(
                    aspectRatio: c.cameraWidth > 0 && c.cameraHeight > 0 ? c.cameraWidth / c.cameraHeight : 4 / 3,
                    child: GameViewSlot(c: c, placeholder: _PreviewPlaceholder(c: c)),
                  ),
                ),
              ),
              SizedBox(height: pad * .5),
              _GestureTiles(c: c),
            ]),
          ),
          SizedBox(width: pad),
          SizedBox(width: panelW, child: _SetupSteps(c: c, onDone: widget.onDone)),
        ]),
      );
    });
  }
}

class _PreviewPlaceholder extends StatelessWidget {
  final DesktopController c;
  const _PreviewPlaceholder({required this.c});
  @override
  Widget build(BuildContext context) {
    final (icon, text) = switch (c.engine) {
      EngineState.failed => (Icons.error_outline_rounded, c.engineError),
      EngineState.starting => (Icons.hourglass_top_rounded, 'Starting motion tracking…'),
      EngineState.ready => switch (c.camera) {
          CameraState.error || CameraState.lost => (Icons.videocam_off_rounded, c.cameraError),
          _ => (Icons.videocam_rounded, 'Starting camera…'),
        },
    };
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Icon(icon, size: 42, color: Ui.muted),
          const SizedBox(height: 12),
          Text(text, textAlign: TextAlign.center, style: const TextStyle(color: Ui.soft, fontWeight: FontWeight.w700, fontSize: 16)),
        ]),
      ),
    );
  }
}

class _SetupSteps extends StatelessWidget {
  final DesktopController c;
  final VoidCallback onDone;
  const _SetupSteps({required this.c, required this.onDone});

  @override
  Widget build(BuildContext context) {
    final st = c.status;
    final running = c.cameraReady;
    final framed = running && st.tracked && st.visibleUpperBody >= 6;
    return Panel(
      border: Ui.line,
      padding: const EdgeInsets.fromLTRB(22, 22, 22, 18),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Expanded(
          child: SingleChildScrollView(
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              _Step(
                n: 1,
                title: 'Camera',
                done: running,
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  if (c.devices.isNotEmpty)
                    DropdownButtonFormField<String>(
                      initialValue: c.devices.any((d) => d.id == c.settings.cameraId) ? c.settings.cameraId : null,
                      isExpanded: true,
                      hint: const Text('Choose a camera'),
                      decoration: _fieldDecoration,
                      dropdownColor: Ui.panelSolid,
                      items: [for (final d in c.devices) DropdownMenuItem(value: d.id, child: Text(d.label, overflow: TextOverflow.ellipsis))],
                      onChanged: (id) {
                        if (id != null) c.selectCamera(id);
                      },
                    ),
                  const SizedBox(height: 8),
                  _cameraLine(),
                  if (c.camera == CameraState.error || c.camera == CameraState.lost) ...[
                    const SizedBox(height: 10),
                    Align(
                      alignment: Alignment.centerLeft,
                      child: GlowButton(label: 'Try again', icon: Icons.refresh_rounded, height: 42, onPressed: () {
                        c.refreshDevices();
                        c.startCamera();
                      }),
                    ),
                  ],
                ]),
              ),
              _Step(
                n: 2,
                title: 'Get in the picture',
                done: framed,
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Wrap(spacing: 6, runSpacing: 6, children: [
                    for (final (joint, label) in const [(0, 'Head'), (11, 'L shoulder'), (12, 'R shoulder'), (13, 'L elbow'), (14, 'R elbow'), (15, 'L hand'), (16, 'R hand')])
                      _JointChip(label: label, ok: running && st.visible(joint)),
                  ]),
                  const SizedBox(height: 8),
                  Text(
                    !running
                        ? 'Waiting for the camera.'
                        : !st.tracked
                            ? 'Step into view and face the screen.'
                            : framed
                                ? 'Great framing. Hips and legs are not needed for sword and boxing games.'
                                : 'Move back or tilt the camera until both hands are green.',
                    style: const TextStyle(color: Ui.muted, fontWeight: FontWeight.w700, fontSize: 13),
                  ),
                ]),
              ),
              _Step(
                n: 3,
                title: 'Calibrate',
                done: st.calibrated && st.moveReason.isNotEmpty && !st.moveReason.startsWith('Calibrating'),
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Text(
                    !st.tracked
                        ? 'Calibration starts when you are in view.'
                        : st.waiting > 0
                            ? 'Get ready… ${st.waiting}'
                            : !st.calibrated
                                ? 'Hold still · ${(st.progress * 100).round()}%'
                                : st.moveReason.isEmpty
                                    ? 'Calibrated.'
                                    : st.moveReason,
                    style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15),
                  ),
                  const SizedBox(height: 4),
                  const Text('Stand in your normal playing spot. That spot becomes "stop" for advancing and retreating.',
                      style: TextStyle(color: Ui.muted, fontWeight: FontWeight.w700, fontSize: 13)),
                  const SizedBox(height: 10),
                  Align(
                    alignment: Alignment.centerLeft,
                    child: GlowButton(label: 'Recalibrate', icon: Icons.my_location_rounded, height: 42, onPressed: running ? () => c.calibrate(delayMs: 1500) : null),
                  ),
                ]),
              ),
              _Step(
                n: 4,
                title: 'Sensitivity',
                done: false,
                last: true,
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  _Slider(
                    label: 'Attack',
                    value: c.settings.swingSensitivity,
                    min: .6,
                    max: 1.4,
                    low: 'Firm swings',
                    high: 'Light swings',
                    onChanged: (v) => c.update((s) => s.swingSensitivity = v),
                  ),
                  _Slider(
                    label: 'Movement',
                    value: c.settings.movementSensitivity,
                    min: .5,
                    max: 1.5,
                    low: 'Big leans',
                    high: 'Small leans',
                    onChanged: (v) => c.update((s) => s.movementSensitivity = v),
                  ),
                  const SizedBox(height: 4),
                  const SectionLabel('Movement style'),
                  DropdownButtonFormField<String>(
                    initialValue: c.settings.movementControl == 'position' ? 'position' : c.settings.relativeMode,
                    isExpanded: true,
                    decoration: _fieldDecoration,
                    dropdownColor: Ui.panelSolid,
                    items: const [
                      DropdownMenuItem(value: 'shoulders', child: Text('Lean or step toward / away')),
                      DropdownMenuItem(value: 'side', child: Text('Lean sideways (right = advance)')),
                      DropdownMenuItem(value: 'torso', child: Text('Step toward / away (hips visible)')),
                      DropdownMenuItem(value: 'position', child: Text('Classic side-step (full body)')),
                    ],
                    onChanged: (v) {
                      if (v == null) return;
                      c.update((s) {
                        if (v == 'position') {
                          s.movementControl = 'position';
                        } else {
                          s.movementControl = 'relative';
                          s.relativeMode = v;
                        }
                      });
                    },
                  ),
                ]),
              ),
            ]),
          ),
        ),
        const SizedBox(height: 12),
        GlowButton(
          label: 'Done',
          icon: Icons.check_rounded,
          primary: true,
          height: 56,
          onPressed: () {
            c.update((s) => s.setupDone = true, reconfigure: false);
            onDone();
          },
        ),
      ]),
    );
  }

  Widget _cameraLine() {
    return switch (c.camera) {
      CameraState.running => StatusLine(
          color: Ui.good, label: c.cameraLabel.isEmpty ? 'Camera on' : c.cameraLabel, detail: '${c.cameraWidth}×${c.cameraHeight} · ${c.delegate}'),
      CameraState.starting => const StatusLine(color: Ui.warn, label: 'Starting camera…'),
      CameraState.error || CameraState.lost => Text(c.cameraError, style: const TextStyle(color: Ui.bad, fontWeight: FontWeight.w700)),
      CameraState.off => StatusLine(
          color: Ui.muted,
          label: c.engine == EngineState.failed ? 'Motion tracking unavailable' : c.modelState == 'ready' ? 'Camera off' : 'Loading pose model…'),
    };
  }
}

const _fieldDecoration = InputDecoration(
  isDense: true,
  filled: true,
  fillColor: Color(0x33000000),
  contentPadding: EdgeInsets.symmetric(horizontal: 14, vertical: 12),
  border: OutlineInputBorder(borderRadius: BorderRadius.all(Radius.circular(12)), borderSide: BorderSide(color: Ui.lineSoft)),
  enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.all(Radius.circular(12)), borderSide: BorderSide(color: Ui.lineSoft)),
);

class _Step extends StatelessWidget {
  final int n;
  final String title;
  final bool done, last;
  final Widget child;
  const _Step({required this.n, required this.title, required this.done, required this.child, this.last = false});
  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(bottom: last ? 0 : 18),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        AnimatedContainer(
          duration: const Duration(milliseconds: 200),
          width: 30,
          height: 30,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: done ? Ui.good : Colors.white.withValues(alpha: .08),
            border: Border.all(color: done ? Ui.good : Ui.line, width: 1.5),
          ),
          child: done
              ? const Icon(Icons.check_rounded, size: 18, color: Ui.navy)
              : Text('$n', style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 14)),
        ),
        const SizedBox(width: 14),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Padding(
              padding: const EdgeInsets.only(top: 3, bottom: 8),
              child: Text(title, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w900)),
            ),
            child,
          ]),
        ),
      ]),
    );
  }
}

class _JointChip extends StatelessWidget {
  final String label;
  final bool ok;
  const _JointChip({required this.label, required this.ok});
  @override
  Widget build(BuildContext context) => AnimatedContainer(
        duration: const Duration(milliseconds: 180),
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
        decoration: BoxDecoration(
          color: (ok ? Ui.good : Ui.bad).withValues(alpha: .14),
          borderRadius: BorderRadius.circular(99),
          border: Border.all(color: (ok ? Ui.good : Ui.bad).withValues(alpha: .6)),
        ),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(ok ? Icons.check_rounded : Icons.close_rounded, size: 14, color: ok ? Ui.good : Ui.bad),
          const SizedBox(width: 4),
          Text(label, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 12.5)),
        ]),
      );
}

class _Slider extends StatelessWidget {
  final String label, low, high;
  final double value, min, max;
  final ValueChanged<double> onChanged;
  const _Slider({required this.label, required this.value, required this.min, required this.max, required this.low, required this.high, required this.onChanged});
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 6),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            Text(label, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
            const Spacer(),
            Text('${(value * 100).round()}%', style: const TextStyle(color: Ui.soft, fontWeight: FontWeight.w800)),
          ]),
          Slider(value: value.clamp(min, max), min: min, max: max, divisions: ((max - min) / .05).round(), label: '${(value * 100).round()}%', onChanged: onChanged),
          Row(children: [
            Flexible(child: Text(low, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Ui.muted, fontSize: 12, fontWeight: FontWeight.w700))),
            const SizedBox(width: 8),
            const Spacer(),
            Flexible(child: Text(high, textAlign: TextAlign.right, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Ui.muted, fontSize: 12, fontWeight: FontWeight.w700))),
          ]),
        ]),
      );
}

/// Live gesture tiles: each lights when its move is recognised, with a running count.
class _GestureTiles extends StatelessWidget {
  final DesktopController c;
  const _GestureTiles({required this.c});
  @override
  Widget build(BuildContext context) {
    final st = c.status, n = c.counts;
    return Row(children: [
      Expanded(child: _Tile(icon: Icons.flash_on_rounded, label: 'Attack', count: n.attacks, pulse: c.attackPulse, color: Ui.gold)),
      const SizedBox(width: 12),
      Expanded(child: _Tile(icon: Icons.shield_rounded, label: 'Shield', count: n.shields, lit: st.guard, pulse: c.shieldPulse, color: Ui.cyan)),
      const SizedBox(width: 12),
      Expanded(child: _Tile(icon: Icons.arrow_upward_rounded, label: 'Advance', count: n.advances, lit: st.move == 'advance', color: Ui.good)),
      const SizedBox(width: 12),
      Expanded(child: _Tile(icon: Icons.arrow_downward_rounded, label: 'Retreat', count: n.retreats, lit: st.move == 'retreat', color: Ui.good)),
      const SizedBox(width: 12),
      Tooltip(
        message: 'Reset counts',
        child: IconButton.filledTonal(onPressed: c.clearCounts, icon: const Icon(Icons.restart_alt_rounded)),
      ),
    ]);
  }
}

class _Tile extends StatefulWidget {
  final IconData icon;
  final String label;
  final int count, pulse;
  final bool lit;
  final Color color;
  const _Tile({required this.icon, required this.label, required this.count, required this.color, this.lit = false, this.pulse = 0});
  @override
  State<_Tile> createState() => _TileState();
}

class _TileState extends State<_Tile> {
  bool _flash = false;
  Timer? _timer;
  @override
  void didUpdateWidget(_Tile old) {
    super.didUpdateWidget(old);
    if (widget.pulse != old.pulse) {
      _timer?.cancel();
      setState(() => _flash = true);
      _timer = Timer(const Duration(milliseconds: 450), () {
        if (mounted) setState(() => _flash = false);
      });
    }
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final on = widget.lit || _flash;
    return AnimatedContainer(
      duration: const Duration(milliseconds: 120),
      height: 74,
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      decoration: BoxDecoration(
        color: on ? widget.color.withValues(alpha: .25) : Ui.panel,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: on ? widget.color : Ui.lineSoft, width: on ? 2 : 1.5),
        boxShadow: on ? [BoxShadow(color: widget.color.withValues(alpha: .45), blurRadius: 18)] : null,
      ),
      child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
        FittedBox(
          fit: BoxFit.scaleDown,
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            Icon(widget.icon, color: on ? widget.color : Ui.soft, size: 24),
            const SizedBox(width: 8),
            Text('${widget.count}', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 24, height: 1.1, color: on ? Colors.white : Ui.soft)),
          ]),
        ),
        Text(widget.label, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5)),
      ]),
    );
  }
}
