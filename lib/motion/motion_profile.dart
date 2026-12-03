import '../guard_engine.dart';
import '../pose_engine.dart';

/// Where pose frames come from. Recognizer tuning depends on the frame rate and framing
/// typical of each source, not on the operating system as such.
enum PoseSource {
  /// Phone on a stand facing the player, roughly 9–15 pose results per second (CameraX/MediaPipe).
  phone,

  /// Computer webcam, roughly 25–36 pose results per second; the player often stands or sits closer,
  /// so hips are frequently out of frame.
  webcam,
}

/// How body movement steers the player character.
enum MovementControl {
  /// Absolute position: side-step left/right relative to the calibrated spot (original phone control).
  position,

  /// Opponent-relative: lean/step toward the camera to advance, away to retreat (webcam playground v7).
  relative,
}

/// Recognizer configuration for one game. Each game declares what it needs (full body or upper body,
/// any-direction slashes, guard, recovery behaviour) instead of sharing one global gesture setup.
class MotionProfile {
  final bool requirePosition, anyHand, fastConfirm, anyDirection;
  final int? rearmMs;

  /// See [PoseEngine.windUpUpward].
  final double? windUpUpward;

  /// See [PoseEngine.restartOnReversal] and [PoseEngine.confirmOnDeceleration].
  final bool restartOnReversal, confirmOnDeceleration, wristInFrameOnly;

  /// See [PoseEngine.strictSlashes].
  final bool strictSlashes;

  /// Require an observed recovery between attacks (no timeout re-arm), optionally with adaptive
  /// renewed-acceleration re-arming. Validated in the webcam playground at ~30 FPS.
  final bool swingRecovery, adaptiveRecovery;
  final bool guard, upperBodyGuard;

  /// A swing confirmed while the shield is raised is dropped instead of attacking.
  final bool shieldBlocksAttacks;
  final MovementControl movement;

  /// See [RelativeMovement.baselineAdaptMs] (step control) and [RelativeMovement.holdDuringSwing].
  final int? stepAdaptMs;
  final bool holdMovementDuringSwing;

  const MotionProfile({
    this.requirePosition = true,
    this.anyHand = false,
    this.fastConfirm = false,
    this.anyDirection = false,
    this.rearmMs,
    this.windUpUpward,
    this.restartOnReversal = false,
    this.confirmOnDeceleration = false,
    this.wristInFrameOnly = false,
    this.strictSlashes = true,
    this.swingRecovery = false,
    this.adaptiveRecovery = false,
    this.guard = false,
    this.upperBodyGuard = false,
    this.shieldBlocksAttacks = false,
    this.movement = MovementControl.position,
    this.stepAdaptMs,
    this.holdMovementDuringSwing = false,
  });

  /// [assisted] selects Family tennis (automatic positioning). [movement] overrides the default
  /// movement control for combat games on a webcam.
  factory MotionProfile.forGame(String gameId,
      {bool assisted = false, PoseSource source = PoseSource.phone, MovementControl? movement}) {
    final combat = gameId == 'fight';
    // Bowling confirms a gentle swing in any direction, like combat, but has no guard.
    final bowling = gameId == 'bowling';
    if (source == PoseSource.webcam && combat) {
      return MotionProfile(
        requirePosition: false,
        fastConfirm: true,
        anyDirection: true,
        rearmMs: 600,
        windUpUpward: .35,
        restartOnReversal: true,
        confirmOnDeceleration: true,
        wristInFrameOnly: true,
        strictSlashes: false,
        swingRecovery: true,
        adaptiveRecovery: true,
        guard: true,
        upperBodyGuard: true,
        shieldBlocksAttacks: true,
        movement: movement ?? MovementControl.relative,
        stepAdaptMs: 1500,
        holdMovementDuringSwing: true,
      );
    }
    // Phone tuning (and tennis on any source) — identical to the original AppController setup.
    return MotionProfile(
      requirePosition: !assisted,
      anyHand: assisted,
      fastConfirm: assisted || combat || bowling,
      anyDirection: combat || bowling,
      rearmMs: assisted ? 900 : combat || bowling ? 600 : null,
      guard: combat,
    );
  }

  void applyTo(PoseEngine engine, [GuardEngine? guardEngine]) {
    engine
      ..requirePosition = requirePosition
      ..anyHand = anyHand
      ..fastConfirm = fastConfirm
      ..anyDirection = anyDirection
      ..rearmMs = rearmMs
      ..windUpUpward = windUpUpward
      ..restartOnReversal = restartOnReversal
      ..confirmOnDeceleration = confirmOnDeceleration
      ..wristInFrameOnly = wristInFrameOnly
      ..strictSlashes = strictSlashes
      ..requireSwingRecovery = swingRecovery
      ..adaptiveSwingRecovery = swingRecovery && adaptiveRecovery;
    guardEngine?.upperBody = upperBodyGuard;
  }

  /// Fields whose change requires recalibration (they change what the body is measured against).
  bool needsRecalibration(MotionProfile other) =>
      requirePosition != other.requirePosition || movement != other.movement || upperBodyGuard != other.upperBodyGuard;

  @override
  bool operator ==(Object other) =>
      other is MotionProfile &&
      other.requirePosition == requirePosition &&
      other.anyHand == anyHand &&
      other.fastConfirm == fastConfirm &&
      other.anyDirection == anyDirection &&
      other.rearmMs == rearmMs &&
      other.windUpUpward == windUpUpward &&
      other.restartOnReversal == restartOnReversal &&
      other.confirmOnDeceleration == confirmOnDeceleration &&
      other.wristInFrameOnly == wristInFrameOnly &&
      other.strictSlashes == strictSlashes &&
      other.swingRecovery == swingRecovery &&
      other.adaptiveRecovery == adaptiveRecovery &&
      other.guard == guard &&
      other.upperBodyGuard == upperBodyGuard &&
      other.shieldBlocksAttacks == shieldBlocksAttacks &&
      other.movement == movement &&
      other.stepAdaptMs == stepAdaptMs &&
      other.holdMovementDuringSwing == holdMovementDuringSwing;

  @override
  int get hashCode => Object.hash(requirePosition, anyHand, fastConfirm, anyDirection, rearmMs, windUpUpward, restartOnReversal, confirmOnDeceleration, wristInFrameOnly, strictSlashes, swingRecovery,
      adaptiveRecovery, guard, upperBodyGuard, shieldBlocksAttacks, movement, stepAdaptMs, holdMovementDuringSwing);
}
