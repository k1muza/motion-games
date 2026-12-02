import 'dart:convert';
import 'dart:js_interop';

import '../../lib/pose_engine.dart';
import '../../lib/guard_engine.dart';

@JS('knightsPoseFrame')
external set frameHandler(JSFunction value);
@JS('knightsPoseConfigure')
external set configureHandler(JSFunction value);
@JS('knightsPoseReset')
external set resetHandler(JSFunction value);

final engine = PoseEngine()
  ..debugEnabled = true
  ..fastConfirm = true
  ..anyDirection = true
  ..rearmMs = 600
  ..requireSwingRecovery = true
  ..adaptiveSwingRecovery = true;
final guard = GuardEngine()..upperBody = true;

void reset() {
  engine.reset();
  guard.reset();
}

String configure(String raw) {
  final settings = jsonDecode(raw) as Map<String, dynamic>;
  final upper = settings['upperBody'] == true;
  final right = settings['rightHand'] != false;
  final recovery = settings['recovery'] != false;
  final adaptive = recovery && settings['adaptiveRecovery'] != false;
  final upperGuard = settings['upperGuard'] != false;
  if (engine.requirePosition == upper || engine.rightHand != right ||
      engine.requireSwingRecovery != recovery || engine.adaptiveSwingRecovery != adaptive || guard.upperBody != upperGuard) {
    reset();
  }
  engine.requirePosition = !upper;
  engine.requireSwingRecovery = recovery;
  engine.adaptiveSwingRecovery = adaptive;
  guard.upperBody = upperGuard;
  engine.rightHand = right;
  engine.swingSensitivity = (settings['swingSensitivity'] as num).toDouble();
  engine.movementSensitivity = (settings['movementSensitivity'] as num).toDouble();
  return '{}';
}

String process(String raw) {
  final frame = PoseFrame.fromMap(jsonDecode(raw) as Map<String, dynamic>);
  final motion = engine.update(frame);
  final shield = guard.update(frame,
      rightHand: engine.rightHand,
      tracked: motion.tracked && motion.calibrated);
  return jsonEncode({
    'tracked': motion.tracked,
    'calibrated': motion.calibrated,
    'progress': motion.progress,
    'x': motion.x,
    'z': motion.z,
    'swing': motion.swing,
    'swingDetectMs': motion.swingDetectMs,
    'guard': shield,
    'guardDecision': guard.decision,
    'guardPending': guard.since != null && !shield,
    ...engine.debugSnapshot,
  });
}

void main() {
  frameHandler = ((JSString raw) => process(raw.toDart).toJS).toJS;
  configureHandler = ((JSString raw) => configure(raw.toDart).toJS).toJS;
  resetHandler = (() { reset(); }).toJS;
}
