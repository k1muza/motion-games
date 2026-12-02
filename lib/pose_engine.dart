import 'dart:math' as math;

class PoseFrame {
  final int timestamp, latency, width, height;

  /// Milliseconds from the camera frame (sensor timestamp, or analyzer entry when the sensor clock is
  /// unusable) to the pose result. Covers frame preparation and inference. Falls back to [latency].
  final int age;

  /// Whether [age] starts at the sensor exposure (true) or at the analyzer callback (false).
  final bool sensorAge;
  final List<List<double>> points;

  /// Further people in the frame (two-player tracking only); empty otherwise.
  final List<List<List<double>>> others;
  static List<List<double>> _person(Object? v) =>
      (v as List).map((p) => (p as List).map((x) => (x as num).toDouble()).toList()).toList();
  PoseFrame.fromValues(
      {required this.timestamp, required this.latency, required this.width, required this.height, required this.points, int? age, this.sensorAge = false, this.others = const []})
      : age = age ?? latency;
  PoseFrame.fromMap(Map<dynamic, dynamic> m)
      : timestamp = (m['timestamp'] as num).toInt(),
        latency = (m['latency'] as num).toInt(),
        age = ((m['age'] ?? m['latency']) as num).toInt(),
        sensorAge = m['sensorAge'] == true,
        width = (m['width'] as num).toInt(),
        height = (m['height'] as num).toInt(),
        points = _person(m['points']),
        others = ((m['others'] as List?) ?? const []).map(_person).toList();

  /// The same camera frame showing only [person] (empty when that player is out of frame).
  PoseFrame.person(PoseFrame f, List<List<double>> person)
      : timestamp = f.timestamp, latency = f.latency, age = f.age, sensorAge = f.sensorAge,
        width = f.width, height = f.height, points = person, others = const [];
}

class Motion {
  final bool tracked, calibrated;
  final double x;
  /// Depth: 0 at the calibrated spot, up to 1 stepping toward the camera, down to -.24 stepping back.
  final double z;
  final double? swing;
  final double progress;

  /// For a detected swing: how long ago (ms) the arm was actually swinging, estimated from the
  /// frame timestamps and the native capture-to-result age. The display uses it to judge the
  /// player's real timing instead of the moment the message arrived.
  final int swingLagMs;

  /// For a detected swing: ms from the first frame showing the swing to the confirming frame.
  final int swingDetectMs;
  const Motion({this.tracked = false, this.calibrated = false, this.x = 0, this.z = 0, this.swing, this.progress = 0, this.swingLagMs = 0, this.swingDetectMs = 0});
}

/// Per-arm swing tracking state.
class _Arm {
  final int wrist, elbow;
  _Arm(this.wrist, this.elbow);
  double? x, y, ex, ey;
  int? t, rest;
  int count = 0, start = 0, startPrev = 0;
  double recoveryValley = double.infinity;
  int? valleyAt;
  double travel = 0, peak = 0, elbowTravel = 0;
  /// Unit direction of the swing being tracked (any-direction mode).
  double dirX = 1, dirY = 0;
  bool overhead = false;
  void clear() {
    x = y = ex = ey = null;
    t = null;
    valleyAt = null;
    recoveryValley = double.infinity;
    count = 0;
    travel = 0;
    peak = 0;
    elbowTravel = 0;
  }
}

class PoseEngine {
  /// Typical delay between light hitting the sensor and the analyzer receiving the frame. Only used to
  /// estimate swing age when the native layer could not measure it from the sensor timestamp.
  static const exposureMs = 15;

  double? _baseX, _baseScale, _torso, _refX, _refY;
  final _samples = <(double, double, int)>[];
  double _x = 0, _z = 0;
  int? _last;
  int _lastShot = -10000;
  bool _armed = true;
  _Arm? _fired;
  final _right = _Arm(16, 14), _left = _Arm(15, 13);
  double movementSensitivity = 1, swingSensitivity = 1;
  bool rightHand = true, mirror = true, depth = true;

  /// Position play (manual movement) needs hips and a still calibration to map the body onto the court.
  /// Without it (Family tennis) only the upper body is needed and calibration takes a few frames.
  bool requirePosition = true;

  /// Accept swings from either arm (children do not have to pick a racket hand).
  bool anyHand = false;

