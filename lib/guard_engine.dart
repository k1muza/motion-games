import 'dart:math' as math;
import 'pose_engine.dart';

class GuardEngine {
  bool active=false;
  int? since;
  /// Experimental, more forgiving upper-body shield recognition. The game
  /// keeps its original hip-dependent guard unless explicitly opted in.
  bool upperBody = false;
  String decision = 'Shield lowered';
  int? _last;
  void reset(){active=false;since=null;_last=null;decision='Shield lowered';}
  bool update(PoseFrame frame,{required bool rightHand,required bool tracked}){
    final p=frame.points;
    final wrist=rightHand?15:16,elbow=rightHand?13:14;
    bool visible(int i)=>p.length>i&&p[i].length>=4&&p[i][3]>.45&&p[i][0].isFinite&&p[i][1].isFinite;
    final requiredPoints=upperBody?[11,12,wrist,elbow]:[11,12,23,24,wrist,elbow];
    if((!upperBody&&!tracked)||!requiredPoints.every(visible)){
      reset();decision='Shield landmarks missing';return false;
    }
    if(upperBody&&_last!=null&&frame.timestamp-_last!>350)reset();
    _last=frame.timestamp;
    final shoulderY=(p[11][1]+p[12][1])/2;
    final center=(p[11][0]+p[12][0])/2;
    final aspect=frame.width/math.max(1,frame.height);
    final double scale;
    if(upperBody){
      // Keep the reference stable even when hips move in/out of view.
      final width=(p[11][0]-p[12][0]).abs()*aspect;
      if(width<.055){reset();decision='Shoulder scale too small';return false;}
      scale=width*1.3;
    }else{
      final hipY=(p[23][1]+p[24][1])/2;
      scale=math.max(.07,hipY-shoulderY);
    }
    final height=(p[wrist][1]-shoulderY)/scale;
    final reach=(p[wrist][0]-center).abs()*aspect/scale;
    final lift=(p[elbow][1]-p[wrist][1])/scale;
    final maxHeight=upperBody ? (active ? .70 : .55) : (active ? .47 : .29);
    final minHeight=upperBody ? -1.1 : -.9;
    final maxReach=upperBody ? (active ? 1.75 : 1.50) : (active ? 1.4 : 1.15);
    final minLift=upperBody ? (active ? .02 : .10) : (active ? .05 : .15);
    if(height>=maxHeight||height<=minHeight){
      reset();decision='Raise free hand to chest or shoulder height';return false;
    }
    if(reach>=maxReach){reset();decision='Bring free hand closer to chest';return false;}
    if(lift<=minLift){reset();decision='Raise wrist above elbow';return false;}
    since??=frame.timestamp;
    if(frame.timestamp-since!>=100)active=true;
    decision=active?'Shield raised':'Hold shield position briefly';
    return active;
  }
}
