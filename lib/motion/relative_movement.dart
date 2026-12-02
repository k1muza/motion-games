import 'dart:math' as math;

/// How [RelativeMovement] turns the body into an advance / retreat signal.
enum RelativeMovementMode {
  /// Lean or step toward the camera to advance, away to retreat. Needs only both shoulders.
  shoulders,

  /// As [shoulders], but measures shoulder-to-hip distance. Needs visible hips.
  torso,

  /// Shift the shoulders right (in the mirrored preview) to advance, left to retreat.
  side,
}

enum MovementState { neutral, advance, retreat }

class RelativeMovementResult {
  final MovementState state;
  final double signal, entry, exit;
  final String reason;
  final bool valid, calibrated;
  const RelativeMovementResult(
      {required this.state,
      required this.signal,
      required this.entry,
      required this.exit,
      required this.reason,
      required this.valid,
      required this.calibrated});
}

/// Opponent-relative movement: a three-state (advance / neutral / retreat) classifier that
/// compares the body against a calibrated neutral position. Ported from the webcam playground
/// (UI v7) so desktop and phone share one implementation.
///
/// A movement must leave a neutral zone and stay there before it is confirmed; returning to
/// the calibrated position stops it. Directions never reverse directly; they pass through
/// neutral first. Fast sword motion can suppress movement so a slash does not read as a lean.
class RelativeMovement {
  RelativeMovementMode mode = RelativeMovementMode.shoulders;
  double sensitivity = 1;
  bool suppressDuringSwing = true;

  /// Landmark confidence required for the shoulders (and hips in torso mode).
  static const minVisibility = .65;

  _Seed? _seed;
  _Seed? _base;
  int? _last;
  double _filtered = 0;
  final _history = <double>[];
  MovementState state = MovementState.neutral;
  MovementState? _pending;
  int _since = 0, _pendingCount = 0, _suppressUntil = 0;
  RelativeMovementMode? _mode;

  bool get calibrated => _base != null;

  /// 0–1 progress through the neutral-position hold that calibrates movement.
  double get calibrationProgress {
    if (_base != null) return 1;
    final seed = _seed, last = _last;
    if (seed == null || last == null) return 0;
    return ((last - seed.t) / 900).clamp(0, .99).toDouble();
  }

  void reset() {
    _base = null;
    _seed = null;
    _last = null;
    _suppressUntil = 0;
    _mode = null;
    stopMotion();
  }

  void stopMotion() {
    state = MovementState.neutral;
    _pending = null;
    _pendingCount = 0;
    _filtered = 0;
    _history.clear();
  }

