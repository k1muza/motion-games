// Replays recorded pose landmarks through the shared recognizers (lib/motion) and prints every
// recognised event. Landmark files come from a webcam recording processed with the same MediaPipe
// model as the app (see docs/WINDOWS-DESKTOP.md, "Calibrating with recordings").
//
//   dart run tools/motion_replay.dart clip.json [--game=fight] [--left] [--from=ms] [--to=ms]
//       [--swing=1.0] [--movement=1.0] [--mode=shoulders|torso|side] [--position] [--json] [--trace]
import 'dart:convert';
import 'dart:io';

import 'package:motion_games/motion/motion_interpreter.dart';
import 'package:motion_games/motion/motion_profile.dart';
import 'package:motion_games/motion/relative_movement.dart';
import 'package:motion_games/pose_engine.dart';

void main(List<String> args) {
  String? opt(String k) {
    for (final a in args) {
      if (a.startsWith('--$k=')) return a.substring(k.length + 3);
    }
    return null;
  }

  final files = args.where((a) => !a.startsWith('--')).toList();
  final asJson = args.contains('--json');
  final results = <Map<String, Object?>>[];
  for (final path in files) {
    final clip = jsonDecode(File(path).readAsStringSync()) as Map<String, dynamic>;
    final from = int.tryParse(opt('from') ?? '') ?? 0, to = int.tryParse(opt('to') ?? '') ?? 1 << 30;
    final m = MotionInterpreter()
      ..setProfile(MotionProfile.forGame(opt('game') ?? 'fight',
          source: PoseSource.webcam, movement: args.contains('--position') ? MovementControl.position : MovementControl.relative));
    final trace = args.contains('--trace');
    m.engine
      ..debugEnabled = trace
      ..rightHand = !args.contains('--left')
      ..swingSensitivity = double.tryParse(opt('swing') ?? '') ?? 1
      ..movementSensitivity = double.tryParse(opt('movement') ?? '') ?? 1;
    m.movement
      ..sensitivity = double.tryParse(opt('movement') ?? '') ?? 1
      ..mode = RelativeMovementMode.values.firstWhere((v) => v.name == opt('mode'), orElse: () => RelativeMovementMode.shoulders);
    final events = <Map<String, Object?>>[];
    var tracked = false, calibrated = false, guard = false;
    var move = MovementState.neutral;
    final w = (clip['width'] as num).toInt(), h = (clip['height'] as num).toInt();
    for (final f in (clip['frames'] as List).cast<Map<String, dynamic>>()) {
      final t = (f['t'] as num).toInt();
      if (t < from || t > to) continue;
      final points = [for (final p in (f['points'] as List)) [for (final v in (p as List)) (v as num).toDouble()]];
      final out = m.update(PoseFrame.fromValues(timestamp: t, latency: 25, width: w, height: h, points: points));
      if (trace) {
        final d = m.engine.debugSnapshot;
        stdout.writeln('    ${(t / 1000).toStringAsFixed(2)} ${d['decision']} speed=${(d['speed'] as double).toStringAsFixed(1)} armed=${d['armed']} n=${d['samples']} travel=${(d['travel'] as double).toStringAsFixed(2)}${out.swing != null ? '  <== ATTACK' : ''}');
      }
      void ev(String kind, [Map<String, Object?> extra = const {}]) => events.add({'t': t, 'kind': kind, ...extra});
      if (out.tracked != tracked) ev((tracked = out.tracked) ? 'tracked' : 'lost');
      if (out.calibrated != calibrated) ev((calibrated = out.calibrated) ? 'calibrated' : 'uncalibrated');
      if (out.swing != null) ev('attack', {'power': double.parse(out.swing!.toStringAsFixed(2)), 'detectMs': out.swingDetectMs});
      if (out.blockedSwing) ev('blocked');
      if (out.guard != guard) ev((guard = out.guard) ? 'shield' : 'shieldDown');
      final mv = out.move ?? MovementState.neutral;
      if (mv != move) ev((move = mv).name);
    }
    final counts = <String, int>{};
    for (final e in events) {
      counts[e['kind'] as String] = (counts[e['kind']] ?? 0) + 1;
    }
    results.add({'clip': clip['clip'], 'counts': counts, 'events': events});
    if (!asJson) {
      stdout.writeln('== ${clip['clip']}  ${counts.entries.map((e) => '${e.key}:${e.value}').join('  ')}');
      for (final e in events) {
        stdout.writeln('  ${((e['t'] as int) / 1000).toStringAsFixed(2).padLeft(6)}s  ${e['kind']}${e.containsKey('power') ? '  power ${e['power']} confirm ${e['detectMs']} ms' : ''}');
      }
    }
  }
  if (asJson) stdout.writeln(jsonEncode(results));
}
