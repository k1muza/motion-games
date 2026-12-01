import 'package:flutter_test/flutter_test.dart';
import 'package:motion_games/pose_engine.dart';
PoseFrame frame(int t,{double offset=0,double wrist=0,double scale=1,bool visible=true}) {
 final points=List.generate(33,(_)=>[.5,.5,0.0,0.0]);
 for(final a in [(11,.42,.25),(12,.58,.25),(23,.45,.51),(24,.55,.51),(16,.70,.40)]) {
  points[a.$1]=[a.$2+offset+(a.$1==16?wrist:0),.51+(a.$3-.51)*scale,0,visible ? .95 : 0];
 }
 return PoseFrame.fromMap({'timestamp':t,'latency':20,'width':480,'height':360,'points':points});
}
PoseEngine calibrated(){
 final e=PoseEngine();
 for(int t=0;t<=1000;t+=50){e.update(frame(t));}
 expect(e.calibrated,true);return e;
}
void main(){
 test('stable calibration and stationary body',(){final e=calibrated();expect(e.update(frame(1100)).x,closeTo(0,.001));});
 test('side step gives finite position target',(){final e=calibrated();Motion m=const Motion();for(int t=1100;t<1400;t+=50){m=e.update(frame(t,offset:-.12));}expect(m.x,greaterThan(.4));});
 test('stepping toward the camera moves forward, stepping back moves back',(){final e=calibrated();Motion m=const Motion();for(int t=1100;t<1500;t+=50){m=e.update(frame(t,scale:1.35));}expect(m.z,greaterThan(.5));for(int t=1500;t<1900;t+=50){m=e.update(frame(t,scale:.8));}expect(m.z,lessThan(-.05));});
 test('tracking loss preserves calibration and zeros output',(){final e=calibrated();final m=e.update(frame(1100,visible:false));expect(m.tracked,false);expect(m.calibrated,true);expect(m.x,0);});
 test('fast coherent wrist gesture detected at 8fps',(){final e=calibrated();e.update(frame(1100));expect(e.update(frame(1225,wrist:-.10)).swing,isNull);expect(e.update(frame(1350,wrist:-.21)).swing,isNotNull);});
 test('wind-up frame counts so swing fires one frame earlier',(){final e=calibrated();e.update(frame(1100));expect(e.update(frame(1225,wrist:-.05)).swing,isNull);expect(e.update(frame(1350,wrist:-.20)).swing,isNotNull);});
 test('slow sustained arm movement below threshold does not fire',(){final e=calibrated();e.update(frame(1100));for(int i=1;i<=4;i++){expect(e.update(frame(1100+125*i,wrist:-.05*i)).swing,isNull);}});
 test('one frame wrist spike and reversal rejected',(){final e=calibrated();e.update(frame(1100));expect(e.update(frame(1200,wrist:-.30)).swing,isNull);expect(e.update(frame(1300)).swing,isNull);});
}