  /// [points] are normalized pose landmarks `[x, y, z, visibility]`. [aspect] is frame width / height.
  /// [swing], [wristSpeed] and [threshold] come from the swing recognizer and drive suppression.
  RelativeMovementResult update(List<List<double>> points, double aspect, int t,
      {bool swing = false, double wristSpeed = 0, double threshold = 2.4}) {
    if (_mode != mode) {
      reset();
      _mode = mode;
    }
    final s = sensitivity.clamp(.5, 1.5).toDouble();
    final entry = (mode == RelativeMovementMode.side ? .42 : .16) / s, exit = entry * .60;
    RelativeMovementResult result(String reason, [bool valid = true]) => RelativeMovementResult(
        state: state, signal: _filtered, entry: entry, exit: exit, reason: reason, valid: valid, calibrated: _base != null);
    bool visible(int i) =>
        points.length > i && points[i].length >= 4 && points[i][3] >= minVisibility && points[i][0].isFinite && points[i][1].isFinite;
    if (suppressDuringSwing && (swing || wristSpeed >= threshold * .75)) _suppressUntil = t + 250;
    final blocked = suppressDuringSwing && t < _suppressUntil;
    final torso = mode == RelativeMovementMode.torso;
    if (!visible(11) || !visible(12) || (torso && (!visible(23) || !visible(24)))) {
      stopMotion();
      _seed = null;
      _last = null;
      return result(torso ? 'Show shoulders and hips' : 'Show both shoulders', false);
    }
    final a = points[11], b = points[12];
    final cx = (a[0] + b[0]) * aspect / 2, cy = (a[1] + b[1]) / 2;
    final width = _hypot((a[0] - b[0]) * aspect, a[1] - b[1]);
    var scale = width;
    if (torso) {
      final h1 = points[23], h2 = points[24];
      scale = _hypot((h1[0] + h2[0]) * aspect / 2 - cx, (h1[1] + h2[1]) / 2 - cy);
    }
    if (scale < .055 || width < .055) {
      stopMotion();
      _seed = null;
      _last = null;
      return result('Body scale too small', false);
    }
    if (_last == null || t - _last! > 350) {
      stopMotion();
      _seed = null;
    }
    final dt = _last == null ? 33 : (t - _last!).clamp(1, 350);
    _last = t;
    if (_base == null) {
      if (blocked) {
        _seed = null;
        return result('Hold still to calibrate');
      }
      final q = _seed;
      if (q == null || (scale / q.anchorScale - 1).abs() > .045 || (cx - q.anchorX).abs() / width > .10) {
        _seed = _Seed(scale, cx, width, t);
      } else {
        q.n++;
        q.scale += (scale - q.scale) / q.n;
        q.cx += (cx - q.cx) / q.n;
        q.width += (width - q.width) / q.n;
      }
      if (t - _seed!.t >= 900 && _seed!.n >= 5) {
        _base = _seed;
        _seed = null;
        return result('Movement calibrated — ready');
      }
      return result('Calibrating movement — hold neutral');
    }
    if (blocked) {
      stopMotion();
      return result('Movement paused during sword motion');
    }
    final base = _base!;
    final raw = mode == RelativeMovementMode.side ? (base.cx - cx) / base.width : scale / base.scale - 1;
    // A three-sample median rejects isolated landmark spikes before smoothing.
    _history.add(raw);
    if (_history.length > 3) _history.removeAt(0);
    final sorted = [..._history]..sort();
    final sample = sorted.length == 3 ? sorted[1] : sorted.reduce((x, y) => x + y) / sorted.length;
    _filtered += (sample - _filtered) * (1 - math.exp(-dt / 80));
    final v = _filtered;
    final target = state == MovementState.advance && v > exit
        ? MovementState.advance
        : state == MovementState.retreat && v < -exit
            ? MovementState.retreat
            : v >= entry
                ? MovementState.advance
                : v <= -entry
                    ? MovementState.retreat
                    : MovementState.neutral;
    if (target == state) {
      _pending = null;
      _pendingCount = 0;
    } else {
      // Do not reverse directly: stop first, then confirm the opposite direction.
      final next = state == MovementState.neutral ? target : MovementState.neutral;
      if (_pending != next) {
        _pending = next;
        _since = t;
        _pendingCount = 1;
      } else {
        _pendingCount++;
        // A deliberate step or lean far past the threshold confirms quickly; marginal signals keep
        // the longer hold that prevents flicker. Calibrated on webcam recordings at 15 FPS, where the
        // fixed 220 ms / 3-sample hold added about 400 ms before the character moved.
        final strong = next != MovementState.neutral && v.abs() >= entry * 1.8;
        final hold = next == MovementState.neutral ? 100 : strong ? 90 : 220;
        if (t - _since >= hold && _pendingCount >= (strong || next == MovementState.neutral ? 2 : 3)) {
          state = next;
          _pending = null;
          _pendingCount = 0;
        }
      }
    }
    final p = _pending;
    return result(p != null
        ? (p == MovementState.neutral ? 'Confirming stop' : 'Confirming ${p.name}')
        : switch (state) {
            MovementState.neutral => 'Neutral — return here to stop',
            MovementState.advance => 'Advancing — return to neutral to stop',
            MovementState.retreat => 'Retreating — return to neutral to stop',
          });
  }

  static double _hypot(double x, double y) => math.sqrt(x * x + y * y);
}

class _Seed {
  double scale, cx, width;
  final double anchorScale, anchorX;
  final int t;
  int n = 1;
  _Seed(this.scale, this.cx, this.width, this.t)
      : anchorScale = scale,
        anchorX = cx;
}
