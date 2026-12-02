import 'package:flutter_test/flutter_test.dart';
import 'package:motion_games/duel_tracker.dart';
import 'package:motion_games/pose_engine.dart';

/// A standing person whose shoulders are centred at raw image x [cx].
List<List<double>> person(double cx) {
  final p = List.generate(33, (_) => [.5, .5, 0.0, 0.0]);
  for (final a in [(11, -.06, .25), (12, .06, .25), (23, -.04, .51), (24, .04, .51)]) {
    p[a.$1] = [cx + a.$2, a.$3, 0, .95];
  }
  return p;
}

PoseFrame frame(List<List<List<double>>> people, [int t = 0]) => PoseFrame.fromMap({
      'timestamp': t, 'latency': 20, 'width': 480, 'height': 360,
      'points': people.isEmpty ? <List<double>>[] : people.first,
      'others': people.skip(1).toList(),
    });

double? center(PoseFrame f) => f.points.isEmpty ? null : (f.points[11][0] + f.points[12][0]) / 2;

void main() {
  test('extra people are parsed and absent by default', () {
    expect(frame([person(.3), person(.7)]).others, hasLength(1));
    expect(PoseFrame.fromMap({'timestamp': 0, 'latency': 0, 'width': 4, 'height': 3, 'points': []}).others, isEmpty);
  });

  test('players are assigned by side whatever order MediaPipe reports them in', () {
    final t = DuelTracker();
    // Mirrored: the players' left (player 1) is the right of the raw image.
    for (final order in [[.25, .75], [.75, .25]]) {
      final s = t.split(frame([person(order[0]), person(order[1])]));
      expect(center(s[0]), closeTo(.75, 1e-9));
      expect(center(s[1]), closeTo(.25, 1e-9));
    }
    final plain = DuelTracker()..mirror = false;
    expect(center(plain.split(frame([person(.75), person(.25)]))[0]), closeTo(.25, 1e-9));
  });

  test('one person keeps their slot when the other leaves the frame', () {
    final t = DuelTracker();
    t.split(frame([person(.3), person(.7)]));
    // Player 2 (raw .3) remains, drifting toward the middle; player 1 is out of frame.
    final s = t.split(frame([person(.45)]));
    expect(s[0].points, isEmpty);
    expect(center(s[1]), closeTo(.45, 1e-9));
  });

  test('a lone first sighting goes by side of the frame', () {
    expect(DuelTracker().split(frame([person(.8)]))[0].points, isNotEmpty);
    expect(DuelTracker().split(frame([person(.2)]))[1].points, isNotEmpty);
  });

  test('duplicate detections of one person count once', () {
    final s = DuelTracker().split(frame([person(.70), person(.72)]));
    expect([s[0].points.isNotEmpty, s[1].points.isNotEmpty].where((v) => v), hasLength(1));
  });

  test('each player engine calibrates and moves from its own person', () {
    final t = DuelTracker(), a = PoseEngine(), b = PoseEngine();
    late Motion ma, mb;
    for (var ms = 0; ms <= 1000; ms += 50) {
      final s = t.split(frame([person(.3), person(.7)], ms));
      ma = a.update(s[0]);
      mb = b.update(s[1]);
    }
    expect(ma.calibrated && mb.calibrated, true);
    // Player 2 steps to their right (raw image left); player 1 stands still.
    for (var ms = 1050; ms <= 1400; ms += 50) {
      final s = t.split(frame([person(.7), person(.18)], ms));
      ma = a.update(s[0]);
      mb = b.update(s[1]);
    }
    expect(ma.x, closeTo(0, .001));
    expect(mb.x, greaterThan(.3));
  });

  test('a brief tracking drop-out holds the player position; a long one loses it', () {
    final t = DuelTracker(), e = PoseEngine()..holdMs = 450;
    var ms = 0;
    late Motion m;
    void step(List<double> people, {int frames = 1}) {
      for (var i = 0; i < frames; i++, ms += 50) {
        m = e.update(t.split(frame([for (final c in people) person(c)], ms))[1]);
      }
    }
    step([.3, .7], frames: 21);
    expect(m.calibrated, true);
    // Player 2 steps toward player 1 (raw image right, toward the middle).
    step([.42, .7], frames: 8);
    final x = m.x;
    expect(x, lessThan(-.3));
    // Two-person tracking misses player 2 for a few frames: position and tracking are kept.
    step([.7], frames: 4);
    expect(m.tracked && m.calibrated, true);
    expect(e.holding, true);
    expect(m.x, x);
    step([.42, .7]);
    expect(e.holding, false);
    expect(m.x, closeTo(x, .05));
    // Gone for longer than the hold: the player is lost as before.
    step([.7], frames: 12);
    expect(m.tracked, false);
    expect(e.holding, false);
  });

  test('without a hold a missing frame loses the player at once', () {
    final e = PoseEngine();
    for (var ms = 0; ms <= 1000; ms += 50) {
      e.update(frame([person(.5)], ms));
    }
    expect(e.update(frame([], 1050)).tracked, false);
  });
}
