import 'pose_engine.dart';

/// Splits a two-person camera frame into one frame per player for same-camera duels.
///
/// Player 1 (left knight on the TV) is whoever stands on the players' left as they face the
/// camera, player 2 on their right. The camera faces the players, so with the usual mirrored
/// mapping player 1 appears on the right of the raw image. Two people are always assigned by
/// side, which matches "stand on your knight's side" and cannot swap while both are visible.
/// When only one person is visible they keep the slot whose last position is nearest.
class DuelTracker {
  bool mirror = true;
  final List<double?> _last = [null, null];

  /// Two detections closer than this (shoulder centre, image width units) are treated as one person.
  static const duplicate = .06;

  void reset() => _last[0] = _last[1] = null;

  static bool _visible(List<List<double>> p, int i) => p.length > i && p[i].length >= 4 && p[i][3] >= .55;
  static double? _center(List<List<double>> p) =>
      _visible(p, 11) && _visible(p, 12) ? (p[11][0] + p[12][0]) / 2 : null;

  /// Room-left first: smaller key = player 1's side.
  double _key(double x) => mirror ? -x : x;

  /// One frame per player, each holding only that player's landmarks (empty when absent).
  List<PoseFrame> split(PoseFrame f) {
    final people = <(List<List<double>>, double)>[];
    for (final p in [f.points, ...f.others]) {
      final c = _center(p);
      if (c != null && people.every((q) => (q.$2 - c).abs() >= duplicate)) people.add((p, c));
    }
    final slots = <List<List<double>>>[const [], const []];
    if (people.length >= 2) {
      people.sort((a, b) => _key(a.$2).compareTo(_key(b.$2)));
      for (var i = 0; i < 2; i++) {
        slots[i] = people[i].$1;
        _last[i] = people[i].$2;
      }
    } else if (people.length == 1) {
      final (p, c) = people.single;
      final int slot;
      if (_last[0] != null && _last[1] != null) {
        slot = (c - _last[0]!).abs() <= (c - _last[1]!).abs() ? 0 : 1;
      } else if (_last[0] != null || _last[1] != null) {
        // Only one side seen so far: same person unless clearly over on the other half.
        final known = _last[0] != null ? 0 : 1;
        final otherSide = _key(c) < _key(.5) ? 0 : 1;
        slot = (c - _last[known]!).abs() < .2 ? known : otherSide;
      } else {
        slot = _key(c) < _key(.5) ? 0 : 1;
      }
      slots[slot] = p;
      _last[slot] = c;
    }
    return [PoseFrame.person(f, slots[0]), PoseFrame.person(f, slots[1])];
  }
}
