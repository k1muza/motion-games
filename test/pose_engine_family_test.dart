import 'dart:math' as math;
import 'package:flutter_test/flutter_test.dart';
import 'package:motion_games/pose_engine.dart';

/// Synthetic upper body (480×360, normalised coordinates). Right arm: shoulder 12, elbow 14, wrist 16;
/// left arm: 11, 13, 15. Offsets move each wrist/elbow; [shift] moves the whole body.
PoseFrame body(int t, {double rw = 0, double rwy = 0, double re = 0, double lw = 0, double le = 0, double shift = 0, bool hips = true, double noise = 0, math.Random? rnd, int age = 50}) {
  final points = List.generate(33, (_) => [.5, .5, 0.0, 0.0]);
  double n() => noise == 0 ? 0 : (rnd!.nextDouble() * 2 - 1) * noise;
  void set(int i, double x, double y, [bool visible = true]) => points[i] = [x + shift + n(), y + n(), 0, visible ? .95 : .1];
  set(11, .42, .25); set(12, .58, .25);
  set(23, .45, .51, hips); set(24, .55, .51, hips);
  set(14, .64 + re, .33); set(16, .70 + rw, .40 + rwy);
  set(13, .36 + le, .33); set(15, .30 + lw, .40);
  return PoseFrame.fromMap({'timestamp': t, 'latency': 40, 'age': age, 'sensorAge': true, 'width': 480, 'height': 360, 'points': points});
}

PoseEngine family() => PoseEngine()..requirePosition = false..anyHand = true..fastConfirm = true..rearmMs = 900;

/// Smooth horizontal swing of amplitude [amp] (normalised x) over [duration] ms starting at [start].
double swingAt(int t, int start, int duration, double amp) {
  final u = ((t - start) / duration).clamp(0.0, 1.0);
  return -amp * u * u * (3 - 2 * u);
}

/// Runs one swing sampled at [fps] with frame phase [phase] (ms). Returns (fire time, lag estimate) or null.
(int, int)? runSwing(PoseEngine e, double fps, int phase, {int duration = 300, double amp = .25, bool left = false}) {
  final frame = 1000 / fps;
  // Calibrate and settle.
  for (var t = 0.0; t < 1500; t += frame) { e.update(body(t.round())); }
  const start = 2000;
  for (var t = 1500.0 + phase; t < start + duration + 600; t += frame) {
    final ts = t.round(), dx = swingAt(ts, start, duration, amp);
    final m = e.update(body(ts, rw: left ? 0 : dx, re: left ? 0 : dx * .45, lw: left ? -dx : 0, le: left ? -dx * .45 : 0));
    if (m.swing != null) return (ts, m.swingLagMs);
  }
  return null;
}

void main() {
  for (final fps in [8.0, 10.0, 15.0, 30.0]) {
    test('family swing detected at ${fps.round()} FPS for every frame phase, with a usable lag estimate', () {
      final frame = 1000 / fps;
      final lagErrors = <double>[];
      for (var k = 0; k < 10; k++) {
        final phase = (frame * k / 10).round();
        final hit = runSwing(family(), fps, phase);
        expect(hit, isNotNull, reason: 'phase $phase');
        final (fire, lag) = hit!;
        // Confirmation within two frames of the swing's midpoint plus one frame of quantisation.
        final mid = 2000 + 150;
        expect(fire - mid, lessThanOrEqualTo(frame * 2 + 1), reason: 'phase $phase');
        // Lag estimate = time since the swing (true: fire - mid) + native age (50 ms).
        lagErrors.add(((lag - 50) - (fire - mid)).abs().toDouble());
      }
      final mean = lagErrors.reduce((a, b) => a + b) / lagErrors.length;
      expect(mean, lessThan(frame * .75), reason: 'mean lag estimate error ${mean.toStringAsFixed(1)} ms');
    });
  }

  test('slow swings (500 ms) are still detected at 10 FPS', () {
    expect(runSwing(family(), 10, 0, duration: 500), isNotNull);
    expect(runSwing(family(), 10, 50, duration: 500), isNotNull);
  });

  test('fast path confirms earlier than the two-frame path at 9 FPS (averaged over frame phases)', () {
    var fast = 0, slow = 0;
    for (var k = 0; k < 10; k++) {
      fast += runSwing(family(), 9, k * 11)!.$1;
      slow += runSwing(family()..fastConfirm = false, 9, k * 11)!.$1;
    }
    // At least half a frame (55 ms) earlier on average.
    expect((slow - fast) / 10, greaterThan(55));
  });

  test('either hand swings in family play; only the racket hand in advanced', () {
    expect(runSwing(family(), 15, 0, left: true), isNotNull);
    expect(runSwing(PoseEngine(), 15, 0, left: true), isNull);
  });

  test('family tracking needs only shoulders; advanced still needs hips', () {
    final f = family(), a = PoseEngine();
    Motion fm = const Motion(), am = const Motion();
    for (var t = 0; t < 600; t += 50) { fm = f.update(body(t, hips: false)); am = a.update(body(t, hips: false)); }
    expect(fm.tracked && fm.calibrated, true);
    expect(am.tracked, false);
    expect(runSwing(family(), 15, 0), isNotNull);
  });

  test('family calibration takes a few frames and does not require holding still', () {
    final e = family();
    var m = const Motion();
    for (var t = 0; t <= 200; t += 66) { m = e.update(body(t, shift: t / 2000)); }
    expect(m.calibrated, true);
  });

  test('no false swings from landmark jitter, slow arm movement or body sway', () {
    final rnd = math.Random(4);
    for (final fps in [9.0, 30.0]) {
      final frame = 1000 / fps;
      final e = family();
      var swings = 0;
      for (var t = 0.0; t < 12000; t += frame) {
        final ts = t.round();
        // Jitter, a slow 1.2 s reach with the racket arm, and a gentle side-to-side sway.
        // Reach out over 1.2 s, hold, then bring the arm back over 1.2 s.
        final reach = swingAt(ts, 4000, 1200, .2) - swingAt(ts, 6500, 1200, .2);
        final sway = math.sin(ts / 700) * .03;
        if (e.update(body(ts, rw: reach, re: reach * .5, shift: sway, noise: .004, rnd: rnd)).swing != null) swings++;
      }
      expect(swings, 0, reason: '${fps.round()} FPS');
    }
  });

  test('single-landmark wrist glitch does not fire the fast path', () {
    final e = family();
    for (var t = 0; t < 1500; t += 111) { e.update(body(t)); }
    expect(e.update(body(1554, rw: -.35)).swing, isNull);
    expect(e.update(body(1665)).swing, isNull);
  });

  test('a swing and its immediate follow-through return count once; a later swing counts again', () {
    final e = family();
    const frame = 66;
    for (var t = 0; t < 1500; t += frame) { e.update(body(t)); }
    var swings = 0;
    // Forehand, then the arm swings straight back without pausing, then a second real swing 1.5 s later.
    for (var t = 1500; t < 5000; t += frame) {
      double dx;
      if (t < 1950) { dx = swingAt(t, 1600, 300, .25); }
      else if (t < 3500) { dx = -.25 - swingAt(t, 1950, 350, -.25); }
      else { dx = swingAt(t, 3500, 300, .25); }
      if (e.update(body(t, rw: dx, re: dx * .45)).swing != null) swings++;
    }
    expect(swings, 2);
  });
}
