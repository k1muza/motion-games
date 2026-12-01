import 'dart:math' as math;
import 'pose_engine.dart';

class GuardEngine {
  bool active=false;
  int? since;
  void reset(){active=false;since=null;}
  bool update(PoseFrame frame,{required bool rightHand,required bool tracked}){
    final p=frame.points;
    final wrist=rightHand?15:16,elbow=rightHand?13:14;
    bool visible(int i)=>p.length>i&&p[i].length>=4&&p[i][3]>.45;
    if(!tracked||![11,12,23,24,wrist,elbow].every(visible)){reset();return false;}
    final shoulderY=(p[11][1]+p[12][1])/2,hipY=(p[23][1]+p[24][1])/2;
    final center=(p[11][0]+p[12][0])/2;
    final scale=math.max(.07,hipY-shoulderY);
    final aspect=frame.width/math.max(1,frame.height);
    final height=(p[wrist][1]-shoulderY)/scale;
    final reach=(p[wrist][0]-center).abs()*aspect/scale;
    final lift=(p[elbow][1]-p[wrist][1])/scale;
    final held=height<(active ? .47 : .29)&&height>-.9&&reach<(active?1.4:1.15)&&lift>(active ? .05 : .15);
    if(!held){reset();return false;}
    since??=frame.timestamp;
    if(frame.timestamp-since!>=100)active=true;
    return active;
  }
}
