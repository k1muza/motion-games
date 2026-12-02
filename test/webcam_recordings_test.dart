// Regression tests against real webcam recordings (landmarks only, see test/fixtures/webcam/).
// Ground truth was established frame by frame from the source videos; each expectation lists what
// the player actually did. The webcam profile must count every chop exactly once (the wind-up is
// not an attack), block attacks made while shielding, and ignore hands resting below the frame.
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:motion_games/motion/motion_interpreter.dart';
import 'package:motion_games/motion/motion_profile.dart';
import 'package:motion_games/motion/relative_movement.dart';
import 'package:motion_games/pose_engine.dart';

class Replay {
  final attacks = <int>[], blocked = <int>[], shields = <int>[], moves = <(int, MovementState)>[];
}

Replay replay(String clip) {
  final j = jsonDecode(File('test/fixtures/webcam/$clip.json').readAsStringSync()) as Map<String, dynamic>;
  final joints = (j['joints'] as List).cast<int>();
  final m = MotionInterpreter()..setProfile(MotionProfile.forGame('fight', source: PoseSource.webcam));
  final r = Replay();
  var guard = false;
  var move = MovementState.neutral;
  for (final f in (j['frames'] as List).cast<Map<String, dynamic>>()) {
    final points = List.generate(33, (_) => [0.5, 0.5, 0.0, 0.0]);
    final values = f['j'] as List;
    for (var k = 0; k < joints.length; k++) {
      points[joints[k]] = [for (final v in values[k] as List) (v as num).toDouble()];
    }
    final t = (f['t'] as num).toInt();
    final out = m.update(PoseFrame.fromValues(
        timestamp: t, latency: 25, width: (j['width'] as num).toInt(), height: (j['height'] as num).toInt(), points: points));
    if (out.swing != null) r.attacks.add(t);
    if (out.blockedSwing) r.blocked.add(t);
    if (out.guard && !guard) r.shields.add(t);
    guard = out.guard;
    final mv = out.move ?? MovementState.neutral;
    if (mv != move) r.moves.add((t, move = mv));
  }
  return r;
}

/// Every expected time has exactly one detection within [tolerance] ms, and there are no others.
void expectEvents(List<int> actual, List<int> expected, {int tolerance = 450, String what = 'events'}) {
  final unmatched = [...actual];
  for (final e in expected) {
    final i = unmatched.indexWhere((a) => (a - e).abs() <= tolerance);
    expect(i, isNot(-1), reason: 'missed $what at ${e / 1000}s (detected: ${actual.map((a) => a / 1000)})');
    unmatched.removeAt(i);
  }
  expect(unmatched, isEmpty, reason: 'unexpected $what at ${unmatched.map((a) => a / 1000)}s');
}

void main() {
  final available = File('test/fixtures/webcam/attacks.json').existsSync();

  group('webcam recordings', skip: available ? false : 'webcam fixtures not present', () {
    test('standing chops: one attack per chop, wind-ups ignored, natural combos kept', () {
      final r = replay('attacks');
      // Fifteen overhead or diagonal chops: separate ones first, then quicker ones.
      expectEvents(r.attacks, [2300, 3700, 5100, 6400, 7800, 9700, 11200, 12400, 13700, 15100, 16600, 17400, 18100, 18900, 19600],
          what: 'attack');
      expect(r.shields, isEmpty);
    });

    test('shield raised five times, no attacks', () {
      final r = replay('shield_up');
      expectEvents(r.shields, [2700, 5100, 6900, 8600, 10200], what: 'shield');
      expect(r.attacks, isEmpty);
      expect(r.moves, isEmpty);
    });

    test('step control: each step forward advances, each step back retreats', () {
      final r = replay('advance_retreat');
      // Twice: step toward the camera (~2.5 s, ~6.3 s), hold, step back to the start (~4.2 s, ~8.0 s).
      const a = MovementState.advance, n = MovementState.neutral, b = MovementState.retreat;
      expect(r.moves.map((m) => m.$2).toList(), [a, n, b, n, a, n, b]);
      expectEvents([for (final m in r.moves.where((m) => m.$2 != n)) m.$1], [2900, 4700, 6800, 8400],
          tolerance: 500, what: 'step');
      expect(r.attacks, isEmpty);
    });

    test('mixed: attacks, shields, an attack while shielding is blocked', () {
      final r = replay('mixed');
      expectEvents(r.attacks, [6000, 8700, 11400, 13900, 23200, 25400], what: 'attack');
      expectEvents(r.blocked, [21300], what: 'blocked attack');
      expectEvents(r.shields, [6700, 9300, 12200, 14600, 24000], what: 'shield');
      expect(r.moves.where((m) => m.$2 == MovementState.advance), isNotEmpty);
      expect(r.moves.where((m) => m.$2 == MovementState.retreat), isEmpty);
    });

    test('seated: chops counted, hands resting below the frame never attack', () {
      final r = replay('seated_mixed');
      expectEvents(r.attacks, [2300, 3600, 4800, 7300, 8100, 8500, 9600, 15700], what: 'attack');
      expectEvents(r.shields, [5800, 10300], what: 'shield');
      // Leaning toward the laptop (12.1–12.8 s) is an advance, not an attack.
      expect(r.moves.first.$2, MovementState.advance);
      expect(r.moves.first.$1, inInclusiveRange(12000, 12900));
    });
  });
}
