import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {G,STEP,clamp,launchVelocity,predict,sweptString} from './physics.js';
const $=id=>document.getElementById(id);
const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const loader=new GLTFLoader(),scene=new THREE.Scene();
scene.background=new THREE.Color('#82cdd8');scene.fog=new THREE.Fog('#82cdd8',42,100);
const renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.07;
$('view').appendChild(renderer.domElement);
const camera=new THREE.PerspectiveCamera(40,1,.1,180);const courtCam=V(1.4,14.3,-24.7),courtLook=V(0,.55,.5),cameraLook=courtLook.clone();camera.position.copy(courtCam);camera.lookAt(cameraLook);
scene.add(new THREE.HemisphereLight(0xd9f7ff,0xc8ac86,1.8));
const sun=new THREE.DirectionalLight(0xffe2ad,2.3);sun.position.set(-8,15,-5);scene.add(sun);
function resize(){renderer.setSize(innerWidth,innerHeight);camera.aspect=innerWidth/innerHeight;camera.fov=camera.aspect<1.2?57:40;camera.updateProjectionMatrix()}addEventListener('resize',resize);resize();
const state={mode:new URLSearchParams(location.search).get('mode')==='local'?'local':'solo',scores:[0,0],server:0,phase:'ready',rally:0,hits:0,misses:0,bounces:0,owner:0,clock:0,pointDelay:0,shotId:0,winner:null,lastPoint:null,events:[]};
const keys=new Set(),remote=[{x:0,z:0,connected:false,lastId:0},{x:0,z:0,connected:false,lastId:0}];
let nativeLive=false,nativeSocket=null,nativeLast=0,nativeSession='',nativeRetry=0;let testRenderClock=-1;let lobbyState={mode:'solo',phase:'inactive',sources:['phone','phone'],revision:-1},lobbyBusy=false,lobbyError='',lobbyPlayers=[],phonePollAt=0,localStarted=false;let waterMat;let flight=null,cues=[],hostKey='',meta,players=[],ball,shadow,marker,contactRings=[],trail=[],trailNodes=[],sparks=[],cueClock=0,cue=null,lastCueShot=-1,winClock=0,audio=null,soundOn=true,vel=V(),prevBall=V(),radius=.216,shotServe=false,serving=false,accumulator=0,prevTime=0;

