import 'package:flutter_test/flutter_test.dart';
import 'package:motion_games/pose_engine.dart';
import 'package:motion_games/guard_engine.dart';
PoseFrame pose(int t,{bool raised=true,bool visible=true}){
 final points=List.generate(33,(_)=>[.5,.5,0.0,0.0]);
 for(final a in [(11,.42,.25),(12,.58,.25),(23,.45,.51),(24,.55,.51),(13,.37,.42),(15,.48,raised ? .28 : .65)]) {
 points[a.$1]=[a.$2,a.$3,0,visible ? .95 : 0];
 }
 return PoseFrame.fromMap({'timestamp':t,'latency':20,'width':480,'height':360,'points':points});
}
void main(){
 test('free-hand guard requires sustained lift and releases immediately',(){
  final g=GuardEngine();
  expect(g.update(pose(0),rightHand:true,tracked:true),false);
  expect(g.update(pose(110),rightHand:true,tracked:true),true);
  expect(g.update(pose(150,raised:false),rightHand:true,tracked:true),false);
 });
 test('lost tracking clears shield',(){
  final g=GuardEngine();g.update(pose(0),rightHand:true,tracked:true);g.update(pose(120),rightHand:true,tracked:true);
  expect(g.update(pose(150),rightHand:true,tracked:false),false);
 });
}
