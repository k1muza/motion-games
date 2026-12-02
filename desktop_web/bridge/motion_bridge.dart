// Compiled to JavaScript (dart compile js) and loaded by desktop_web/pose_worker.js. Runs the same
// recognizers as the phone app (lib/pose_engine.dart, lib/guard_engine.dart, lib/motion/) next to
// MediaPipe in a Web Worker, so recognition adds no main-thread or inter-process hops.
import 'dart:convert';
import 'dart:js_interop';

import 'package:motion_games/motion/motion_interpreter.dart';
import 'package:motion_games/motion/motion_profile.dart';
import 'package:motion_games/motion/relative_movement.dart';
import 'package:motion_games/pose_engine.dart';

@JS('motionConfigure')
external set _configure(JSFunction value);
@JS('motionProcess')
external set _process(JSFunction value);
@JS('motionReset')
external set _reset(JSFunction value);
@JS('motionLost')
external set _lost(JSFunction value);

final interpreter = MotionInterpreter();

String configure(String raw) {
  final s = jsonDecode(raw) as Map<String, dynamic>;
  final movement = s['movementControl'] == 'position' ? MovementControl.position : MovementControl.relative;
  final profile = MotionProfile.forGame(s['game'] as String? ?? 'fight',
      assisted: s['assisted'] == true, source: PoseSource.webcam, movement: movement);
  var reset = interpreter.setProfile(profile);
  final engine = interpreter.engine;
  final rightHand = s['rightHand'] != false;
  if (engine.rightHand != rightHand) {
    engine.rightHand = rightHand;
    reset = true;
  }
  engine.swingSensitivity = (s['swingSensitivity'] as num? ?? 1).toDouble();
  engine.movementSensitivity = (s['movementSensitivity'] as num? ?? 1).toDouble();
  engine.debugEnabled = s['diagnostics'] == true;
  final mode = RelativeMovementMode.values.firstWhere((m) => m.name == s['relativeMode'],
      orElse: () => RelativeMovementMode.shoulders);
  final move = interpreter.movement;
  if (move.mode != mode) reset = true;
  move.mode = mode;
  move.sensitivity = (s['movementSensitivity'] as num? ?? 1).toDouble();
  move.suppressDuringSwing = s['suppressMovement'] != false;
  if (reset) interpreter.reset();
  return jsonEncode({'reset': reset, 'requirePosition': profile.requirePosition, 'guard': profile.guard});
}

/// [points] holds 33 landmarks × (x, y, z, visibility); empty when no pose was found. A plain JS
/// array: dart2js cannot type-check typed arrays created in a worker realm.
String process(JSArray<JSNumber> points, int timestamp, int width, int height, int latency, bool allowCalibration) {
  final flat = [for (final v in points.toDart) v.toDartDouble];
  final list = <List<double>>[
    for (var i = 0; i + 3 < flat.length; i += 4) [flat[i], flat[i + 1], flat[i + 2], flat[i + 3]]
  ];
  final frame = PoseFrame.fromValues(
      timestamp: timestamp, latency: latency, width: width, height: height, points: list);
  final m = interpreter.update(frame, allowCalibration: allowCalibration);
  final engine = interpreter.engine, r = m.movement;
  return jsonEncode({
    'tracked': m.tracked,
    'calibrated': m.calibrated,
    'progress': m.progress,
    'x': m.x,
    'z': m.z,
    'move': m.move?.name,
    'swing': m.swing,
    'swingLagMs': m.swingLagMs,
    'swingDetectMs': m.swingDetectMs,
    'guard': m.guard,
    'blocked': m.blockedSwing,
    'guardDecision': interpreter.guardEngine.decision,
    'guardPending': interpreter.guardEngine.since != null && !m.guard,
    'wristSpeed': engine.wristSpeed,
    'threshold': engine.swingThreshold,
    if (r != null) ...{
      'moveSignal': r.signal,
      'moveEntry': r.entry,
      'moveReason': r.reason,
      'moveCalibrated': r.calibrated,
    },
    if (engine.debugEnabled) ...engine.debugSnapshot,
  });
}

void main() {
  _configure = ((JSString raw) => configure(raw.toDart).toJS).toJS;
  _process = ((JSArray<JSNumber> points, JSNumber t, JSNumber w, JSNumber h, JSNumber latency, JSBoolean allow) =>
      process(points, t.toDartInt, w.toDartInt, h.toDartInt, latency.toDartInt, allow.toDart).toJS).toJS;
  _reset = (() => interpreter.reset()).toJS;
  _lost = (() => interpreter.lost()).toJS;
}
