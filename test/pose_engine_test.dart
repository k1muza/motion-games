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
 PoseFrame chop(int t,double dx,double dy)=>PoseFrame.fromMap({...{'timestamp':t,'latency':20,'width':480,'height':360},'points':[for(final (i,p) in frame(t).points.indexed) i==16||i==14?[p[0]+dx*(i==16?1:.6),p[1]+dy*(i==16?1:.6),0,.95]:p]});
 test('diagonal sword chop is ignored by default but detected in any-direction mode',(){
  // Wrist moves down and across, starting below shoulder height: neither horizontal enough nor overhead.
  bool fires(PoseEngine e){e.update(chop(1100,0,0));var hit=false;for(final (i,t) in [1210,1320,1430].indexed){hit|=e.update(chop(t,-.04*(i+1),.10*(i+1))).swing!=null;}return hit;}
  expect(fires(calibrated()),false);
  expect(fires(calibrated()..anyDirection=true),true);
 });
 test('re-arm timeout allows repeated swings without resting',(){
  // Swing back and forth continuously: without rearmMs the arm never rests so only one swing counts.
  int count(PoseEngine e){var n=0;for(int t=1100,i=0;t<3500;t+=110,i++){final phase=(i~/4)%2==0?i%4:4-i%4;if(e.update(frame(t,wrist:-.07*phase)).swing!=null)n++;}return n;}
  expect(count(calibrated()),1);
  expect(count(calibrated()..rearmMs=600),greaterThan(1));
 });
 test('Little Knights: a still player with noisy landmarks never attacks, a real slash does',(){
  // Fight configuration from AppController: position play, any direction, single-frame confirm, re-arm.
  PoseEngine knight(){final e=calibrated();e.anyDirection=true;e.fastConfirm=true;e.rearmMs=600;return e;}
  var seed=7;double noise(double a){seed=(seed*1103515245+12345)&0x7fffffff;return (seed/0x7fffffff*2-1)*a;}
  PoseFrame still(int t){
   final pts=[for(final p in frame(t).points) [...p]];
   // MediaPipe hips flicker far more than shoulders; wrist and elbow wobble a little on their own.
   for(final i in [23,24]){pts[i][0]+=noise(.035);pts[i][1]+=noise(.035);}
   for(final i in [11,12]){pts[i][0]+=noise(.006);pts[i][1]+=noise(.006);}
   pts[14]=[.66+noise(.012),.33+noise(.012),0,.95];pts[16][0]+=noise(.018);pts[16][1]+=noise(.018);
   return PoseFrame.fromMap({'timestamp':t,'latency':20,'width':480,'height':360,'points':pts});
  }
  final e=knight();var n=0;
  for(int t=1100;t<16100;t+=70){if(e.update(still(t)).swing!=null)n++;}
  expect(n,0);
  final s=knight();s.update(chop(1100,0,0));var hit=false;
  for(final (i,t) in [1210,1320,1430].indexed){hit|=s.update(chop(t,-.04*(i+1),.10*(i+1))).swing!=null;}
  expect(hit,true);
 });
 test('one frame wrist spike and reversal rejected',(){final e=calibrated();e.update(frame(1100));expect(e.update(frame(1200,wrist:-.30)).swing,isNull);expect(e.update(frame(1300)).swing,isNull);});
 test('optional diagnostics report lost tracking, candidates and confirmed attacks',(){
  final e=calibrated()..strictSlashes=false..debugEnabled=true..anyDirection=true..rearmMs=600;
  e.update(frame(1100,visible:false));
  expect(e.debugSnapshot['decision'],'Shoulder landmarks missing');
  e.update(frame(1200));
  expect(e.debugSnapshot['decision'],'Waiting for previous wrist sample');
  e.update(frame(1325,wrist:-.10));
  expect(e.debugSnapshot['decision'],contains('Candidate'));
  final m=e.update(frame(1450,wrist:-.21));
  expect(m.swing,isNotNull);
  expect(e.debugSnapshot['decision'],'Attack detected');
  expect(e.debugSnapshot['armed'],false);
 });
 test('enabling diagnostics does not change recognition output',(){
  final a=calibrated()..strictSlashes=false..anyDirection=true..rearmMs=600;
  final b=calibrated()..strictSlashes=false..anyDirection=true..rearmMs=600..debugEnabled=true;
  for(var i=0;i<30;i++){
    final f=frame(1100+i*110,wrist:-.07*(i%8<=4?i%8:8-i%8));
    final x=a.update(f),y=b.update(f);
    expect([x.tracked,x.calibrated,x.x,x.z,x.swing,x.swingLagMs,x.swingDetectMs],
           [y.tracked,y.calibrated,y.x,y.z,y.swing,y.swingLagMs,y.swingDetectMs]);
  }
 });
 test('recovery gate blocks continuous follow-through beyond the old timeout',(){
  final e=calibrated()..strictSlashes=false..anyDirection=true..rearmMs=600..requireSwingRecovery=true..debugEnabled=true;
  var count=0;
  void feed(int t,double wrist){if(e.update(frame(t,wrist:wrist)).swing!=null)count++;}
  feed(1100,0);feed(1225,-.10);feed(1350,-.21);
  expect(count,1);
  for(final (t,w) in [(1475,-.30),(1600,-.40),(1725,-.31),(1850,-.20),(1975,-.10),(2100,0.0)]){feed(t,w);}
  expect(count,1);
  expect(e.debugSnapshot['armed'],false);
  feed(2225,0);feed(2350,0);
  expect(e.debugSnapshot['armed'],true);
  feed(2475,-.10);feed(2600,-.21);
  expect(count,2);
 });
 test('tracking loss does not count as quiet recovery',(){
  final e=calibrated()..strictSlashes=false..anyDirection=true..requireSwingRecovery=true..debugEnabled=true;
  e.update(frame(1100));e.update(frame(1225,wrist:-.10));
  expect(e.update(frame(1350,wrist:-.21)).swing,isNotNull);
  e.update(frame(1475,wrist:-.21));e.update(frame(1600,visible:false));
  e.update(frame(2500,wrist:-.21));e.update(frame(2625,wrist:-.10));
  expect(e.debugSnapshot['armed'],false);
 });
 test('adaptive recovery accepts a renewed coherent stroke after one slow frame',(){
  PoseFrame sample(int t,double wrist){
    final f=frame(t,wrist:wrist);
    f.points[14]=[.62+wrist*.6,.35,0,.95];
    return f;
  }
  int count(bool adaptive){
    final e=calibrated()..strictSlashes=false..anyDirection=true..requireSwingRecovery=true..adaptiveSwingRecovery=adaptive;
    var hits=0;
    for(final (t,w) in [(1100,0.0),(1225,-.10),(1350,-.21),(1475,-.21),(1600,-.11),(1725,0.0)]){
      if(e.update(sample(t,w)).swing!=null)hits++;
    }
    return hits;
  }
  expect(count(false),1);
  expect(count(true),2);
 });
 test('adaptive recovery does not re-arm on uninterrupted fast follow-through',(){
  final e=calibrated()..strictSlashes=false..anyDirection=true..requireSwingRecovery=true..adaptiveSwingRecovery=true;
  var hits=0;
  for(final (t,w) in [(1100,0.0),(1225,-.10),(1350,-.21),(1475,-.30),(1600,-.40),(1725,-.31),(1850,-.20),(1975,-.10),(2100,0.0)]){
    final f=frame(t,wrist:w);
    f.points[14]=[.62+w*.6,.35,0,.95];
    if(e.update(f).swing!=null)hits++;
  }
  expect(hits,1);
 });
 test('adaptive recovery rejects early rearm from wrist-only jump after slowdown',(){
  final e=calibrated()..strictSlashes=false..anyDirection=true..requireSwingRecovery=true..adaptiveSwingRecovery=true..debugEnabled=true;
  e.update(frame(1100));e.update(frame(1225,wrist:-.10));
  expect(e.update(frame(1350,wrist:-.21)).swing,isNotNull);
  e.update(frame(1475,wrist:-.21));
  expect(e.update(frame(1600,wrist:-.05)).swing,isNull);
  expect(e.debugSnapshot['armed'],false);
 });
 test('adaptive recovery permits a short observed quiet phase',(){
  final e=calibrated()..strictSlashes=false..anyDirection=true..requireSwingRecovery=true..adaptiveSwingRecovery=true..debugEnabled=true;
  e.update(frame(1100));e.update(frame(1225,wrist:-.10));
  expect(e.update(frame(1350,wrist:-.21)).swing,isNotNull);
  e.update(frame(1475,wrist:-.21));e.update(frame(1550,wrist:-.21));
  expect(e.debugSnapshot['armed'],true);
 });
}
