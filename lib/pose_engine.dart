import 'dart:math' as math;

class PoseFrame {
  final int timestamp, latency, width, height;
  final List<List<double>> points;
  PoseFrame.fromMap(Map<dynamic, dynamic> m)
      : timestamp = (m['timestamp'] as num).toInt(),
        latency = (m['latency'] as num).toInt(),
        width = (m['width'] as num).toInt(),
        height = (m['height'] as num).toInt(),
        points = (m['points'] as List).map((v) => (v as List).map((x) => (x as num).toDouble()).toList()).toList();
}

class Motion {
  final bool tracked, calibrated;
  final double x;
  /// Depth: 0 at the calibrated spot, up to 1 stepping toward the camera, down to -.24 stepping back.
  final double z;
  final double? swing;
  final double progress;
  const Motion({this.tracked = false, this.calibrated = false, this.x = 0, this.z = 0, this.swing, this.progress = 0});
}

class PoseEngine {
  double? _baseX, _baseScale;
  final _samples = <(double, double, int)>[];
  double _x = 0, _z = 0;
  double? _wristX, _wristY;
  int? _last;
  int _lastShot = -10000;
  int _count = 0, _swingStart = 0;
  double _travel = 0, _peak = 0;
  bool _overhead = false;
  bool _armed = true;
  int? _rest;
  double movementSensitivity = 1, swingSensitivity = 1;
  bool rightHand = true, mirror = true, depth = true;
  bool get calibrated => _baseX != null;
  void reset() {
    _baseX = _baseScale = null;
    _samples.clear();
    lost();
    _lastShot = -10000; _armed = true; _rest = null;
  }
  void lost() {
    _x = 0; _z = 0; _wristX = _wristY = null; _last = null; _count = 0; _travel = 0; _peak = 0;
  }
  Motion update(PoseFrame f, {bool allowCalibration = true}) {
    final p = f.points;
    bool visible(int i, [double confidence = .55]) => p.length > i && p[i].length >= 4 && p[i][0].isFinite && p[i][1].isFinite && p[i][3] >= confidence;
    if (![11,12,23,24].every((i) => visible(i))) {
      lost(); _samples.clear(); return Motion(calibrated: calibrated);
    }
    final aspect = f.width / math.max(1, f.height);
    final hipX = (p[23][0] + p[24][0]) * aspect / 2;
    final hipY = (p[23][1] + p[24][1]) / 2;
    final shoulderX = (p[11][0] + p[12][0]) * aspect / 2;
    final shoulderY = (p[11][1] + p[12][1]) / 2;
    final scale = math.sqrt(math.pow(hipX-shoulderX, 2) + math.pow(hipY-shoulderY, 2));
    final center = .75 * hipX + .25 * shoulderX;
    if (scale < .07 || hipY < shoulderY) { lost(); _samples.clear(); return Motion(calibrated: calibrated); }
    if (!calibrated) {
      if (!allowCalibration) return const Motion(tracked: true);
      if (_samples.isNotEmpty && ((center-_samples.first.$1).abs() > .13*scale || (scale/_samples.first.$2-1).abs() > .14)) _samples.clear();
      _samples.add((center,scale,f.timestamp));
      final elapsed = f.timestamp - _samples.first.$3;
      if (elapsed < 900 || _samples.length < 4) return Motion(tracked: true, progress: (elapsed/900).clamp(0,.99).toDouble());
      _baseX = _samples.map((s)=>s.$1).reduce((a,b)=>a+b)/_samples.length;
      _baseScale = _samples.map((s)=>s.$2).reduce((a,b)=>a+b)/_samples.length;
      _samples.clear();
    }
    final dt = _last == null ? .05 : ((f.timestamp-_last!)/1000).clamp(.016,.35).toDouble();
    final dx = (center-_baseX!)/_baseScale! * (mirror?-1:1);
    final raw = dx.sign * ((dx.abs()-.10/movementSensitivity)/(.95/movementSensitivity)).clamp(0,1).toDouble();
    _x += (raw-_x)*(1-math.exp(-dt/.055));
    if (raw == 0 && _x.abs() < .045) _x = 0;
    // Depth from apparent torso size: stepping toward the camera makes the body larger.
    final grow = scale/_baseScale! - 1;
    final depth = ((grow.abs()-.07/movementSensitivity)/(.30/movementSensitivity)).clamp(0,1).toDouble();
    final rawZ = grow > 0 ? depth : -.24*depth;
    _z += (rawZ-_z)*(1-math.exp(-dt/.08));
    if (rawZ == 0 && _z.abs() < .03) _z = 0;
    double? shot;
    final w = rightHand?16:15;
    if (visible(w,.45)) {
      final wx = (p[w][0]*aspect-hipX)/scale, wy = (p[w][1]-hipY)/scale;
      if (_last != null && _wristX != null && f.timestamp-_last! <= 350) {
        final ddx=wx-_wristX!, ddy=wy-_wristY!, vx=ddx/dt, vy=ddy/dt;
        final speed=math.sqrt(vx*vx+vy*vy), threshold=2.4/swingSensitivity;
        if (speed < 1.5) { _rest ??= f.timestamp; if(f.timestamp-_rest!>90 && f.timestamp-_lastShot>380) _armed=true; } else { _rest=null; }
        if (_armed) {
          // Begin tracking on the slower wind-up frame (75% of threshold) so confirmation
          // lands one pose frame earlier; firing still requires a full-threshold peak.
          final start=threshold*.75;
          final starting=speed>start && (vx.abs()>speed*.55 || (vy>start && _wristY!<-.9));
          if (_count==0 && starting) {
            _overhead=vy>start && _wristY!<-.9; _swingStart=f.timestamp; _travel=0; _peak=0;
          }
          if (_count>0 || starting) {
            final axis=_overhead?ddy:ddx;
            if (_count>0 && (f.timestamp-_swingStart>360 || (axis.sign!=_travel.sign && axis.abs()>.10))) {
              _count=0; _travel=0;
            } else {
              _travel+=axis; _peak=math.max(_peak,speed);
              if (speed>=start*.55 && axis.abs()>.035) _count++;
              if (_count>=2 && _peak>=threshold &&f.timestamp-_swingStart>=25 && _travel.abs()>.25/swingSensitivity) {
                shot=(.30+(_peak-2.4)*.10).clamp(.30,1).toDouble();
                _lastShot=f.timestamp; _armed=false; _rest=null; _count=0; _travel=0;
              }
            }
          }
        }
      } else { _count=0; }
      _wristX=wx; _wristY=wy;
    } else { _wristX=_wristY=null; _count=0; }
    _last=f.timestamp;
    return Motion(tracked:true,calibrated:true,x:_x,z:_z,swing:shot,progress:1);
  }
}