const difficulty={easy:{speed:4.3,delay:.20,error:.24},normal:{speed:5.8,delay:.095,error:.10},hard:{speed:7.3,delay:.035,error:.025}};
function settings(){return state.mode==='demo'?{speed:7.3,delay:0,error:0}:difficulty[$('difficulty').value]||difficulty.normal}
function unlockAudio(){if(!soundOn)return;try{audio??=new (window.AudioContext||window.webkitAudioContext)();if(audio.state==='suspended')audio.resume().catch(()=>{})}catch{}}
addEventListener('pointerdown',unlockAudio);addEventListener('keydown',unlockAudio);
function tone(freq,time=.12,volume=.075,type='sine',end=freq*.55,delay=0){
 if(!soundOn||!audio||audio.state!=='running')return;
 const t=audio.currentTime+delay,osc=audio.createOscillator(),gain=audio.createGain();osc.type=type;osc.frequency.setValueAtTime(freq,t);osc.frequency.exponentialRampToValueAtTime(Math.max(40,end),t+time);gain.gain.setValueAtTime(.0001,t);gain.gain.exponentialRampToValueAtTime(volume,t+.007);gain.gain.exponentialRampToValueAtTime(.0001,t+time);osc.connect(gain);gain.connect(audio.destination);osc.start(t);osc.stop(t+time+.01);
}
function sound(kind,power=.6){
 if(kind==='hit'){tone(390+power*220,.095,.055+power*.035,'triangle',150);tone(110,.055,.03,'sine',65)}
 if(kind==='bounce')tone(150,.09,.045,'sine',65);
 if(kind==='point'){tone(520,.14,.045,'triangle',690);tone(710,.16,.045,'triangle',840,.11)}
 if(kind==='win')for(const [i,f] of [523,659,784,1047].entries())tone(f,.24,.045,'triangle',f*.98,i*.13);
 if(kind==='miss')tone(170,.15,.025,'triangle',100);
}
function impact(pos,power){
 for(let i=0;i<9;i++){
  const a=i*Math.PI*2/9,p=pos.clone(),v=V(Math.cos(a),.2+(i%3)*.3,Math.sin(a)).multiplyScalar(1.6+power*2.3);
  const mesh=new THREE.Mesh(new THREE.SphereGeometry(.045+power*.018,6,5),new THREE.MeshBasicMaterial({color:i%2?0xffe5a4:0xffffff,transparent:true,depthWrite:false}));mesh.position.copy(p);scene.add(mesh);sparks.push({mesh,v,life:.25+.10*power,total:.25+.10*power});
 }
}
function clearFX(){for(const s of sparks){scene.remove(s.mesh);s.mesh.geometry.dispose();s.mesh.material.dispose()}sparks=[];trail=[];trailNodes.forEach(n=>n.visible=false);cue=null;flight=null;cues=[];lastCueShot=-1;$('shotcue').hidden=true;contactRings.forEach(r=>r.visible=false)}
function updateFX(dt){if(waterMat)waterMat.uniforms.uTime.value=state.clock;
 for(let i=sparks.length-1;i>=0;i--){const s=sparks[i];s.life-=dt;s.mesh.position.addScaledVector(s.v,dt);s.v.y-=5*dt;s.mesh.material.opacity=Math.max(0,s.life/s.total);if(s.life<=0){scene.remove(s.mesh);s.mesh.geometry.dispose();s.mesh.material.dispose();sparks.splice(i,1)}}
 const active=state.phase==='live'&&!serving;
 if(active){if(!trail.length||trail[0].distanceTo(ball.position)>.12){trail.unshift(ball.position.clone());if(trail.length>trailNodes.length)trail.pop()}}else trail=[];
 trailNodes.forEach((m,i)=>{m.visible=active&&i+1<trail.length;if(m.visible){m.position.copy(trail[i+1]);m.material.opacity=.23*(1-i/trailNodes.length);m.scale.setScalar(1-i/(trailNodes.length+1)*.8)}});
 for(const p of players)if(p.shadow){p.shadow.position.set(p.group.position.x,.088,p.group.position.z);p.shadow.material.opacity=state.phase==='over'?.19:.23}
}
function updateCamera(dt){
 let pos=courtCam,target=courtLook;
 if(state.phase==='over'&&state.winner!==null){
  winClock+=dt;const p=players[state.winner],other=players[1-state.winner],base=p.group.position;
  // Turn toward the winner-facing camera, independently of the on-court orientation.
  const goal=p.i?Math.PI:0; // face net; camera now looks from the front
  pos=base.clone().add(V(5.2,4.0,p.i?-10.6:10.6));target=base.clone().add(V(0,1.95,0));
  p.group.rotation.y=goal;
 }
 const w=1-Math.exp(-dt*(state.phase==='over'?3.1:5.5));camera.position.lerp(pos,w);cameraLook.lerp(target,w);camera.lookAt(cameraLook);
}
// Between hits the ball's flight is deterministic (gravity + a fixed bounce rule), so it is stepped
// once per shot with the simulation's own integrator and the contact point is chosen from it once.
// Only the player's distance and time-to-contact are refreshed afterwards, so the ring stays put.
function buildFlight(){
 const samples=[],q=ball.position.clone(),w=vel.clone();let bounces=state.bounces;
 for(let i=1;i*STEP<=1.75;i++){
  q.addScaledVector(w,STEP);q.y-=.5*G*STEP*STEP;w.y-=G*STEP;
  if(q.y<=radius&&w.y<0){if(++bounces>=2)break;q.y=radius;w.y=-w.y*.76;w.x*=.91;w.z*=.91} // second bounce ends the point
  samples.push({at:state.clock+i*STEP,x:q.x,y:q.y,z:q.z,bounces});
 }
 flight={shotId:state.shotId,samples};
}
// Up to MAX_CUES contact options are offered per shot: the best spot (closest to stroke height) of each
// window where the ball passes through hitting height, per stroke, kept at least CUE_SPACING apart.
// Options are fixed for the flight; only which one is highlighted (the nearest) changes as the player moves.
const MAX_CUES=3,CUE_SPACING=1,CUE_SWITCH_MARGIN=.3;
const contactTime=o=>meta[players[0].label].contacts[o.kind].time_s;
function buildCues(p){
 const opts=[];
 for(const kind of ['forehand','backhand']){
  const c=meta[p.label].contacts[kind],off=hitOffset(p,kind);
  let run=null;
  for(const s of flight.samples){
   const t=s.at-state.clock,target=V(s.x-off.x,0,s.z-off.z),height=Math.abs(s.y-off.y);
   const ok=t>=.18&&!(shotServe&&s.bounces===0) // a serve must bounce before it can be returned
    &&s.z<=-1.4&&s.z>=-9.5&&Math.abs(s.x)<=5.1&&t-c.time_s>=-.065&&height<=.34
    &&Math.abs(target.x)<=4.65&&target.z>=-8.35&&target.z<=-1.65;
   if(!ok){if(run)opts.push(run);run=null;continue}
   if(!run||height<run.height)run={kind,target,contactAt:s.at,height};
  }
  if(run)opts.push(run);
 }
 const pos=p.group.position;
 for(const o of opts){const dist=o.target.distanceTo(pos),delta=Math.max(o.contactAt-state.clock-contactTime(o),0);o.rank=o.height*5+dist*.19+delta*.13+Math.max(0,dist-6.1*delta)*.7}
 opts.sort((a,b)=>a.rank-b.rank);
 cues=[];
 for(const o of opts){if(cues.length>=MAX_CUES)break;if(cues.every(q=>q.target.distanceTo(o.target)>=CUE_SPACING))cues.push(o)}
}
function updateCue(dt){
 cueClock+=dt;if(cueClock<.055)return;cueClock=0;
 const hide=()=>{$('shotcue').hidden=true;contactRings.forEach(r=>r.visible=false);cue=null};
 if(state.phase!=='live'||serving||state.mode!=='solo'||state.owner===0||players[0].strike||players[0].pending){hide();return}
 const p=players[0];
 if(!flight||flight.shotId!==state.shotId){buildFlight();buildCues(p);cue=null}
 // Drop options whose moment has passed; if none are left, offer the later contacts on the same flight.
 cues=cues.filter(o=>o.contactAt-state.clock-contactTime(o)>=-.065);
 if(!cues.length)buildCues(p);
 if(!cues.length){hide();return}
 for(const o of cues){o.delta=o.contactAt-state.clock-contactTime(o);o.dist=o.target.distanceTo(p.group.position);o.at=state.clock}
 // Highlight the nearest option; only switch when another is clearly nearer, so it does not flicker.
 let near=cues.reduce((a,b)=>b.dist<a.dist?b:a);
 if(cue&&cues.includes(cue)&&near!==cue&&near.dist>cue.dist-CUE_SWITCH_MARGIN)near=cue;
 cue=near;
 const go=cue.dist<.60&&cue.delta<.105;
 contactRings.forEach((r,i)=>{
  const o=cues[i];r.visible=!!o;if(!o)return;
  const active=o===cue;
  r.position.set(o.target.x,.095,o.target.z);r.scale.setScalar(active?1:.78);
  r.material.color.set(active&&go?0xc9ff8c:0x70eee3);r.material.opacity=active?.9:.28;
 });
 $('shotcue').hidden=false;$('shotcue').classList.toggle('go',go);
 $('cueLabel').textContent=go?'SWING NOW':cue.dist>.60?'MOVE TO RING':'GET READY';
 $('cueDetail').textContent=go?(cue.kind==='forehand'?'Forehand · J or swoosh':'Backhand · K or swoosh'):'Go to the bright ring · the nearest ring is your shot';
 $('cuefill').style.width=(100*clamp(1-cue.delta/.75,0,1))+'%';
}