  /// Confirm a swing from a single frame when it is large, fast and the elbow moves with the wrist.
  /// Saves one pose frame (about 110 ms at 9 FPS) of confirmation delay.
  bool fastConfirm = false;

  /// Accept swings in any direction (sword slashes, diagonal and downward chops), not only
  /// horizontal swings and overhead smashes. Because jitter on either axis then counts, this mode
  /// also measures the wrist from the smoothed shoulders (hip landmarks are the noisiest), requires
  /// the elbow to travel with the wrist and needs a longer stroke, so a still player never attacks.
  bool anyDirection = false;

  /// Any-direction mode: require the elbow to carry the stroke, a longer stroke (0.35 instead of 0.25
  /// torso lengths) and a longer fast-confirm stroke (0.38 instead of 0.30). On by default (phone
  /// cameras, 9–15 FPS). The webcam profile, calibrated on real recordings with its own protections
  /// against false attacks, turns it off: there the elbow rule missed a third of real chops.
  bool strictSlashes = true;

  /// In any-direction mode, a swing whose direction is more upward than this (the upward component of
  /// its unit direction, 0–1) is a wind-up, not an attack: overhead chops raise the arm quickly
  /// before striking down. Null accepts upward swings. Calibrated on webcam recordings, where every
  /// chop otherwise produced two attacks (direction about -0.6 to -1.0 up, then +0.6 to +1.0 down).
  double? windUpUpward;

  /// Webcam combos (opt-in): when a candidate reverses direction, the reversing frame starts the next
  /// candidate instead of being discarded, so its speed counts toward the next strike.
  bool restartOnReversal = false;

  /// Low frame rates (opt-in): a strike seen in one fast frame is confirmed when the next frame shows
  /// it slowing down, if its peak and travel are clearly attack-sized. At 15 FPS a fast chop often
  /// spans a single frame and otherwise never collects the two samples normal confirmation needs.
  bool confirmOnDeceleration = false;

  /// Treat a sword wrist outside the image as not visible (opt-in). MediaPipe extrapolates hands below
  /// the frame edge (seen with laptop webcams while seated, at y 1.04–1.17, confidence 0.6–0.7), and
  /// those guesses jitter enough to look like swings.
  bool wristInFrameOnly = false;

  /// Re-arm this long (ms) after a swing even if the arm never comes to rest. Null waits for a rest.
  int? rearmMs;

  /// Experimental: require a visible quiet phase after a swing before accepting
  /// another one. A timeout alone must not turn follow-through into a new attack.
  /// Off by default so existing games retain their original behavior.
  bool requireSwingRecovery = false;
  /// Allow a fresh acceleration after an observed speed valley. Opt-in only.
  bool adaptiveSwingRecovery = false;
  static const adaptiveMinimumMs = 180;
  static const adaptiveHoldMs = 65;
  static const recoverySpeed = 1.0;
  static const recoveryHoldMs = 110;
  static const recoveryMinimumMs = 250;

  /// Latest sword-wrist speed (normalized torso lengths / s), updated on every frame regardless
  /// of [debugEnabled]. Zero when the wrist is not visible. Used to pause body movement during swings.
  double wristSpeed = 0;
  double get swingThreshold => 2.4 / swingSensitivity;

  /// Optional developer-only diagnostics. Disabled for normal gameplay.
  bool debugEnabled = false;
  String debugDecision = 'Waiting for pose';
  double debugSpeed = 0;
  Map<String, Object?> get debugSnapshot {
    final a = rightHand ? _right : _left;
    return {
      'decision': debugDecision, 'speed': debugSpeed,
      'threshold': 2.4 / swingSensitivity, 'armed': _armed,
      'samples': a.count, 'travel': a.travel.abs(), 'peak': a.peak,
      'recoveryRequired': requireSwingRecovery,
      'adaptiveRecovery': adaptiveSwingRecovery,
      'rearmRemaining': requireSwingRecovery || rearmMs == null || _armed || _last == null
          ? 0 : math.max(0, rearmMs! - (_last! - _lastShot)),
    };
  }

