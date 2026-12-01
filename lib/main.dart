import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'display_server.dart';
import 'pose_engine.dart';
import 'guard_engine.dart';

void main()=>runApp(const SmashTennisApp());
class SmashTennisApp extends StatelessWidget {
 const SmashTennisApp({super.key});
 @override Widget build(BuildContext context)=>MaterialApp(title:'Motion Games',debugShowCheckedModeBanner:false,theme:ThemeData(useMaterial3:true,brightness:Brightness.dark,colorScheme:ColorScheme.fromSeed(seedColor:const Color(0xff42c9aa),brightness:Brightness.dark),scaffoldBackgroundColor:const Color(0xff082c38)),home:const ControllerPage());
}
class ControllerPage extends StatefulWidget {
 const ControllerPage({super.key});
 @override State<ControllerPage> createState()=>_ControllerPageState();
}
class _ControllerPageState extends State<ControllerPage> with WidgetsBindingObserver {
 static const camera=MethodChannel('smash/camera'), events=EventChannel('smash/pose');
 final engine=PoseEngine(), guardEngine=GuardEngine(), server=DisplayServer(), clock=Stopwatch()..start();
 StreamSubscription<dynamic>? sub; Timer? watchdog;
 bool front=true,gpu=true,starting=false,running=false,previewReady=false,hosting=false,hostBusy=false;
 String status='Enable camera to begin',delegate='—',error='';
 int calibrationAt=0,lastFrame=0,lastUi=0,fpsCount=0,fpsStart=0,shots=0;
 double fps=0,latency=0;
 Motion motion=const Motion(); PoseFrame? frame;
 @override void initState(){
  super.initState();WidgetsBinding.instance.addObserver(this);server.addListener(refresh);
  sub=events.receiveBroadcastStream().listen(onEvent,onError:(Object e){error=e.toString();refresh();});
  watchdog=Timer.periodic(const Duration(milliseconds:150),(_){if(running&&clock.elapsedMilliseconds-lastFrame>450&&motion.tracked){engine.lost();guardEngine.reset();motion=Motion(calibrated:engine.calibrated);server.motion(tracked:false,calibrated:engine.calibrated,x:0);refresh();}});
 }
 void refresh(){if(mounted)setState((){});}
 void onEvent(dynamic raw){
  if(!mounted||raw is! Map)return;
  switch(raw['type']){
   case 'pose':
    if(!running)return;
    final f=PoseFrame.fromMap(raw),now=clock.elapsedMilliseconds;
    lastFrame=now;fpsCount++;if(now-fpsStart>=1000){fps=fpsCount*1000/(now-fpsStart);fpsStart=now;fpsCount=0;}
    latency=latency==0?f.latency.toDouble():latency*.85+f.latency*.15;
    motion=engine.update(f,allowCalibration:now>=calibrationAt);frame=f;
    if(motion.swing!=null)shots++;
    final guard=server.game=='fight'&&guardEngine.update(f,rightHand:engine.rightHand,tracked:motion.tracked&&motion.calibrated);
    server.motion(tracked:motion.tracked,calibrated:motion.calibrated,x:motion.x,swing:motion.swing,guard:guard);
    if(now-lastUi>=80||motion.swing!=null){lastUi=now;refresh();}break;
   case 'status':delegate=raw['delegate'].toString();refresh();break;
   case 'error':error=raw['message'].toString();refresh();break;
   case 'stopped':running=false;motion=const Motion();engine.reset();server.motion(tracked:false,calibrated:false,x:0);refresh();break;
  }
 }
 Future<void> startCamera()async{
  if(starting||!previewReady)return;
  setState((){starting=true;error='';status='Starting native pose engine…';});
  try{delegate=await camera.invokeMethod<String>('start',{'front':front,'gpu':gpu})??'CPU';if(!mounted)return;running=true;fpsStart=clock.elapsedMilliseconds;fpsCount=0;latency=0;calibrate();}
  on PlatformException catch(e){error=e.message??e.code;running=false;}
  finally{starting=false;refresh();}
 }
 void calibrate(){engine.reset();guardEngine.reset();motion=const Motion();calibrationAt=clock.elapsedMilliseconds+5000;lastFrame=clock.elapsedMilliseconds;server.motion(tracked:false,calibrated:false,x:0);status='Stand in neutral position';refresh();}
 Future<void> stopCamera()async{running=false;engine.reset();guardEngine.reset();frame=null;motion=const Motion();server.motion(tracked:false,calibrated:false,x:0);try{await camera.invokeMethod<void>('stop');}catch(_){}status='Camera stopped';refresh();}
 Future<void> switchCamera()async{if(starting)return;final wasRunning=running;if(wasRunning)await stopCamera();front=!front;engine.mirror=true;refresh();if(wasRunning)await startCamera();}
 Future<void> host()async{setState(()=>hostBusy=true);try{if(hosting){await server.stop();hosting=false;}else{await server.start();hosting=true;}}catch(e){error='Display server: $e';}finally{hostBusy=false;refresh();}}
 @override void didChangeAppLifecycleState(AppLifecycleState state){if(state==AppLifecycleState.paused||state==AppLifecycleState.detached){running=false;engine.reset();guardEngine.reset();motion=const Motion();server.motion(tracked:false,calibrated:false,x:0);refresh();}}
 @override void dispose(){WidgetsBinding.instance.removeObserver(this);watchdog?.cancel();sub?.cancel();server.removeListener(refresh);unawaited(server.stop());super.dispose();}
 void selectGame(String game){
  if(game==server.game)return;
  engine.lost();guardEngine.reset();shots=0;
  server.selectGame(game);
  refresh();
 }
 Widget gameTile(String id,String title,String detail,IconData icon)=>Expanded(child:Padding(
  padding:const EdgeInsets.symmetric(horizontal:4),
  child:OutlinedButton(onPressed:()=>selectGame(id),style:OutlinedButton.styleFrom(backgroundColor:server.game==id?const Color(0xff216958):const Color(0xff164754),padding:const EdgeInsets.symmetric(vertical:16,horizontal:8)),
    child:Column(children:[Icon(icon,size:30),const SizedBox(height:7),Text(title,textAlign:TextAlign.center,style:const TextStyle(fontWeight:FontWeight.bold)),Text(detail,textAlign:TextAlign.center,style:const TextStyle(fontSize:11))])),
 ));
 Widget metric(String label,String value)=>Expanded(child:Container(margin:const EdgeInsets.symmetric(horizontal:3),padding:const EdgeInsets.all(12),decoration:BoxDecoration(color:const Color(0xff164754),borderRadius:BorderRadius.circular(12)),child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[Text(label,style:const TextStyle(fontSize:11,color:Color(0xffb0d9d6))),const SizedBox(height:4),Text(value,style:const TextStyle(fontSize:19,fontWeight:FontWeight.bold))])));
 @override Widget build(BuildContext context){
  final remaining=((calibrationAt-clock.elapsedMilliseconds)/1000).ceil().clamp(0,5);
  final live=motion.calibrated&&motion.tracked;
  final label=!running?status:remaining>0?'Get into position · '+remaining.toString()+'s':!motion.tracked?'Show both shoulders and hips':!motion.calibrated?'Hold still · '+(motion.progress*100).round().toString()+'%':server.connected?'LIVE · Motion sent to display':'Calibrated · Connect display';
  return Scaffold(appBar:AppBar(title:const Text('MOTION GAMES'),backgroundColor:const Color(0xff0a3846)),body:SafeArea(child:SingleChildScrollView(padding:const EdgeInsets.all(16),child:Column(crossAxisAlignment:CrossAxisAlignment.stretch,children:[
   Text('Choose your game',style:Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight:FontWeight.bold)),
   const Text('One controller · One TV connection',style:TextStyle(color:Color(0xff9fcfcb))),
   const SizedBox(height:10),
   Row(children:[gameTile('tennis','Smash Tennis','Court sport',Icons.sports_tennis),gameTile('fight','Little Knights','Sword and shield',Icons.shield_outlined)]),
   const SizedBox(height:10),
   Text(server.game=='tennis'?'Side-step to position. Swing to hit or serve.':'Side-step to move. Swing your racket hand to attack; raise your free hand near your chest to guard.'),
   const SizedBox(height:14),
   Container(padding:const EdgeInsets.all(12),decoration:BoxDecoration(color:live?const Color(0xff17654f):const Color(0xff665323),borderRadius:BorderRadius.circular(12)),child:Text(label,style:const TextStyle(fontWeight:FontWeight.bold))),
   const SizedBox(height:12),
   ClipRRect(borderRadius:BorderRadius.circular(14),child:AspectRatio(aspectRatio:4/3,child:Stack(fit:StackFit.expand,children:[
    AndroidView(viewType:'smash/preview',onPlatformViewCreated:(_){previewReady=true;refresh();}),
    if(!running)const ColoredBox(color:Color(0xff123944),child:Center(child:Icon(Icons.videocam_off_outlined,size:56))),
    if(running&&frame!=null)IgnorePointer(child:CustomPaint(painter:SkeletonPainter(frame!,front))),
   ]))),
   const SizedBox(height:10),
   Row(children:[metric('POSE FPS',fps.toStringAsFixed(1)),metric('INFERENCE',latency.round().toString()+' ms'),metric('DELEGATE',delegate)]),
   const SizedBox(height:8),
   Row(children:[metric('POSITION',motion.x.toStringAsFixed(2)),metric(server.game=='fight'?'ATTACKS':'SWINGS',shots.toString()),metric('DISPLAY RTT',server.displayRtt==null?'—':server.displayRtt.toString()+' ms')]),
   const SizedBox(height:12),
   Wrap(spacing:8,runSpacing:8,children:[
    FilledButton.icon(onPressed:starting||!previewReady?null:(running?stopCamera:startCamera),icon:Icon(running?Icons.stop:Icons.videocam),label:Text(running?'Stop camera':'Enable camera')),
    OutlinedButton.icon(onPressed:starting?null:switchCamera,icon:const Icon(Icons.cameraswitch),label:Text(front?'Front':'Rear')),
    OutlinedButton(onPressed:running?calibrate:null,child:const Text('Recalibrate')),
   ]),
   SwitchListTile(contentPadding:EdgeInsets.zero,title:const Text('GPU acceleration'),subtitle:const Text('CPU fallback if GPU is unavailable'),value:gpu,onChanged:running||starting?null:(v)=>setState(()=>gpu=v)),
   SwitchListTile(contentPadding:EdgeInsets.zero,title:const Text('Right-handed swings / attacks'),value:engine.rightHand,onChanged:(v){engine.rightHand=v;calibrate();}),
   Text('Movement sensitivity · '+(engine.movementSensitivity*100).round().toString()+'%'),
   Slider(min:.5,max:1.5,value:engine.movementSensitivity,onChanged:(v)=>setState(()=>engine.movementSensitivity=v)),
   Text('Swing sensitivity · '+(engine.swingSensitivity*100).round().toString()+'%'),
   Slider(min:.6,max:1.4,value:engine.swingSensitivity,onChanged:(v)=>setState(()=>engine.swingSensitivity=v)),
   const Divider(),
   Text('TV / computer display',style:Theme.of(context).textTheme.titleLarge),
   const Text('Connect both devices to the same Wi-Fi. The phone hosts the display; video stays on the phone.'),
   const SizedBox(height:8),
   FilledButton.icon(onPressed:hostBusy?null:host,icon:Icon(hosting?Icons.stop:Icons.tv),label:Text(hosting?'Stop display server':'Start display server')),
   if(hosting)...[
    SelectableText(server.url??'No local IPv4 address detected',style:const TextStyle(fontSize:18,fontWeight:FontWeight.bold)),
    SelectableText('Display pairing code: '+server.token),
    Text(server.connected?'Display connected':'Waiting for TV browser'),
    const Text('Open the address on the TV and enter the pairing code. Keep this app in the foreground.'),
   ],
   if(error.isNotEmpty)Padding(padding:const EdgeInsets.symmetric(vertical:12),child:Text(error,style:const TextStyle(color:Colors.orangeAccent))),
   const Text('Use gentle arm movements and keep clear of furniture. Switching games starts a new match; camera calibration and TV pairing are retained.',style:TextStyle(fontSize:12,color:Color(0xffb0d9d6)))
  ]))));
 }
}
class SkeletonPainter extends CustomPainter{
 final PoseFrame frame;final bool mirror;
 SkeletonPainter(this.frame,this.mirror);
 @override void paint(Canvas canvas,Size size){
  final p=frame.points;if(p.length<33)return;
  final aspect=frame.width/frame.height,w=size.width/size.height>aspect?size.height*aspect:size.width,h=w/aspect;
  final ox=(size.width-w)/2,oy=(size.height-h)/2;
  Offset pt(int i)=>Offset(ox+(mirror?1-p[i][0]:p[i][0])*w,oy+p[i][1]*h);
  final line=Paint()..color=const Color(0xff76ffd6)..strokeWidth=3..strokeCap=StrokeCap.round;
  final dot=Paint()..color=const Color(0xffffedaa);
  for(final e in [(11,12),(11,13),(13,15),(12,14),(14,16),(11,23),(12,24),(23,24),(23,25),(25,27),(24,26),(26,28)]){if(p[e.$1][3]>.45&&p[e.$2][3]>.45)canvas.drawLine(pt(e.$1),pt(e.$2),line);}
  for(final i in [11,12,13,14,15,16,23,24,25,26,27,28]){if(p[i][3]>.45)canvas.drawCircle(pt(i),3,dot);}
 }
 @override bool shouldRepaint(covariant SkeletonPainter oldDelegate)=>true;
}