const report=(type,data={})=>{state.events.push({type,t:Number(state.clock.toFixed(3)),...data});if(state.events.length>100)state.events.shift()};
function msg(t){$('message').textContent=t}
function lobbyRender(){
 const show=state.mode==='local'&&(!localStarted||lobbyState.phase==='paused'||lobbyState.phase==='waiting');
 $('lobby').hidden=!show;
 if(!show)return;
 const paused=lobbyState.phase==='paused'&&localStarted;
 $('lobbyTitle').textContent=paused?'Match paused':'Ready to rally?';
 $('lobbySubtitle').textContent=paused?'Reconnect and ready the missing controller. Your score and rally are preserved.':'Connect two controllers, choose your input and get ready.';
 for(let i=0;i<2;i++){
 const r=lobbyPlayers[i]||{},source=lobbyState.sources[i]||'phone',sel=$('source'+i),st=$('lobbyStatus'+i);
 sel.value=source;sel.disabled=lobbyBusy||!hostKey;
 const ready=source==='keyboard'||r.phoneReady&&r.connected&&(r.control==='touch'||r.calibrated);
 st.textContent=ready?'Ready':!r.connected?'Offline':['motion','camera'].includes(r.control)&&!r.calibrated?'Calibrate':'Connected';
 st.classList.toggle('is-ready',!!ready);
 $('lobbyDetail'+i).textContent=source==='keyboard'?(i===0?'WASD / arrows · F/G/H':'IJKL · U/O/P'):!r.connected?'Waiting for phone pairing':['motion','camera'].includes(r.control)&&!r.calibrated?(r.control==='camera'?'Stand in the camera frame and calibrate':'Hold your phone neutral and calibrate'):ready?(r.control==='camera'?'Camera calibrated · ready':r.control==='motion'?'Motion calibrated · ready':'Touch controls · ready'):'Tap Ready on the phone';
 }
 $('lobbyStart').textContent=paused?'Resume match':'Start match';
 $('lobbyStart').disabled=lobbyBusy||!hostKey||!lobbyState.canStart;
 $('lobbyHint').textContent=lobbyError||(!hostKey?'Connecting to the host…':lobbyState.canStart?'Both players ready. Let’s play!':'Waiting for both players');
}
function consumeLobby(data){
 if(!data.lobby)return;
 if(data.lobby.revision<lobbyState.revision)return;
 lobbyState=data.lobby;lobbyPlayers=data.players||lobbyPlayers;
 if(state.mode==='local'&&lobbyState.phase==='paused'){keys.clear();for(const r of remote){r.x=r.z=0}}
 lobbyRender();
}
async function lobbyCommand(action,extra={}){
 if(!hostKey||lobbyBusy)return false;
 lobbyBusy=true;$('mode').disabled=true;lobbyError='';lobbyRender();
 try{
 const r=await fetch('/api/lobby',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+hostKey},body:JSON.stringify({action,...extra})});const b=await r.json();
 if(!r.ok)throw Error(b.error||'Lobby request failed');
 if(action==='start'||action==='open'||action==='leave')for(const r of remote){r.lastId=Math.max(r.lastId,b.sequence||0);r.x=r.z=0}
 consumeLobby(b);return true;
 }catch(e){lobbyError=e.message;return false}finally{lobbyBusy=false;$('mode').disabled=false;lobbyRender()}
}
async function openLobby(){
 localStarted=false;keys.clear();$('winner').hidden=true;$('intro').hidden=true;
 lobbyState={...lobbyState,mode:'local',phase:'waiting',sources:['phone','phone'],canStart:false};lobbyRender();
 if(hostKey)await lobbyCommand('open');
}
function localBlocked(){return state.mode==='local'&&(!localStarted||lobbyState.phase!=='active'||lobbyBusy)}
async function chooseMode(mode){
 if(lobbyBusy)return;
 state.mode=mode;$('mode').value=mode;
 if(mode==='local'){await openLobby()}
 else{localStarted=false;$('lobby').hidden=true;if(hostKey)await lobbyCommand('leave',{mode});if(players.length===2)resetMatch()}
}
for(let i=0;i<2;i++)$('source'+i).onchange=()=>lobbyCommand('source',{index:i,source:$('source'+i).value});
$('lobbyBack').onclick=()=>chooseMode('solo');
$('lobbyStart').onclick=async()=>{
 if(state.mode!=='local'||!lobbyState.canStart)return;
 const resume=localStarted&&lobbyState.phase==='paused';
 if(await lobbyCommand('start')){localStarted=true;keys.clear();if(!resume)resetMatch();lobbyRender();document.activeElement?.blur()}
};
function scoreUI(){$('controls').textContent='Side-step to move · Swing to hit';$('score1').textContent=state.scores[0];$('score2').textContent=state.scores[1];$('p2name').textContent=state.mode==='local'?'PLAYER 2':state.mode==='demo'?'CPU 2':'CPU';$('p1name').textContent=state.mode==='demo'?'CPU 1':'PLAYER 1';$('rally').textContent='Rally '+state.rally}
function ai(i){return state.mode==='demo'||(i===1&&state.mode==='solo')}
function clip(p,name,fade=.12,one=false){
 if(p.active===name&&!one)return;
 const old=p.actions[p.active],next=p.actions[name];if(!next)return;
 next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1);next.enabled=true;
 next.setLoop(one?THREE.LoopOnce:THREE.LoopRepeat,one?1:Infinity);next.clampWhenFinished=one;
 if(old&&old!==next){if(p.active?.startsWith('run_')&&name.startsWith('run_'))next.time=old.time%next.getClip().duration;old.crossFadeTo(next,fade,false)}next.play();p.active=name;
}
function orient(p,local){return local.clone().multiplyScalar(p.scale).applyAxisAngle(V(0,1,0),p.group.rotation.y)}
function hitOffset(p,kind,center=true){const c=meta[p.label].contacts[kind];return orient(p,V(...(center?c.ball_center_gltf_local:c.sweet_spot_gltf_local)))}
function resetPlayer(p){p.group.rotation.y=p.i?Math.PI:0;p.group.position.set(p.i? .65:-.65,0,p.i?7.2:-7.2);p.strike=null;p.pending=null;p.assist=null;p.plan=null;p.planId=-1;p.aim=0;p.readyTime=0;clip(p,'idle',.08)}
function resetMatch(){const intro=$('intro');intro.hidden=true;if(!new URLSearchParams(location.search).has('test')){void intro.offsetWidth;intro.hidden=false}state.scores=[0,0];state.server=0;state.winner=null;state.events=[];state.hits=0;state.misses=0;state.shotId=0;state.lastPoint=null;ready()}
function ready(){ball.visible=true;shadow.visible=true;clearFX();winClock=0;$('winner').hidden=true;players.forEach(resetPlayer);state.phase='ready';state.rally=0;state.bounces=0;state.owner=state.server;serving=false;shotServe=false;state.pointDelay=0;vel.set(0,0,0);const p=players[state.server];ball.position.copy(p.group.position).add(V(0,1.05,p.i?-.65:.65));msg((ai(state.server)?'CPU':('Player '+(state.server+1)))+' to serve · '+(ai(state.server)?'Preparing serve':(state.mode==='local'?(state.server===0?'Press H or tap Serve':'Press P or tap Serve'):'Press L or tap Serve')));scoreUI()}
function award(i,why){if(state.phase==='point'||state.phase==='over')return;state.scores[i]++;state.lastPoint={winner:i,reason:why};report('point',{winner:i,reason:why,rally:state.rally});state.server=1-state.server;state.pointDelay=1.8;vel.set(0,0,0);if(state.scores[i]>=7){state.phase='over';state.winner=i;if(state.mode==='local'&&localStarted)lobbyCommand('finish');ball.visible=false;shadow.visible=false;msg('Match complete');$('winner').hidden=false;$('winnerText').textContent=(state.mode==='demo'?'CPU '+(i+1):ai(i)?'CPU':('Player '+(i+1)))+' wins!';$('winnerScore').textContent=state.scores.join(' — ');sound('win');clip(players[i],'victory',.12,true);clip(players[1-i],'defeat',.12,true)}else{state.phase='point';sound('point');msg('Point · '+why+' · Player '+(i+1))}scoreUI()}
// Phone players (camera or touch) cannot position a racket to the centimetre or time a swing to
// ±85 ms through input latency. When a feasible contact (the cue ring) is within reach, the swing
// steers the player onto it and is timed so the contact frame meets the ball; early swings are held.
const ASSIST_REACH=1.9,ASSIST_MAX_WAIT=.9,ASSIST_SPEED=13;
function stroke(p,kind,power=.65,cameraInput=false){
 if(!nativeLive)return false;
 if(localBlocked()||p.strike||p.pending||state.phase==='point'||state.phase==='over')return false;
 if(state.phase==='ready'){
  if(p.i!==state.server||!['serve','auto'].includes(kind))return false;kind='serve';
 }else if(kind==='serve'||serving||p.i===state.owner)return false;
 const assist=cameraInput&&p.i===0&&state.mode==='solo'&&kind!=='serve'&&cue&&cue.dist<ASSIST_REACH?cue:null;
 if(assist)kind=assist.kind;
 else if(kind==='auto'){if(p.i===0&&cue&&state.mode==='solo'&&cue.dist<1.2)kind=cue.kind;else{const q=predict(ball.position,vel,cameraInput?.12:.29,radius);const local=(q.x-p.group.position.x)*(p.i?-1:1);kind=local<0?'forehand':'backhand'}}
 if(!['forehand','backhand','serve'].includes(kind))return false;
 power=clamp(power,.15,1);
 if(assist){
  const contact=meta[p.label].contacts[kind].time_s;
  const until=assist.contactAt-contact-state.clock; // seconds until the swing must start for contact to meet the ball
  p.assist=assist.target.clone();p.plan=null;
  if(until>.02&&until<=ASSIST_MAX_WAIT){p.pending={kind,power,at:state.clock+until};report('stroke-queued',{player:p.i,kind,wait:Number(until.toFixed(3))});return true}
  return begin(p,kind,power,clamp(-until,0,contact-.03),true);
 }
 // Camera gestures are detected mid-swing, so start the animation partway through the
 // wind-up. Serves skip less so the toss (timed to the remaining contact time) stays natural.
 let skip=0;
 if(cameraInput){const contact=meta[p.label].contacts[kind].time_s;skip=kind==='serve'?Math.min(.24,contact*.35):Math.min(.2,contact*.6)}
 return begin(p,kind,power,skip,cameraInput);
}
function begin(p,kind,power,skip,cameraInput){
 p.strike={kind,t:0,power,hit:false};p.plan=null;
 clip(p,kind,cameraInput?.035:.065,true);if(skip>0){p.strike.t=skip;p.actions[kind].time=skip}report('stroke',{player:p.i,kind,power});
 if(kind==='serve'){
  $('intro').hidden=true;state.phase='live';serving=true;shotServe=true;state.owner=p.i;state.bounces=0;
  const c=meta[p.label].contacts.serve,t=c.time_s-skip;
  const target=p.group.position.clone().add(hitOffset(p,'serve'));
  ball.position.set(target.x,1.02,target.z);
  const initial=launchVelocity(ball.position,target,t);
  vel.set(initial.x,initial.y,initial.z);
  msg('Serve · '+(p.i+1));
 }
 return true;
}
function doHit(p){
 const k=p.strike.kind;const wasServe=k==='serve';p.strike.hit=true;serving=false;state.owner=p.i;state.bounces=0;state.rally++;state.hits++;state.shotId++;state.lastHitAt=state.clock;shotServe=wasServe;
 const sign=p.i?-1:1;const power=p.strike.power;
 const tx=wasServe?(p.group.position.x<0?1.65:-1.65):clamp(-p.group.position.x*.35+(p.aim||0)*(p.i?-1:1)*2.6,-3.65,3.65);
 const tz=sign*(wasServe?3.5:5.7+power*1.1);
 const t=wasServe?1.05:1.42-.38*power;
 const q=launchVelocity(ball.position,V(tx,radius,tz),t);
 vel.set(q.x,q.y,q.z);
 // Raise the arc only when the planned trajectory would otherwise clip the net.
 const nt=-ball.position.z/vel.z;
 if(nt>0&&nt<t){const h=ball.position.y+vel.y*nt-.5*G*nt*nt;if(h<1.27+radius+.1)vel.y+=(1.27+radius+.1-h)/nt}
 sound('hit',power);impact(ball.position,power);report('hit',{player:p.i,kind:k,timing:p.strike.t,power,position:ball.position.toArray()});
 msg(wasServe?'Serve in play':'Rally · '+state.rally);scoreUI();
}
function remotePoll(){if(!hostKey)return;fetch('/api/state',{headers:{Authorization:'Bearer '+hostKey},cache:'no-store'}).then(r=>{if(!r.ok)throw Error('Host disconnected');return r.json()}).then(s=>{
 if(s.lobby&&s.lobby.revision<lobbyState.revision)return;
 consumeLobby(s);phonePollAt=performance.now();
 s.players.forEach((x,i)=>{const r=remote[i];r.connected=x.connected;r.control=x.control;r.calibrated=x.calibrated;r.positionMode=x.positionMode;r.tracked=x.tracked;r.depthEnabled=x.depthEnabled;r.x=x.x;r.z=x.z;
 for(const e of x.events){if(e.id>r.lastId){r.lastId=e.id;if(!ai(i)&&!localBlocked()&&(state.mode!=='local'||lobbyState.sources[i]==='phone')&&(!e.camera||Date.now()-(e.receivedAt||Date.now())<320))stroke(players[i],e.stroke,e.power,e.camera===true)}}});
 $('connections').textContent=remote.map((r,i)=>'P'+(i+1)+' · '+(!r.connected?'offline':r.control==='camera'?(r.calibrated?'camera calibrated · X '+Number(r.x||0).toFixed(2)+' Z '+Number(r.z||0).toFixed(2):'camera · calibrating'):r.control||'connected')).join(' / ');
 }).catch(()=>{remote.forEach(r=>{r.connected=false;r.x=r.z=0});if(state.mode==='local'&&localStarted&&lobbyState.phase==='active'){lobbyState={...lobbyState,phase:'paused',canStart:false};lobbyError='Host connection interrupted';lobbyRender()}}).finally(()=>setTimeout(remotePoll,25))}