  void _debug(String reason, [double? speed]) {
    if (!debugEnabled) return;
    debugDecision = reason;
    if (speed != null) debugSpeed = speed;
  }
  /// Keep the last position this long (ms) when the body briefly drops out of tracking, instead of
  /// losing the player at once. Two-person tracking often misses one player for a frame or two,
  /// most of all as the players step toward each other; without a hold every miss snapped that
  /// player's character back to their calibrated spot and paused the duel. 0 disables it.
  int holdMs = 0;

  /// Time constant (s) of the side-to-side position smoothing.
  double smoothing = .055;

  /// True when the last update repeated the previous position through a tracking drop-out.
  bool holding = false;

  bool get calibrated => _baseX != null;
  void reset() {
    _baseX = _baseScale = null;
    _samples.clear();
    lost();
    _lastShot = -10000; _armed = true; _fired = null; _torso = null;
    _right.rest = _left.rest = null;
  }
  void lost() {
    holding = false;
    _x = 0; _z = 0; _last = null; _refX = _refY = null; wristSpeed = 0;
    _right.clear(); _left.clear();
    if (requireSwingRecovery) _right.rest = _left.rest = null;
  }

  /// The body is not usable in this frame: hold the last position through a short drop-out, else lose it.
  Motion _missing(PoseFrame f) {
    if (calibrated && holdMs > 0 && _last != null && f.timestamp - _last! <= holdMs) {
      holding = true;
      return Motion(tracked: true, calibrated: true, x: _x, z: _z, progress: 1);
    }
    lost(); _samples.clear(); return Motion(calibrated: calibrated);
  }

  Motion update(PoseFrame f, {bool allowCalibration = true}) {
    holding = false;
    _debug('Waiting for movement', 0);
    final p = f.points;
    bool visible(int i, [double confidence = .55]) => p.length > i && p[i].length >= 4 && p[i][0].isFinite && p[i][1].isFinite && p[i][3] >= confidence;
    final aspect = f.width / math.max(1, f.height);
    final shoulders = visible(11) && visible(12), hips = visible(23) && visible(24);
    if (!shoulders || (requirePosition && !hips)) {
      _debug(!shoulders ? 'Shoulder landmarks missing' : 'Hip landmarks missing');
      return _missing(f);
    }
    final shoulderX = (p[11][0] + p[12][0]) * aspect / 2;
    final shoulderY = (p[11][1] + p[12][1]) / 2;
    double refX, refY, scale;
    // Wrist reference: hips for position play (as originally), shoulders for Family play so the
    // reference never jumps when the hips flicker in and out of frame.
    double wristX, wristY;
    final hipX = hips ? (p[23][0] + p[24][0]) * aspect / 2 : 0.0, hipY = hips ? (p[23][1] + p[24][1]) / 2 : 0.0;
    final torso = hips ? math.sqrt(math.pow(hipX-shoulderX, 2) + math.pow(hipY-shoulderY, 2)) : 0.0;
    if (hips && torso >= .07 && hipY > shoulderY) {
      refX = .75 * hipX + .25 * shoulderX; refY = hipY; scale = torso;
      _torso = _torso == null ? torso : _torso! * .9 + torso * .1;
      wristX = hipX; wristY = hipY;
      if (!requirePosition || anyDirection) { scale = _torso!; wristX = shoulderX; wristY = shoulderY + scale; }
    } else if (requirePosition) {
      _debug('Torso scale invalid');
      return _missing(f);
    } else {
      // Upper body only (hips out of frame or unreliable): estimate the torso from the shoulders.
      final width = (p[11][0] - p[12][0]).abs() * aspect;
      scale = _torso ?? width * 1.3;
      if (scale < .07) { _debug('Body scale too small'); return _missing(f); }
      refX = shoulderX; refY = shoulderY + scale;
      wristX = refX; wristY = refY;
    }
    final center = refX;
    if (!calibrated) {
      _debug('Calibrating — show body and hold neutral');
      if (!allowCalibration) return const Motion(tracked: true);
      if (requirePosition && _samples.isNotEmpty && ((center-_samples.first.$1).abs() > .13*scale || (scale/_samples.first.$2-1).abs() > .14)) _samples.clear();
      _samples.add((center,scale,f.timestamp));
      final elapsed = f.timestamp - _samples.first.$3;
      // Family play only needs to see the body: a few frames, no holding still.
      final need = requirePosition ? 900 : 150, frames = requirePosition ? 4 : 2;
      if (elapsed < need || _samples.length < frames) return Motion(tracked: true, progress: (elapsed/need).clamp(0,.99).toDouble());
      _baseX = _samples.map((s)=>s.$1).reduce((a,b)=>a+b)/_samples.length;
      _baseScale = _samples.map((s)=>s.$2).reduce((a,b)=>a+b)/_samples.length;
      _samples.clear();
    }
    final dt = _last == null ? .05 : ((f.timestamp-_last!)/1000).clamp(.016,.35).toDouble();
    final dx = (center-_baseX!)/_baseScale! * (mirror?-1:1);
    final raw = dx.sign * ((dx.abs()-.10/movementSensitivity)/(.95/movementSensitivity)).clamp(0,1).toDouble();
    _x += (raw-_x)*(1-math.exp(-dt/smoothing));
    if (raw == 0 && _x.abs() < .045) _x = 0;
    // Depth from apparent torso size: stepping toward the camera makes the body larger.
    final grow = scale/_baseScale! - 1;
    final depth = ((grow.abs()-.07/movementSensitivity)/(.30/movementSensitivity)).clamp(0,1).toDouble();
    final rawZ = grow > 0 ? depth : -.24*depth;
    _z += (rawZ-_z)*(1-math.exp(-dt/.08));
    if (rawZ == 0 && _z.abs() < .03) _z = 0;

    // Re-arm after a pause even if the arm never fully rests (children rarely stop still).
    if (!requireSwingRecovery && rearmMs != null && !_armed && f.timestamp - _lastShot > rearmMs!) { _armed = true; _fired = null; }
    final arms = anyHand ? [rightHand ? _right : _left, rightHand ? _left : _right] : [rightHand ? _right : _left];
    if (!anyHand) (rightHand ? _left : _right).clear();
    if (!requirePosition || anyDirection) {
      // Smooth the shoulder reference (50 ms): torso motion is slower than landmark jitter, which would
      // otherwise add to the wrist's own jitter and push slow arm movements over the swing threshold.
      final k = _refX == null ? 1.0 : 1 - math.exp(-dt / .05);
      _refX = _refX == null ? wristX : _refX! + (wristX - _refX!) * k;
      _refY = _refY == null ? wristY : _refY! + (wristY - _refY!) * k;
      wristX = _refX!; wristY = _refY!;
    }
    Motion? fired;
    for (final arm in arms) {
      final m = _swing(arm, f, visible, aspect, wristX, wristY, scale);
      if (m != null && fired == null) fired = m;
    }
    _last=f.timestamp;
    return Motion(tracked:true,calibrated:true,x:_x,z:_z,swing:fired?.swing,progress:1,swingLagMs:fired?.swingLagMs??0,swingDetectMs:fired?.swingDetectMs??0);
  }

