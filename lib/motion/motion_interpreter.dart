import '../guard_engine.dart';
import '../pose_engine.dart';
import 'motion_profile.dart';
import 'relative_movement.dart';

/// Everything one pose frame means for gameplay.
class MotionOutput {
  final bool tracked, calibrated;
  final double progress, x, z;

  /// Opponent-relative movement, or null when the profile uses absolute [x] positioning.
  final MovementState? move;
  final double? swing;
  final int swingLagMs, swingDetectMs;
  final bool guard;

  /// A swing was recognised but dropped because the shield was raised.
  final bool blockedSwing;
  final RelativeMovementResult? movement;

  const MotionOutput({
    this.tracked = false,
    this.calibrated = false,
    this.progress = 0,
    this.x = 0,
    this.z = 0,
    this.move,
    this.swing,
    this.swingLagMs = 0,
    this.swingDetectMs = 0,
    this.guard = false,
    this.blockedSwing = false,
    this.movement,
  });

  bool get live => tracked && calibrated;
}

/// Combines the swing/position engine, guard engine and relative movement recognizer under one
/// [MotionProfile]. Pure Dart: shared by the phone app and compiled to JavaScript for the desktop
/// pose worker, so both platforms run identical recognition code.
class MotionInterpreter {
  final engine = PoseEngine();
  final guardEngine = GuardEngine();
  final movement = RelativeMovement();
  MotionProfile _profile = const MotionProfile();

  MotionProfile get profile => _profile;

  /// Applies [profile]. Returns true when the change invalidated calibration.
  bool setProfile(MotionProfile profile) {
    if (profile == _profile) return false;
    final recalibrate = profile.needsRecalibration(_profile);
    _profile = profile;
    profile.applyTo(engine, guardEngine);
    movement
      ..baselineAdaptMs = profile.stepAdaptMs
      ..holdDuringSwing = profile.holdMovementDuringSwing;
    if (recalibrate) reset();
    return recalibrate;
  }

  /// Play starts once the body is found. Relative movement calibrates its neutral position in the
  /// background (it needs a short still moment) and reports neutral until then, so a restless player
  /// is never locked out of attacking and guarding.
  bool get calibrated => engine.calibrated;

  void reset() {
    engine.reset();
    guardEngine.reset();
    movement.reset();
  }

  /// Tracking lost (no frames, or the camera stopped): stop all motion but keep calibration so
  /// play resumes immediately when the player returns.
  void lost() {
    engine.lost();
    guardEngine.reset();
    movement.stopMotion();
  }

  MotionOutput update(PoseFrame f, {bool allowCalibration = true}) {
    final m = engine.update(f, allowCalibration: allowCalibration);
    final relative = _profile.movement == MovementControl.relative;
    RelativeMovementResult? r;
    if (relative) {
      if (m.tracked && engine.calibrated && (allowCalibration || movement.calibrated)) {
        r = movement.update(f.points, f.width / (f.height == 0 ? 1 : f.height), f.timestamp,
            swing: m.swing != null, wristSpeed: engine.wristSpeed, threshold: engine.swingThreshold);
      } else {
        movement.stopMotion();
      }
    }
    final calibrated = m.calibrated;
    final guard = _profile.guard &&
        guardEngine.update(f, rightHand: engine.rightHand, tracked: m.tracked && m.calibrated);
    var swing = m.swing;
    var blocked = false;
    if (swing != null && guard && _profile.shieldBlocksAttacks) {
      swing = null;
      blocked = true;
    }
    final progress = m.calibrated ? 1.0 : m.progress;
    return MotionOutput(
      tracked: m.tracked,
      calibrated: calibrated,
      progress: progress,
      x: m.x,
      z: m.z,
      move: relative ? (movement.calibrated ? movement.state : MovementState.neutral) : null,
      swing: swing,
      swingLagMs: m.swingLagMs,
      swingDetectMs: m.swingDetectMs,
      guard: guard,
      blockedSwing: blocked,
      movement: r,
    );
  }
}