function keyboard(p){const r=remote[p.i];if(state.mode==='local'&&lobbyState.sources[p.i]==='phone')return r.connected?{x:-r.x,z:r.z}:{x:0,z:0};if(state.mode!=='local'&&r.connected)return {x:-r.x,z:r.z};let x=0,z=0;if(p.i===0){x=Number(keys.has('d')||keys.has('arrowright'))-Number(keys.has('a')||keys.has('arrowleft'));z=Number(keys.has('w')||keys.has('arrowup'))-Number(keys.has('s')||keys.has('arrowdown'))}else{x=Number(keys.has('l'))-Number(keys.has('j'));z=Number(keys.has('i'))-Number(keys.has('k'))}return{x:-x,z}}
function aiSpeed(p){return settings().speed}
function aiPlan(p){
 if(state.phase!=='live'||serving||state.owner===p.i){p.plan=null;return}
 if(p.planId===state.shotId)return;if(state.clock-(state.lastHitAt||0)<settings().delay)return;
 const sign=p.i?-1:1;let best=null;
 for(let t=.36;t<=2.15;t+=.035){
  const q=predict(ball.position,vel,t,radius);
  if(shotServe&&state.bounces===0&&q.bounces===0)continue;
  if(q.z*sign>-1.5||Math.abs(q.x)>4.9||Math.abs(q.z)>9.6)continue;
  for(const kind of ['forehand','backhand']){
   const c=meta[p.label].contacts[kind],off=hitOffset(p,kind),target=V(q.x-off.x,0,q.z-off.z);
   if(Math.abs(target.x)>4.65||target.z*sign>-1.65||Math.abs(target.z)>8.35||t<c.time_s+.04)continue;
   const dist=p.group.position.distanceTo(target),available=t-c.time_s;
   const height=Math.abs(q.y-off.y);
   if(height>.32||dist>aiSpeed(p)*available+.18)continue;
   const cost=height*6+dist*.09+t*.18;
   if(!best||cost<best.cost)best={target,kind,when:state.clock+available,cost};
  }
 }
 if(best){const error=settings().error;best.target.x=clamp(best.target.x+error*Math.sin(state.shotId*2.37+p.i),-4.65,4.65);p.plan=best;p.planId=state.shotId}
}
function aiInput(p,dt){
 if(state.phase==='ready'&&p.i===state.server){p.readyTime=(p.readyTime||0)+dt;if(p.readyTime>.7){p.readyTime=0;stroke(p,'serve',.55)}return{x:0,z:0}}
 p.readyTime=0;
 aiPlan(p);
 if(p.plan){
  const d=p.plan.target.clone().sub(p.group.position);
  if(state.clock>=p.plan.when){const k=p.plan.kind;p.plan=null;p.aim=Math.sin((state.shotId+1)*1.7)*.8;stroke(p,k,.45+.35*(.5+.5*Math.sin(state.shotId*1.9)));return{x:0,z:0}}
  const n=clamp(d.length()/(aiSpeed(p)*dt),0,1);d.normalize().multiplyScalar(n);return{x:d.x*(p.i?-1:1),z:d.z*(p.i?-1:1)};
 }
 const target=V(0,0,p.i?6.1:-6.1),d=target.sub(p.group.position);if(d.length()<.18)return{x:0,z:0};d.normalize();return{x:d.x*(p.i?-1:1)*.65,z:d.z*(p.i?-1:1)*.65}
}
function steer(p,dt){
 const d=p.assist.clone().sub(p.group.position);d.y=0;const L=d.length();if(L<.004)return;
 p.group.position.addScaledVector(d,Math.min(L,ASSIST_SPEED*dt)/L);
 if(p.pending&&L>.08){const sign=p.i?-1:1;clip(p,Math.abs(d.x)>Math.abs(d.z)?(d.x*sign>0?'run_left':'run_right'):(d.z*sign>0?'run_forward':'run_backward'),.06)}
}
function move(p,dt){
 if(state.phase==='point'||state.phase==='over')return;
 const input=ai(p.i)?aiInput(p,dt):keyboard(p);
 if(p.assist)steer(p,dt);
 if(p.pending){if(state.clock>=p.pending.at){const q=p.pending;p.pending=null;begin(p,q.kind,q.power,0,true)}return}
 if(p.strike){p.strike.t+=dt;const dur=meta[p.label].contacts[p.strike.kind].duration_s;if(p.strike.t>=dur){const old=p.strike;if(!old.hit){state.misses++;sound('miss');report('miss',{player:p.i,kind:old.kind});if(old.kind==='serve'&&serving){serving=false;award(1-p.i,'Missed serve')}}p.strike=null;p.assist=null;clip(p,'idle',.12)}return}
 let x=input.x,z=input.z;
 const remotePlayer=remote[p.i],cameraPosition=!ai(p.i)&&remotePlayer.connected&&remotePlayer.control==='camera'&&remotePlayer.positionMode&&(state.mode!=='local'||lobbyState.sources[p.i]==='phone');
 if(cameraPosition){
  if(!remotePlayer.calibrated||!remotePlayer.tracked){clip(p,'idle',.06);return}
  const sign=p.i?-1:1,center=p.i?.65:-.65;
  const targetX=clamp(center-remotePlayer.x*4.1*sign,-4.65,4.65);
  const targetZ=remotePlayer.depthEnabled?sign*clamp(-7.2+remotePlayer.z*4.8,-8.35,-1.65):p.group.position.z;
  const dx=targetX-p.group.position.x,dz=targetZ-p.group.position.z,dist=Math.hypot(dx,dz);
  if(dist<.075){clip(p,'idle',.06);return}
  const speed=Math.min(24,dist/dt);p.group.position.x+=dx/dist*speed*dt;p.group.position.z+=dz/dist*speed*dt;
  if(Math.abs(dx)>.10)p.aim=Math.sign(dx)*sign;
  clip(p,Math.abs(dx)>Math.abs(dz)?(dx*sign>0?'run_left':'run_right'):(dz*sign>0?'run_forward':'run_backward'),.06);return
 }
 const n=Math.hypot(x,z);if(n>1){x/=n;z/=n}if(n>.12)p.aim=x;
 if(n>.12){const sign=p.i?-1:1;const speed=ai(p.i)?aiSpeed(p):6.1;p.group.position.x=clamp(p.group.position.x+x*speed*dt*sign,-4.65,4.65);p.group.position.z=sign*clamp(p.group.position.z*sign+z*speed*dt,-8.35,-1.65);clip(p,Math.abs(x)>Math.abs(z)?(x>0?'run_left':'run_right'):(z>0?'run_forward':'run_backward'))}
 else clip(p,'idle');
}
function step(dt){
 if(!nativeLive)return;
 if(state.mode==='local'&&(!localStarted||(state.phase!=='over'&&localBlocked())))return;
 state.clock+=dt;if(state.phase==='point'){state.pointDelay-=dt;if(state.pointDelay<=0)ready()}
 for(const p of players){p.prevInverse.copy(p.racket.matrixWorld).invert();move(p,dt);p.mixer.update(dt)}
 scene.updateMatrixWorld(true);
 if(state.phase==='live'){
  prevBall.copy(ball.position);ball.position.addScaledVector(vel,dt);ball.position.y-=.5*G*dt*dt;vel.y-=G*dt;
  for(const p of players){
   const s=p.strike;if(!s||s.hit||(!serving&&p.i===state.owner)||(serving&&s.kind!=='serve'))continue;
   const c=meta[p.label].contacts[s.kind];
   if(Math.abs(s.t-c.time_s)>.085||(!serving&&shotServe&&state.bounces===0))continue;
   const inv=p.racket.matrixWorld.clone().invert(),a=prevBall.clone().applyMatrix4(p.prevInverse),b=ball.position.clone().applyMatrix4(inv);
   // Racket local glTF axes are X, Z, -Y relative to Blender mesh coordinates.
   const cv=v=>({x:v.x,y:-v.z,z:v.y});
   const localR=radius/p.racket.getWorldScale(V()).x;
   const t=sweptString(cv(a),cv(b),localR);
   if(t!==null){ball.position.copy(prevBall).lerp(ball.position,t);doHit(p);break}
  }
  if(state.phase==='live'&&!serving){
   if(prevBall.z*ball.position.z<0){const t=-prevBall.z/(ball.position.z-prevBall.z),y=THREE.MathUtils.lerp(prevBall.y,ball.position.y,t);if(y<1.27+radius)award(1-state.owner,'Net')}
   if(ball.position.y<=radius&&vel.y<0&&state.phase==='live'){
    ball.position.y=radius;const opponentSide=ball.position.z*(state.owner===0?1:-1)>0;
    const valid=opponentSide&&Math.abs(ball.position.x)<=4.365&&Math.abs(ball.position.z)<=7.8&&(!shotServe||state.bounces>0||Math.abs(ball.position.z)<=4.5);
    if(!valid&&state.bounces===0)award(1-state.owner,'Out');
    else if(state.bounces>=1)award(state.owner,'Double bounce');
    else{state.bounces++;sound('bounce');vel.y=-vel.y*.76;vel.x*=.91;vel.z*=.91;report('bounce',{position:ball.position.toArray()})}
   }
   if(state.phase==='live'&&(Math.abs(ball.position.x)>13||Math.abs(ball.position.z)>15||ball.position.y<-1))award(state.bounces?state.owner:1-state.owner,'Ball out of reach');
  }
 }
 if(state.phase==='ready'){const p=players[state.server];ball.position.copy(p.group.position).add(V(0,1.05,p.i?-.65:.65))}
 if(marker){marker.visible=state.phase==='live'&&!serving&&state.bounces===0; if(marker.visible){const t=(vel.y+Math.sqrt(Math.max(0,vel.y*vel.y+2*G*(ball.position.y-radius))))/G;marker.position.set(ball.position.x+vel.x*t,.086,ball.position.z+vel.z*t)}}
 shadow.position.set(ball.position.x,.09,ball.position.z);shadow.scale.setScalar(1+ball.position.y*.13);shadow.material.opacity=clamp(.27-ball.position.y*.025,.06,.27);updateFX(dt);updateCue(dt);updateCamera(dt);
}
function tick(ms){requestAnimationFrame(tick);if(!players.length||players.length!==2)return;if(new URLSearchParams(location.search).has('test')){if(state.clock!==testRenderClock){renderer.render(scene,camera);testRenderClock=state.clock}return}const delta=prevTime?Math.min((ms-prevTime)/1000,.075):0;prevTime=ms;accumulator+=delta;while(accumulator>=STEP){step(STEP);accumulator-=STEP}renderer.render(scene,camera)}
function key(e,down){if(down&&['SELECT','INPUT','BUTTON'].includes(e.target?.tagName)&&e.key!=='Escape')return;const k=e.key.toLowerCase();if([' ','arrowleft','arrowright','arrowup','arrowdown'].includes(k))e.preventDefault();if(down){keys.add(k);if(e.repeat||!players.length||localBlocked())return;const map={j:'forehand',k:'backhand',l:'serve',' ':'auto'};if(map[k]&&state.mode!=='demo'&&state.mode!=='local')stroke(players[0],map[k],.65);if(state.mode==='local'){const a={f:'forehand',g:'backhand',h:'serve',' ':'auto',u:'forehand',o:'backhand',p:'serve'};if(lobbyState.sources[0]==='keyboard'&&['f','g','h'].includes(k))stroke(players[0],a[k],.65);if(lobbyState.sources[1]==='keyboard'&&['u','o','p'].includes(k))stroke(players[1],a[k],.65)}}else keys.delete(k)}
addEventListener('keydown',e=>key(e,true));addEventListener('keyup',e=>key(e,false));addEventListener('blur',()=>keys.clear());
$('sound').onclick=()=>{soundOn=!soundOn;$('sound').textContent=soundOn?'Sound on':'Sound off';if(soundOn)unlockAudio()};$('again').onclick=()=>state.mode==='local'?openLobby():resetMatch();$('difficulty').onchange=()=>{if(players.length===2&&state.mode==='solo')resetMatch()};$('mode').onchange=()=>chooseMode($('mode').value);$('reset').onclick=()=>players.length===2&&(state.mode==='local'?openLobby():resetMatch());
function nativeState(live,message){
 nativeLive=live;const el=$('nativeStatus');el.textContent=message;el.classList.toggle('native-live',live);
}
function connectNativeDisplay(){
 $('nativePair').hidden=true;
 addEventListener('message',e=>{
  if(e.source!==parent||e.origin!==location.origin||e.data?.channel!=='motion-games')return;
  const d=e.data.packet;
  if(d?.type==='restart'){if(players.length===2)state.mode==='local'?openLobby():resetMatch();return}
  if(d?.type!=='motion')return;
  const r=remote[0];r.connected=true;r.control='camera';r.positionMode=true;r.calibrated=d.calibrated===true;r.tracked=d.tracked===true;r.depthEnabled=typeof d.z==='number';r.x=Number(d.x)||0;r.z=r.depthEnabled?d.z:0;
  nativeState(r.tracked&&r.calibrated,r.calibrated?(r.tracked?'LIVE · Camera controls':'Tracking lost · return to frame'):'Calibrate on phone');
  if(nativeLive&&d.shot&&d.shot.id>r.lastId){r.lastId=d.shot.id;stroke(players[0],d.shot.stroke,Number(d.shot.power)||.65,true)}
  $('connections').textContent='P1 · native camera · X '+r.x.toFixed(2);
 });
 parent.postMessage({channel:'motion-games',type:'ready',game:'tennis'},location.origin);
}
async function init(){
 meta=await fetch('./assets/animation-contact.json').then(r=>r.json());const loaded=await Promise.all(['court','player-1','player-2','ball'].map(n=>loader.loadAsync('./assets/'+n+'.glb')));
 scene.add(loaded[0].scene);
 // Stylised water uses a cheap world-space shader rather than high-cost realtime reflections.
 waterMat=new THREE.ShaderMaterial({uniforms:{uTime:{value:0},deep:{value:new THREE.Color('#3ba8bb')},light:{value:new THREE.Color('#91d9d5')}},vertexShader:`varying vec3 vWorld;void main(){vWorld=(modelMatrix*vec4(position,1.0)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.0);}`,fragmentShader:`varying vec3 vWorld;uniform float uTime;uniform vec3 deep;uniform vec3 light;void main(){vec2 p=vWorld.xz;float slow=sin(p.x*.37+p.y*.23+uTime*.26);float w=sin(p.y*1.65+sin(p.x*.82+uTime*.35)*1.1+uTime*.6);float w2=sin(p.x*.63-p.y*.9+uTime*.28);float ripple=smoothstep(.90,.995,w)*(.35+.35*w2);float variation=.27+.12*slow+.07*w2;vec3 col=mix(deep,light,clamp(variation+ripple*.22,0.,1.));gl_FragColor=vec4(col,1.);#include <colorspace_fragment>
 }`.replace(';#include',';\n#include')});
 loaded[0].scene.traverse(o=>{if(o.isMesh&&/MOD_Water|Ocean.horizon/i.test(o.userData.name||o.name))o.material=waterMat});
 
 for(let i=0;i<2;i++){
  const model=loaded[i+1],label='player-'+(i+1),group=new THREE.Group();group.scale.setScalar(.85);group.rotation.y=i?Math.PI:0;group.add(model.scene);scene.add(group);const mixer=new THREE.AnimationMixer(model.scene);const actions=Object.fromEntries(model.animations.map(a=>[a.name,mixer.clipAction(a)]));let racket;model.scene.traverse(o=>{if((o.userData.name||o.name).endsWith('racket'))racket=o});if(!racket)throw Error('Missing racket node');
  const footShadow=new THREE.Mesh(new THREE.CircleGeometry(.86,32),new THREE.MeshBasicMaterial({color:0x293437,transparent:true,opacity:.23,depthWrite:false}));footShadow.rotation.x=-Math.PI/2;footShadow.scale.set(1,.72,1);scene.add(footShadow);players.push({i,label,group,mixer,actions,racket,shadow:footShadow,scale:.85,active:null,strike:null,prevInverse:new THREE.Matrix4(),planId:-1});clip(players[i],'idle',0);
 }
 ball=loaded[3].scene;ball.scale.setScalar(.85);radius=meta.runtime_contract.ball_radius*.85;scene.add(ball);
 shadow=new THREE.Mesh(new THREE.CircleGeometry(.23,24),new THREE.MeshBasicMaterial({color:0x20323a,transparent:true,opacity:.24,depthWrite:false}));shadow.rotation.x=-Math.PI/2;scene.add(shadow);
 marker=new THREE.Mesh(new THREE.RingGeometry(.32,.42,32),new THREE.MeshBasicMaterial({color:0xfff1a6,transparent:true,opacity:.8,side:THREE.DoubleSide,depthWrite:false}));marker.rotation.x=-Math.PI/2;marker.visible=false;scene.add(marker);
 {const g=new THREE.RingGeometry(.76,.83,48);contactRings=Array.from({length:MAX_CUES},()=>{const r=new THREE.Mesh(g,new THREE.MeshBasicMaterial({color:0x70eee3,transparent:true,opacity:.88,side:THREE.DoubleSide,depthWrite:false}));r.rotation.x=-Math.PI/2;r.visible=false;scene.add(r);return r})}
 for(let i=0;i<9;i++){const dot=new THREE.Mesh(new THREE.SphereGeometry(.10,8,6),new THREE.MeshBasicMaterial({color:0xfff2af,transparent:true,opacity:.18,depthWrite:false}));dot.visible=false;trailNodes.push(dot);scene.add(dot)}
 $('mode').value=state.mode;resetMatch();if(state.mode==='local')openLobby();scene.updateMatrixWorld(true);requestAnimationFrame(tick);
 $('mode').innerHTML='<option value="solo">Solo vs CPU</option>';state.mode='solo';$('mode').value='solo';$('paircode').textContent='Phone-hosted game';$('pairurl').textContent='Native motion controller';$('controls').textContent='Side-step to move · Swing to hit';$('connections').textContent='Pair your phone';connectNativeDisplay();

 const snapshot=()=>({mode:state.mode,phase:state.phase,score:[...state.scores],hits:state.hits,misses:state.misses,rally:state.rally,players:players.map(p=>({pos:p.group.position.toArray(),clip:p.active,strike:p.strike?.kind,plan:p.plan?.kind})),ball:ball.position.toArray(),events:state.events.slice(-15),remote:remote.map(r=>({connected:r.connected,control:r.control,calibrated:r.calibrated,tracked:r.tracked,positionMode:r.positionMode,x:r.x,z:r.z})),cue:cue?{kind:cue.kind,target:cue.target.toArray(),delta:cue.delta,dist:cue.dist}:null,lobby:{...lobbyState,localStarted,blocked:localBlocked()}});window.tennis=new URLSearchParams(location.search).has('test')?{state,players,ball,vel,stroke,step,resetMatch,ready,award,meta,renderer,camera,setMode:m=>chooseMode(m),snapshot}:{snapshot};
}
init().catch(e=>{console.error(e);$('error').style.display='block';$('error').textContent=e.message;msg('Unable to load game')});
