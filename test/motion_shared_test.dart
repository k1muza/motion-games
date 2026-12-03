import 'package:flutter_test/flutter_test.dart';
import 'package:motion_games/motion/motion_interpreter.dart';
import 'package:motion_games/motion/motion_profile.dart';
import 'package:motion_games/motion/relative_movement.dart';
import 'package:motion_games/pose_engine.dart';

/// Upper-body pose: shoulders at [cx] ± [half] (normalized), wrists hanging, hips out of frame.
List<List<double>> body({double cx = .5, double half = .08, double swordX = .62, double swordY = .55, bool guard = false}) {
  final p = List.generate(33, (_) => [.5, .5, 0.0, 0.0]);
  void set(int i, double x, double y) => p[i] = [x, y, 0, .95];
  set(0, cx, .18);
  set(11, cx + half, .3);
  set(12, cx - half, .3);
  set(13, cx + half + .02, .45);
  set(15, guard ? cx + .02 : cx + half + .03, guard ? .34 : .58);
  set(14, cx - half - .02, .45);
  set(16, swordX, swordY);
  return p;
}

PoseFrame frame(int t, List<List<double>> points) =>
    PoseFrame.fromValues(timestamp: t, latency: 20, width: 640, height: 480, points: points);

void main() {
  group('MotionProfile', () {
    test('phone profiles reproduce the original AppController configuration', () {
      for (final (id, assisted) in [('tennis', true), ('tennis', false), ('fight', false), ('bowling', false)]) {
        final e = PoseEngine();
        MotionProfile.forGame(id, assisted: assisted).applyTo(e);
        final combat = id != 'tennis';
        expect(e.requirePosition, !assisted, reason: id);
        expect(e.anyHand, assisted, reason: id);
        expect(e.fastConfirm, assisted || combat, reason: id);
        expect(e.anyDirection, combat, reason: id);
        expect(e.rearmMs, assisted ? 900 : combat ? 600 : null, reason: id);
        expect(e.requireSwingRecovery, false, reason: id);
      }
    });

    test('webcam combat profile adopts the playground recommendations', () {
      final p = MotionProfile.forGame('fight', source: PoseSource.webcam);
      expect(p.requirePosition, false);
      expect(p.swingRecovery && p.adaptiveRecovery, true);
      expect(p.upperBodyGuard && p.shieldBlocksAttacks, true);
      expect(p.movement, MovementControl.relative);
      expect(MotionProfile.forGame('fight', source: PoseSource.webcam, movement: MovementControl.position).movement,
          MovementControl.position);
      // Tennis keeps its validated configuration on a webcam.
      expect(MotionProfile.forGame('tennis', assisted: true, source: PoseSource.webcam),
          MotionProfile.forGame('tennis', assisted: true));
    });
  });

  group('RelativeMovement', () {
    RelativeMovementResult run(RelativeMovement m, int from, int to, List<List<double>> pose) {
      late RelativeMovementResult r;
      for (var t = from; t <= to; t += 33) {
        r = m.update(pose, 640 / 480, t);
      }
      return r;
    }

    test('calibrates on a still neutral pose, then advances and stops', () {
      final m = RelativeMovement();
      expect(run(m, 0, 600, body()).calibrated, false);
      expect(run(m, 633, 1200, body()).calibrated, true);
      // Leaning toward the camera makes the shoulders ~25% wider.
      expect(run(m, 1233, 2000, body(half: .10)).state, MovementState.advance);
      expect(run(m, 2033, 2800, body()).state, MovementState.neutral);
      expect(run(m, 2833, 3600, body(half: .065)).state, MovementState.retreat);
    });

    test('small sway inside the neutral zone never moves', () {
      final m = RelativeMovement();
      run(m, 0, 1200, body());
      for (var i = 0; i < 60; i++) {
        final r = m.update(body(half: i.isEven ? .085 : .076), 640 / 480, 1233 + i * 33);
        expect(r.state, MovementState.neutral);
      }
    });

    test('an isolated landmark spike is rejected by the median filter', () {
      final m = RelativeMovement();
      run(m, 0, 1200, body());
      var t = 1233;
      for (var i = 0; i < 20; i++, t += 33) {
        expect(m.update(i == 10 ? body(half: .14) : body(), 640 / 480, t).state, MovementState.neutral);
      }
    });

    test('fast sword motion suppresses movement', () {
      final m = RelativeMovement();
      run(m, 0, 1200, body());
      late RelativeMovementResult r;
      for (var t = 1233; t < 2000; t += 33) {
        r = m.update(body(half: .10), 640 / 480, t, wristSpeed: 3, threshold: 2.4);
      }
      expect(r.state, MovementState.neutral);
      expect(r.reason, contains('paused'));
    });

    test('losing the shoulders stops movement but keeps calibration', () {
      final m = RelativeMovement();
      run(m, 0, 1200, body());
      run(m, 1233, 2000, body(half: .10));
      expect(m.state, MovementState.advance);
      final hidden = body()..[11] = [.5, .3, 0, .1];
      final r = m.update(hidden, 640 / 480, 2033);
      expect(r.state, MovementState.neutral);
      expect(r.valid, false);
      expect(m.calibrated, true);
    });
  });

  group('MotionInterpreter', () {
    MotionInterpreter webcamFight() =>
        MotionInterpreter()..setProfile(MotionProfile.forGame('fight', source: PoseSource.webcam));

    test('goes live without hips; movement calibrates in the background', () {
      final m = webcamFight();
      late MotionOutput out;
      for (var t = 0; t <= 200; t += 33) {
        out = m.update(frame(t, body()));
      }
      expect(out.live, true);
      expect(out.move, MovementState.neutral);
      expect(m.movement.calibrated, false);
      for (var t = 233; t <= 1400; t += 33) {
        out = m.update(frame(t, body()));
      }
      expect(m.movement.calibrated, true);
    });

    test('a swing made while the shield is raised is blocked, not sent', () {
      final m = webcamFight();
      var t = 0;
      for (; t <= 1400; t += 33) {
        m.update(frame(t, body(guard: true)));
      }
      var swings = 0, blocked = 0;
      // Fast horizontal slash of the sword wrist with a coherent elbow.
      for (var i = 0; i < 8; i++, t += 33) {
        final p = body(guard: true, swordX: .62 - i * .06);
        p[14] = [.40 - i * .03, .45, 0, .95];
        final out = m.update(frame(t, p));
        if (out.swing != null) swings++;
        if (out.blockedSwing) blocked++;
        expect(out.guard, true);
      }
      expect(swings, 0);
      expect(blocked, 1);
    });

    test('the same slash without the shield is an attack', () {
      final m = webcamFight();
      var t = 0;
      for (; t <= 1400; t += 33) {
        m.update(frame(t, body()));
      }
      var swings = 0;
      for (var i = 0; i < 8; i++, t += 33) {
        final p = body(swordX: .62 - i * .06);
        p[14] = [.40 - i * .03, .45, 0, .95];
        if (m.update(frame(t, p)).swing != null) swings++;
      }
      expect(swings, 1);
    });

    test('changing movement control recalibrates; sensitivity does not', () {
      final m = webcamFight();
      for (var t = 0; t <= 1400; t += 33) {
        m.update(frame(t, body()));
      }
      expect(m.calibrated, true);
      expect(m.setProfile(MotionProfile.forGame('fight', source: PoseSource.webcam)), false);
      expect(m.setProfile(MotionProfile.forGame('fight', source: PoseSource.webcam, movement: MovementControl.position)), true);
      expect(m.calibrated, false);
    });
  });
}