  Motion? _swing(_Arm a, PoseFrame f, bool Function(int, [double]) visible, double aspect, double refX, double refY, double scale) {
    final p = f.points, w = a.wrist;
    final outside = wristInFrameOnly && visible(w,.45) && (p[w][1]>1.0 || p[w][0]<0 || p[w][0]>1.0);
    if (!visible(w,.45) || outside) { if (a == (rightHand ? _right : _left)) wristSpeed = 0; _debug(outside ? 'Sword wrist outside the frame' : 'Sword wrist not visible'); a.clear(); if (requireSwingRecovery) a.rest = null; return null; }
    final wx = (p[w][0]*aspect-refX)/scale, wy = (p[w][1]-refY)/scale;
    final elbow = visible(a.elbow,.45);
    final ex = elbow ? (p[a.elbow][0]*aspect-refX)/scale : null, ey = elbow ? (p[a.elbow][1]-refY)/scale : null;
    Motion? shot;
    if (a.t != null && a.x != null && f.timestamp-a.t! <= 350) {
      final dt = ((f.timestamp-a.t!)/1000).clamp(.016,.35).toDouble();
      final ddx=wx-a.x!, ddy=wy-a.y!, vx=ddx/dt, vy=ddy/dt;
      final speed=math.sqrt(vx*vx+vy*vy), threshold=2.4/swingSensitivity;
      if (a == (rightHand ? _right : _left)) wristSpeed = speed;
      _debug('Below movement threshold', speed);
      if (requireSwingRecovery) {
        if (!_armed && (_fired == null || _fired == a)) {
          final quiet = adaptiveSwingRecovery ? math.min(1.6, threshold*.62) : recoverySpeed;
          final minMs = adaptiveSwingRecovery ? adaptiveMinimumMs : recoveryMinimumMs;
          final holdMs = adaptiveSwingRecovery ? adaptiveHoldMs : recoveryHoldMs;
          final elapsed = f.timestamp-_lastShot;
          if (adaptiveSwingRecovery && elapsed >= 45 && speed < quiet) {
            a.valleyAt = f.timestamp;
            a.recoveryValley = speed;
          }
          final elbowDx = ex == null || a.ex == null ? 0.0 : ex-a.ex!;
          final elbowDy = ey == null || a.ey == null ? 0.0 : ey-a.ey!;
          final wristTravel = math.sqrt(ddx*ddx+ddy*ddy);
          final coherentElbow = elbow && a.ex != null && a.ey != null &&
              wristTravel > .035 &&
              (elbowDx*ddx+elbowDy*ddy) >= wristTravel*wristTravel*.20;
          // A new acceleration after a genuine slowdown can begin a new stroke
          // without demanding multiple completely stationary frames.
          final renewed = adaptiveSwingRecovery && elapsed >= minMs &&
              a.valleyAt != null && f.timestamp-a.valleyAt! <= 220 &&
              speed >= threshold && speed >= a.recoveryValley*2.0 &&
              coherentElbow;
          if (speed < quiet) {
            a.rest ??= f.timestamp;
          } else {
            a.rest = null;
          }
          final settled = a.rest != null && f.timestamp-a.rest! >= holdMs && elapsed >= minMs;
          if (settled || renewed) {
              _armed = true;
              _fired = null;
              a.rest = null;
              a.count = 0;
              a.travel = 0;
              a.peak = 0;
              a.valleyAt = null;
              a.recoveryValley = double.infinity;
            } else if (a.valleyAt != null && f.timestamp-a.valleyAt! > 220) {
              a.valleyAt = null;
              a.recoveryValley = double.infinity;
            }
        }
      } else if (speed < 1.5) {
        a.rest ??= f.timestamp;
        if (f.timestamp-a.rest!>90 && f.timestamp-_lastShot>380 && (_fired == null || _fired == a)) _armed=true;
      } else { a.rest=null; }
      if (!_armed) _debug(requireSwingRecovery ? (a.rest == null ? 'Recovery — wait for wrist to settle' : 'Recovery — confirming quiet wrist') : 'Waiting to re-arm', speed);
      if (_armed) {
        // Begin tracking on the slower wind-up frame (75% of threshold) so confirmation
        // lands one pose frame earlier; firing still requires a full-threshold peak.
        final start=threshold*.75;
        final windUp = anyDirection && windUpUpward != null && a.count == 0 && vy < -speed*windUpUpward!;
        final starting=speed>start && !windUp && (anyDirection || vx.abs()>speed*.55 || (vy>start && a.y!<-.9));
        if (windUp && speed>start) _debug('Wind-up (upward) ignored', speed);
        if (a.count==0 && starting) {
          a.overhead=vy>start && a.y!<-.9; a.start=f.timestamp; a.startPrev=a.t!; a.travel=0; a.peak=0; a.elbowTravel=0;
          if (anyDirection) { a.dirX=vx/speed; a.dirY=vy/speed; }
          // Fast path: one large, fast, coherent frame. The elbow must move the same way, which
          // rejects single-landmark glitches where only the wrist jumps.
          final axis=_axis(a,ddx,ddy), elbowAxis=a.ex==null||ex==null ? null : _axis(a,ex-a.ex!,ey!-a.ey!);
          _debug('Candidate — checking fast confirmation', speed);
          if (fastConfirm && speed>=threshold*1.5 && axis.abs()>=(anyDirection && strictSlashes ? .38 : .30)/swingSensitivity && dt<=.2 &&
              elbowAxis != null && elbowAxis.sign==axis.sign && elbowAxis.abs()>=axis.abs()*.25) {
            shot = _fire(a, f, speed);
          }
        }
        if (shot == null && (a.count>0 || starting)) {
          final axis=_axis(a,ddx,ddy);
          final reversed = a.count>0 && f.timestamp-a.start<=360 && axis.sign!=a.travel.sign && axis.abs()>.10;
          final upward = anyDirection && windUpUpward != null && vy < -speed*windUpUpward!;
          if (reversed && restartOnReversal && speed>start && !upward) {
            // The reversal itself is the start of the next stroke.
            _debug('Candidate reversed — new stroke', speed);
            a.start=f.timestamp; a.startPrev=a.t!; a.dirX=vx/speed; a.dirY=vy/speed; a.overhead=false;
            a.travel=_axis(a,ddx,ddy); a.peak=speed; a.count=1;
            a.elbowTravel = a.ex!=null && ex!=null ? _axis(a,ex-a.ex!,ey!-a.ey!) : 0;
          } else if (a.count>0 && (f.timestamp-a.start>360 || reversed)) {
            _debug(f.timestamp-a.start>360 ? 'Candidate expired' : 'Candidate reversed', speed);
            a.count=0; a.travel=0; a.elbowTravel=0;
          } else {
            a.travel+=axis; a.peak=math.max(a.peak,speed);
            if (a.ex!=null && ex!=null) a.elbowTravel+=_axis(a,ex-a.ex!,ey!-a.ey!);
            if (speed>=start*.55 && axis.abs()>.035) a.count++;
            final decelerating = confirmOnDeceleration && a.count==1 && speed<start*.55 && f.timestamp-a.start>=25 &&
                a.peak>=threshold*1.2;
            // Any-direction slashes must be longer and carried by the elbow: wrist-only landmark
            // jitter while standing still otherwise adds up to a stroke.
            final strict=anyDirection && strictSlashes, stroke=strict ? .35 : .25;
            final carried=!strict || (a.elbowTravel.sign==a.travel.sign && a.elbowTravel.abs()>=a.travel.abs()*.25);
            _debug(a.count<2 && !decelerating ? 'Candidate — needs another sample' : a.peak<threshold ? 'Candidate — peak velocity too low' : a.travel.abs()<=stroke/swingSensitivity ? 'Candidate — insufficient travel' : !carried ? 'Candidate — elbow did not follow' : 'Candidate — confirming timing', speed);
            if ((a.count>=2 || decelerating) && a.peak>=threshold &&f.timestamp-a.start>=25 && a.travel.abs()>stroke/swingSensitivity && carried) {
              shot = _fire(a, f, a.peak);
            }
          }
        }
      }
    } else { _debug('Waiting for previous wrist sample'); a.count=0; if (requireSwingRecovery) { a.rest=null; a.valleyAt=null; a.recoveryValley=double.infinity; } }
    a.x=wx; a.y=wy; a.ex=ex; a.ey=ey; a.t=f.timestamp;
    return shot;
  }

  /// Movement along the tracked swing: its start direction in any-direction mode, otherwise
  /// vertical for overhead swings and horizontal for the rest.
  double _axis(_Arm a, double dx, double dy) => anyDirection ? dx*a.dirX+dy*a.dirY : a.overhead ? dy : dx;

  /// Typical time from a swing's onset (wrist first moving at wind-up speed) to its fastest point, which
  /// is where a real racket would meet the ball. Anchoring on the onset keeps the estimate independent
  /// of frame rate: at 30 FPS a swing is confirmed before its peak, at 9 FPS after it.
  static const onsetToPeakMs = 110;

  Motion _fire(_Arm a, PoseFrame f, double peak) {
    // The onset happened somewhere between the last quiet frame and the first moving frame.
    final intent = (a.startPrev + a.start) / 2 + onsetToPeakMs;
    final power=(.30+(peak-2.4)*.10).clamp(.30,1).toDouble();
    // Negative when the swing peak is still ahead (fast frame rates confirm before the peak).
    final lag=((f.timestamp-intent)+f.age+(f.sensorAge?0:exposureMs)).round().clamp(-150, 600);
    final detect=f.timestamp-a.startPrev;
    _debug('Attack detected');
    _lastShot=f.timestamp; _armed=false; _fired=a; a.rest=null; a.valleyAt=null; a.recoveryValley=double.infinity; a.count=0; a.travel=0; a.elbowTravel=0;
    return Motion(swing: power, swingLagMs: lag, swingDetectMs: detect);
  }
}
