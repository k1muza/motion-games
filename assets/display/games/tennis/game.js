import {gameAudio} from '../../audio.js';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {G,STEP,clamp,launchVelocity,predict,sweptString} from './physics.js';
import {WINDOWS,DISPLAY_LAG,FAMILY,intentTime,judge,ballAt,planContact,strokeTiming,familyShot,CPU,cpuMistake,cpuShot,rng,approach,updateLag,reachableAfter} from './assist.js';
const $=id=>document.getElementById(id);
const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const loader=new GLTFLoader(),scene=new THREE.Scene();
scene.background=new THREE.Color('#82cdd8');scene.fog=new THREE.Fog('#82cdd8',42,100);
const renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.07;
$('view').appendChild(renderer.domElement);
const params=new URLSearchParams(location.search);
// `view=p2`: this page only renders a match simulated on the computer, from Player 2's end of the court
// (a TV for the second player). It runs no rules of its own; see "Player 2 view" below.
const mirrorView=params.get('view')==='p2';
const camera=new THREE.PerspectiveCamera(40,1,.1,180);const courtCam=mirrorView?V(-1.4,14.3,24.7):V(1.4,14.3,-24.7),courtLook=mirrorView?V(0,.55,-.5):V(0,.55,.5),cameraLook=courtLook.clone();camera.position.copy(courtCam);camera.lookAt(cameraLook);
scene.add(new THREE.HemisphereLight(0xd9f7ff,0xc8ac86,1.8));
const sun=new THREE.DirectionalLight(0xffe2ad,2.3);sun.position.set(-8,15,-5);scene.add(sun);
function resize(){renderer.setSize(innerWidth,innerHeight);camera.aspect=innerWidth/innerHeight;camera.fov=camera.aspect<1.2?57:40;camera.updateProjectionMatrix()}addEventListener('resize',resize);resize();
const testMode=params.has('test');
// Play style for phone players: 'family' (default: automatic positioning, assisted timing) or 'advanced'
// (the original manual movement and racket collision). The phone sends it with the 'options' message.
let defaultStyle=params.get('style')==='advanced'?'advanced':'family';
const state={random:rng(Number(params.get('seed'))||7),pressure:false,latency:[],mode:new URLSearchParams(location.search).get('mode')==='local'?'local':'solo',scores:[0,0],server:0,phase:'ready',rally:0,hits:0,misses:0,bounces:0,owner:0,clock:0,pointDelay:0,shotId:0,winner:null,lastPoint:null,events:[]};
const keys=new Set(),remote=[{x:0,z:0,connected:false,lastId:0},{x:0,z:0,connected:false,lastId:0}];
// mirrorSend: post snapshots for a Player 2 view (asked for through the options); mirrorFx: one-off sounds
// and impacts since the last snapshot.
let mirrorSend=false,mirrorFx=[],mirrorAt=0;
let nativeLive=false,nativeSocket=null,nativeLast=0,nativeSession='',nativeRetry=0;let testRenderClock=-1;let lobbyState={mode:'solo',phase:'inactive',sources:['phone','phone'],revision:-1},lobbyBusy=false,lobbyError='',lobbyPlayers=[],phonePollAt=0,localStarted=false;let waterMat;let flight=null,cues=[],hostKey='',meta,players=[],ball,shadow,marker,contactRings=[],trail=[],trailNodes=[],sparks=[],cueClock=0,cue=null,lastCueShot=-1,winClock=0,soundOn=true,vel=V(),prevBall=V(),radius=.216,shotServe=false,serving=false,accumulator=0,prevTime=0;

const difficulty={easy:{speed:4.3,delay:.20,error:.24},normal:{speed:5.8,delay:.095,error:.10},hard:{speed:7.3,delay:.035,error:.025}};
function level(){return CPU[$('difficulty').value]?$('difficulty').value:'normal'}
// A Family match: solo against the CPU with an assisted human player. The CPU then plays the Family
// shot model (reachable returns, deliberate mistakes) instead of relying on positional error.
// Two people (state.mode 'versus', from a `p2` in the controller packets) use the Family shot model too.
function familyMatch(){return (state.mode==='solo'&&players[0]?.style==='family')||(state.mode==='versus'&&players.some(isFamily))}
function settings(){if(state.mode==='demo')return {speed:7.3,delay:0,error:0};const d=difficulty[level()]||difficulty.normal;return familyMatch()?{...d,error:0}:d}
const gameSound=gameAudio('tennis',{test:testMode});
function unlockAudio(){gameSound.unlock()}
function sound(kind,power=.6){gameSound.effect(kind,power);if(mirrorSend)mirrorFx.push([kind,power])}
// Match moments drive the adaptive audio (shell) and a light visual accent. Visual accents stay on the
// screen edges and the scoreboard so the ball, both players and the swing cue remain visible.
const reducedMotion=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const fxTone=i=>i===0?'p1':'p2';
function edgeGlow(side,tone,kind){
 const el=document.createElement('div');el.className='fx-edge';el.dataset.side=side;el.dataset.tone=tone;el.dataset.kind=kind;
 $('game').appendChild(el);setTimeout(()=>el.remove(),kind==='victory'?2700:kind==='great'?1300:950);
}
function scorePop(i,kind){
 const el=$('score'+(i+1));if(!el)return;el.classList.remove('pop','pop-big');void el.offsetWidth;el.classList.add(kind==='point'?'pop':'pop-big');
}
// A few sparks from the scoreboard (sideways, inside the HUD band) or, for a victory, from the side edges.
function hudSparks(kind,i){
 if(reducedMotion())return;
 const layer=document.createElement('div');layer.className='fx-sparks';$('game').appendChild(layer);
 const colors=i===0?['#ffd0c4','#ff9d8a','#fff3bf']:['#d1f7d6','#92df9b','#fff3bf'];
 const box=document.querySelector('.score').getBoundingClientRect(),g=$('game').getBoundingClientRect();
 const n=kind==='victory'?26:12;
 for(let k=0;k<n;k++){
  const p=document.createElement('i'),side=k%2?1:-1;
  if(kind==='victory'){p.style.left=(side<0?0:g.width)+'px';p.style.top=(g.height*(.18+.42*((k*37)%100)/100))+'px';
   p.style.setProperty('--dx',(-side*(70+((k*53)%150)))+'px');p.style.setProperty('--dy',(90+((k*29)%170))+'px');p.className='confetti'}
  else{p.style.left=(box.left-g.left+box.width/2)+'px';p.style.top=(box.top-g.top+box.height/2)+'px';
   p.style.setProperty('--dx',(side*(box.width*.55+30+((k*41)%110)))+'px');p.style.setProperty('--dy',(((k*23)%34)-12)+'px')}
  p.style.setProperty('--r',((k*97)%540-270)+'deg');p.style.background=colors[k%3];p.style.animationDelay=((k%6)*.04)+'s';layer.appendChild(p);
 }
 setTimeout(()=>layer.remove(),kind==='victory'?2300:1100);
}
function matchPointBadge(on){
 const score=document.querySelector('.score');score.classList.toggle('matchpoint',!!on);
 let chip=$('mpChip');if(on&&!chip){chip=document.createElement('div');chip.id='mpChip';chip.className='mp-chip';chip.textContent='MATCH POINT';score.appendChild(chip)}
 if(chip)chip.hidden=!on;
}
function celebrate(kind,data={}){
 // In the mirrored Player 2 view the far end of the court is Player 1's.
 const sideOf=i=>(i===(mirrorView?1:0))?'near':'far';
 if(kind==='point'){
  const i=data.winner,great=data.rally>=6;matchPointBadge(data.matchPoint>0);
  scorePop(i,great?'great':'point');edgeGlow(sideOf(i),fxTone(i),great?'great':'point');
  if(great){edgeGlow('left',fxTone(i),'great');edgeGlow('right',fxTone(i),'great');hudSparks('great',i)}
 }else if(kind==='victory'){
  const i=data.winner;matchPointBadge(false);scorePop(i,'victory');edgeGlow(sideOf(i),fxTone(i),'victory');
  edgeGlow('left',fxTone(i),'victory');edgeGlow('right',fxTone(i),'victory');hudSparks('victory',i);
 }else if(kind==='longRally'){
  const r=$('rally');r.classList.remove('hot');void r.offsetWidth;r.classList.add('hot');
 }else if(kind==='intro')matchPointBadge(false);
}
function moment(kind,data={}){gameSound.cue(kind,data);celebrate(kind,data);if(mirrorSend)mirrorFx.push(['cue',kind,data])}
function impact(pos,power){
 if(mirrorSend)mirrorFx.push(['impact',pos.x,pos.y,pos.z,power]);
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
function flightSamples(horizon){
 const samples=[],q=ball.position.clone(),w=vel.clone();let bounces=state.bounces;
 for(let i=1;i*STEP<=horizon;i++){
  q.addScaledVector(w,STEP);q.y-=.5*G*STEP*STEP;w.y-=G*STEP;
  if(q.y<=radius&&w.y<0){if(++bounces>=2)break;q.y=radius;w.y=-w.y*.76;w.x*=.91;w.z*=.91} // second bounce ends the point
  samples.push({at:state.clock+i*STEP,x:q.x,y:q.y,z:q.z,bounces});
 }
 return samples;
}
function buildFlight(){flight={shotId:state.shotId,samples:flightSamples(1.75)}}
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
// Family guidance: one ring around the spot where the ball will be struck. It shrinks onto the ball as it
// arrives and turns green when it is time to swing; the HUD repeats it in one or two words.
// The computer shows Player 1's cue, and Player 2's as well (top, second ring) when both share its screen;
// a TV showing Player 2's view shows Player 2's.
let approachRing=null,approachRing2=null,cue2=null;
function ringState(p){
 const plan=p.auto&&state.phase==='live'&&!serving&&state.owner!==p.i?p.auto:null;
 if(!plan)return null;
 // The ring rides on the ball and closes at the swing moment, which comes a little before the racket
 // meets the ball: the swing needs that long to travel from the camera to the TV.
 const left=plan.swingAt-state.clock,win=WINDOWS[level()];
 if(!(left<1.1&&left>-win.late-.05&&!p.strike?.hit))return null;
 return {s:.36+1.5*clamp(left/1.1,0,1),c:plan.swung?0xffffff:left<=.3?0x9dff6a:left<=.75?0xffe066:0x7ff0e6,o:clamp(.95-Math.max(0,-left)*3,0,.95)};
}
function applyRing(ring,r){
 if(!ring)return;ring.visible=!!r;if(!r)return;
 ring.position.copy(ball.position);ring.quaternion.copy(camera.quaternion);ring.scale.setScalar(r.s);
 ring.material.color.set(r.c);ring.material.opacity=r.o;
}
function cueState(p){
 const fb=p.feedback&&state.clock<p.feedback.until?p.feedback:null;
 const plan=p.auto&&state.phase==='live'&&!serving&&state.owner!==p.i?p.auto:null;
 if(fb){const label={great:'GREAT SHOT!',good:'NICE!',early:'TOO EARLY',late:'TOO LATE',miss:'MISSED',hint:'SWING WHEN THE RING CLOSES ON THE BALL'}[fb.kind];return label?{label,kind:fb.kind,fill:0}:null}
 if(state.phase==='ready'&&state.server===p.i&&!p.strike&&nativeLive)return {label:'SWING TO SERVE',kind:'go',fill:0};
 if(plan&&!plan.swung){const left=plan.swingAt-state.clock;return {label:left<=.3?'SWING!':'GET READY',kind:left<=.3?'go':'',fill:100*clamp(1-left/1.1,0,1)}}
 return null;
}
function applyCue(el,c,prefix=''){
 if(!el)return;el.classList.add('family');el.hidden=!c;if(!c)return;
 el.dataset.kind=c.kind;el.classList.toggle('go',c.kind==='go');
 el.querySelector('span').textContent=prefix+c.label;el.querySelector('small').textContent='';
 el.querySelector('.cuebar div').style.width=c.fill+'%';
}
const cueEl=p=>p.i===0?$('shotcue'):cue2;
const humanMatch=()=>state.mode==='solo'||state.mode==='versus';
function updateCue(dt){
 const fam0=isFamily(players[0])&&humanMatch(),share2=state.mode==='versus'&&!mirrorSend&&isFamily(players[1]);
 applyRing(approachRing,fam0?ringState(players[0]):null);applyRing(approachRing2,share2?ringState(players[1]):null);
 cueClock+=dt;
 if(fam0){contactRings.forEach(r=>r.visible=false);if(cueClock<.055)return;cueClock=0;applyCue($('shotcue'),cueState(players[0]));applyCue(cue2,share2?cueState(players[1]):null,'P2 · ');return}
 $('shotcue').classList.remove('family');
 if(cueClock<.055)return;cueClock=0;
 applyCue(cue2,share2?cueState(players[1]):null,'P2 · ');
 const hide=()=>{$('shotcue').hidden=true;contactRings.forEach(r=>r.visible=false);cue=null};
 if(state.phase!=='live'||serving||!humanMatch()||state.owner===0||players[0].strike||players[0].pending){hide();return}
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
 matchReset();localStarted=false;keys.clear();$('winner').hidden=true;$('intro').hidden=true;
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
function scoreUI(){document.querySelector('.pair').classList.toggle('family-hide',isFamily(players[0])&&humanMatch());$('controls').textContent=mirrorView?'Tap Swing on your phone when the ring closes on the ball · your player runs for you':state.mode==='versus'?'Swing your arm, or tap Swing on a phone, when your ring closes on the ball · players run for you':isFamily(players[0])?(remote[0].control==='touch'?'Tap Swing on your phone when the ring closes on the ball · your player runs for you':'Swing your arm when the ring closes on the ball · your player runs for you'):'Side-step to move · Swing to hit';$('score1').textContent=state.scores[0];$('score2').textContent=state.scores[1];$('p2name').textContent=state.mode==='local'||state.mode==='versus'?'PLAYER 2':state.mode==='demo'?'CPU 2':'CPU';$('p1name').textContent=state.mode==='demo'?'CPU 1':'PLAYER 1';$('rally').textContent='Rally '+state.rally}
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
function resetPlayer(p){p.group.rotation.y=p.i?Math.PI:0;p.group.position.set(p.i? .65:-.65,0,p.i?7.2:-7.2);p.strike=null;p.pending=null;p.assist=null;p.plan=null;p.planId=-1;p.aim=0;p.readyTime=0;p.vel={x:0,z:0};p.auto=null;p.autoId=-1;p.swingInfo=null;p.runAxis='x';clip(p,'idle',.08)}
// Inside the TV shell, the shell's play-again popup follows the winner celebration (it also takes a swing
// or the phone's Restart), so the panel's own button is hidden there.
const embedded=parent!==window;let overTimer=0;if(embedded)$('again').hidden=true;
const post=m=>{if(embedded&&!mirrorView)parent.postMessage({channel:'motion-games',game:'tennis',...m},location.origin)};
function matchOver(winner){clearTimeout(overTimer);overTimer=setTimeout(()=>{if(state.phase==='over')post({type:'match-over',winner})},3000)}
function matchReset(){clearTimeout(overTimer);post({type:'match-reset'})}
function resetMatch(){matchReset();const rematch=state.winner!==null||state.scores[0]+state.scores[1]>0;const intro=$('intro');intro.hidden=true;if(!testMode&&!mirrorView){void intro.offsetWidth;intro.hidden=false;moment('intro',{rematch})}state.scores=[0,0];state.server=0;state.winner=null;state.events=[];state.hits=0;state.misses=0;state.shotId=0;state.lastPoint=null;ready()}
function ready(){state.pressure=false;ball.visible=true;shadow.visible=true;clearFX();winClock=0;$('winner').hidden=true;players.forEach(resetPlayer);state.phase='ready';state.rally=0;state.bounces=0;state.owner=state.server;serving=false;shotServe=false;state.pointDelay=0;vel.set(0,0,0);const p=players[state.server];ball.position.copy(p.group.position).add(V(0,1.05,p.i?-.65:.65));msg((ai(state.server)?'CPU':('Player '+(state.server+1)))+' to serve · '+(ai(state.server)?'Preparing serve':isFamily(players[state.server])?(remote[state.server].control==='touch'?'Tap SWING on your phone to serve':'Swing your arm to serve'):(state.mode==='local'?(state.server===0?'Press H or tap Serve':'Press P or tap Serve'):'Press L or tap Serve')));scoreUI()}
function award(i,why){if(state.phase==='point'||state.phase==='over')return;for(const p of players)if(isFamily(p)&&p.auto&&!p.auto.swung&&i!==p.i)feedback(p,'hint');state.scores[i]++;state.lastPoint={winner:i,reason:why};report('point',{winner:i,reason:why,rally:state.rally});state.server=1-state.server;state.pointDelay=1.8;vel.set(0,0,0);if(state.scores[i]>=7){state.phase='over';state.winner=i;if(state.mode==='local'&&localStarted)lobbyCommand('finish');ball.visible=false;shadow.visible=false;msg('Match complete');$('winner').hidden=false;$('winnerText').textContent=(state.mode==='demo'?'CPU '+(i+1):ai(i)?'CPU':('Player '+(i+1)))+' wins!';$('winnerScore').textContent=state.scores.join(' — ');sound('win');moment('victory',{winner:i,cpu:ai(i),mode:state.mode,rally:state.rally});clip(players[i],'victory',.12,true);clip(players[1-i],'defeat',.12,true);matchOver($('winnerText').textContent)}else{state.phase='point';sound('point');const mp=state.scores.findIndex(v=>v===6);moment('point',{winner:i,rally:state.rally,cpu:ai(i),mode:state.mode,matchPoint:mp+1});msg('Point · '+why+' · Player '+(i+1))}scoreUI()}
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
 const assist=cameraInput&&p.i===0&&humanMatch()&&kind!=='serve'&&cue&&cue.dist<ASSIST_REACH?cue:null;
 if(assist)kind=assist.kind;
 else if(kind==='auto'){if(p.i===0&&cue&&humanMatch()&&cue.dist<1.2)kind=cue.kind;else{const q=predict(ball.position,vel,cameraInput?.12:.29,radius);const local=(q.x-p.group.position.x)*(p.i?-1:1);kind=local<0?'forehand':'backhand'}}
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
  moment('serve',{first:state.hits===0,server:p.i});
  const c=meta[p.label].contacts.serve,t=c.time_s-skip;
  const target=p.group.position.clone().add(hitOffset(p,'serve'));
  ball.position.set(target.x,1.02,target.z);
  const initial=launchVelocity(ball.position,target,t);
  vel.set(initial.x,initial.y,initial.z);
  msg('Serve · '+(p.i+1));
 }
 return true;
}
// ---------------------------------------------------------------- Family mode
// The player never positions or times the racket by hand: once the opponent hits, one contact is planned
// for the whole incoming shot, the character runs there smoothly, and the player's swing (timestamped on
// the phone) is judged against the moment the ball reaches that contact. Accepted swings re-time the
// stroke animation so the racket meets the ball; timing and swing speed shape the return.
const isFamily=p=>!!p&&!ai(p.i)&&p.style==='family';
const contactOf=(p,kind)=>meta[p.label].contacts[kind].time_s;
function strokesFor(p){const out={};for(const kind of ['forehand','backhand']){const o=hitOffset(p,kind);out[kind]={time:contactOf(p,kind),off:{x:o.x,y:o.y,z:o.z}}}return out}
// Worth chasing only if it clears the net and its first bounce is in this player's court.
function returnable(samples,sign){
 for(let i=1;i<samples.length;i++){const a=samples[i-1],b=samples[i];
  if(a.z*b.z<0){const y=a.y+(b.y-a.y)*(-a.z/(b.z-a.z));if(y<1.27+radius)return false}
  if(b.bounces>a.bounces)return b.z*sign<0&&Math.abs(b.x)<=4.365&&Math.abs(b.z)<=7.8&&(!shotServe||state.bounces>0||Math.abs(b.z)<=4.5);
 }
 return true;
}
function planFamily(p){
 p.autoId=state.shotId;p.auto=null;
 const sign=p.i?-1:1,samples=flightSamples(2.8);
 if(!returnable(samples,sign)){report('family-plan',{player:p.i,plan:null});return}
 const base={now:state.clock,pos:{x:p.group.position.x,z:p.group.position.z},sign,strokes:strokesFor(p),prefer:p.lastKind||null,lag:p.lag};
 const plan=planContact(samples,{...base,mustBounce:true})||planContact(samples,{...base,mustBounce:shotServe&&state.bounces===0});
 if(!plan){report('family-plan',{player:p.i,plan:null});return}
 p.auto={...plan,samples,shotId:state.shotId,swung:false};
 report('family-plan',{player:p.i,kind:plan.kind,at:Number(plan.at.toFixed(3)),swingAt:Number(plan.swingAt.toFixed(3)),stretch:plan.stretch});
}
function familyTrack(p){
 if(state.phase!=='live'||serving||state.owner===p.i){p.auto=null;return}
 if(p.autoId!==state.shotId&&state.clock-(state.lastHitAt||0)>=FAMILY.reaction)planFamily(p);
}
function runClip(p,vx,vz){
 const sign=p.i?-1:1,lx=vx*sign,lz=vz*sign,speed=Math.hypot(vx,vz);
 if(speed<.45){clip(p,'idle',.16);return}
 // Hysteresis on the dominant axis so diagonal runs do not flicker between clips.
 const lateral=Math.abs(lx)>Math.abs(lz)*(p.runAxis==='z'?1.3:.75);p.runAxis=lateral?'x':'z';
 clip(p,lateral?(lx>0?'run_left':'run_right'):(lz>0?'run_forward':'run_backward'),.14);
}
function familyMove(p,dt,target,maxSpeed=FAMILY.moveSpeed,accel=FAMILY.accel){
 const pos=p.group.position,sign=p.i?-1:1;
 if(target){const r=approach({x:pos.x,z:pos.z},p.vel,target,dt,maxSpeed,accel);pos.x=r.x;pos.z=r.z;p.vel.x=r.vx;p.vel.z=r.vz}
 else{const v=Math.hypot(p.vel.x,p.vel.z),k=v>0?Math.max(0,1-accel*dt/v):0;p.vel.x*=k;p.vel.z*=k;pos.x+=p.vel.x*dt;pos.z+=p.vel.z*dt}
 const cx=clamp(pos.x,-4.65,4.65),cz=sign*clamp(pos.z*sign,-9.0,-1.65);
 if(cx!==pos.x)p.vel.x=0;if(cz!==pos.z)p.vel.z=0;pos.x=cx;pos.z=cz;
}
function familyTarget(p){
 if(state.phase!=='live')return null;
 if(p.auto)return p.auto.target;
 if(state.owner!==p.i&&state.clock-(state.lastHitAt||0)<FAMILY.reaction)return null;
 const sign=p.i?-1:1;return {x:FAMILY.home.x,z:FAMILY.home.z*sign};
}
function feedback(p,kind){p.feedback={kind,until:state.clock+(kind==='hint'?2.4:1.1)};if(kind==='great')sound('great')}
// Each record names its player, so the computer can tell a phone player how their swing was judged.
function telemetry(data){try{parent.postMessage({channel:'motion-games',type:'telemetry',game:'tennis',data},location.origin)}catch{}}
// A swing that cannot reach the ball still animates at once, so the player sees the gesture was recognised.
function whiff(p,kind,verdict,power){
 if(!kind){const q=predict(ball.position,vel,.2,radius);kind=(q.x-p.group.position.x)*(p.i?-1:1)<0?'forehand':'backhand'}
 begin(p,kind,power,0,true);p.strike.assisted=true;p.strike.whiff=true;p.strike.quiet=!['early','late'].includes(verdict);
 if(!p.strike.quiet)feedback(p,verdict);
}
function familySwing(p,power=.65,age=0,net=0){
 if(!nativeLive||state.phase==='point'||state.phase==='over'||localBlocked())return false;
 power=clamp(power,.15,1);
 if(state.phase==='ready'){
  if(p.i!==state.server||p.strike)return false;
  const ok=stroke(p,'serve',power,false);if(ok)p.strike.assisted=true;return ok;
 }
 if(p.pending||(p.strike&&!(p.strike.whiff&&!p.strike.hit)))return false;
 const ack=cueEl(p);if(ack){ack.classList.remove('ack');void ack.offsetWidth;ack.classList.add('ack')}
 const plan=serving||state.owner===p.i?null:p.auto;
 if(!plan){whiff(p,null,'none',power);return true}
 // Judge against the swing moment the cue showed, which leads contact by the expected pipeline latency.
 const intent=intentTime(state.clock,age,net)-DISPLAY_LAG,j=judge(intent-plan.swingAt,WINDOWS[level()]);
 p.lag=updateLag(p.lag,age,net);
 const sample={age:Math.round(age),net:Math.round(net),offset:Math.round((intent-plan.swingAt)*1000),verdict:j.verdict};
 const record=extra=>{const r={...sample,...extra};state.latency.push(r);if(state.latency.length>40)state.latency.shift();report('swing-input',{player:p.i,...r});telemetry({...r,player:p.i})};
 if(!j.ok){whiff(p,plan.kind,j.verdict,power);record({accepted:false});return true}
 const kind=plan.kind,c=strokesFor(p)[kind];
 // On time: contact where planned. Late: the ball has moved on, so meet it at the first reachable moment.
 const at=plan.at>=state.clock+FAMILY.minLead?{...plan.ball,at:plan.at}:reachableAfter(plan.samples,state.clock+FAMILY.minLead,.2,c.off.y,FAMILY.heightTolerance+FAMILY.lateHeight);
 if(!at){whiff(p,kind,'late',power);record({accepted:false,verdict:'late'});return true}
 const contactAt=at.at;
 const timing=strokeTiming(state.clock,contactAt,c.time);
 p.assist=V(at.x-c.off.x,0,at.z-c.off.z);p.auto.swung=true;p.lastKind=kind;
 p.swingInfo={judgement:j,power,contactAt,received:state.clock};
 if(timing.delay>0)p.pending={kind,power,at:state.clock+timing.delay,scale:timing.scale,family:true};
 else beginFamily(p,kind,power,timing);
 record({accepted:true,lead:Math.round((contactAt-state.clock)*1000)});
 return true;
}
function beginFamily(p,kind,power,timing){
 begin(p,kind,power,timing.skip,true);
 Object.assign(p.strike,{assisted:true,scale:timing.scale,judgement:p.swingInfo?.judgement});
 p.actions[kind].setEffectiveTimeScale(timing.scale);
}
// Contact correction: at the stroke's contact frame the ball is struck if it is within reach of the sweet spot.
function familyContact(p,s,final){
 const sweet=p.group.position.clone().add(hitOffset(p,s.kind)),dx=ball.position.x-sweet.x,dz=ball.position.z-sweet.z,dy=ball.position.y-sweet.y;
 if(Math.hypot(dx,dz)<=FAMILY.reach&&Math.abs(dy)<=.85){doHit(p);return true}
 if(!final)return false;
 s.whiff=true;feedback(p,'miss');report('assist-miss',{player:p.i,dist:Number(Math.hypot(dx,dz).toFixed(2)),dy:Number(dy.toFixed(2))});return false;
}
function playerSwing(p,kind,power,age,net,camera){return isFamily(p)?familySwing(p,power,age,net):stroke(p,kind,power,camera)}

function doHit(p){
 const k=p.strike.kind;const wasServe=k==='serve';p.strike.hit=true;serving=false;state.owner=p.i;state.bounces=0;state.rally++;state.hits++;state.shotId++;state.lastHitAt=state.clock;shotServe=wasServe;
 const sign=p.i?-1:1;const power=p.strike.power,j=p.strike.judgement,fam=familyMatch();
 let tx=wasServe?(p.group.position.x<0?1.65:-1.65):clamp(-p.group.position.x*.35+(p.aim||0)*(p.i?-1:1)*2.6,-3.65,3.65);
 let tz=sign*(wasServe?3.5:5.7+power*1.1);
 let t=wasServe?1.05:1.42-.38*power,clearNet=true,mistake=null;
 if(fam&&wasServe)t=ai(p.i)?CPU[level()].serve:1.2;
 else if(fam&&j){const f=familyShot(j,power,k,sign);tx=f.x;tz=f.z;t=f.time;state.pressure=j.verdict==='great';feedback(p,j.verdict)}
 else if(fam&&ai(p.i)){
  mistake=cpuMistake(state.random,level(),state.rally,state.pressure);state.pressure=false;
  const f=cpuShot(state.random,level(),players[1-p.i].group.position.x,power,sign,mistake);tx=f.x;tz=f.z;t=f.time;clearNet=f.clearNet;
  if(mistake)report('cpu-mistake',{player:p.i,kind:mistake});
 }
 p.lastKind=wasServe?p.lastKind:k;p.auto=null;
 const q=launchVelocity(ball.position,V(tx,radius,tz),t);
 vel.set(q.x,q.y,q.z);
 // Raise the arc only when the planned trajectory would otherwise clip the net.
 const nt=-ball.position.z/vel.z;
 if(clearNet&&nt>0&&nt<t){const h=ball.position.y+vel.y*nt-.5*G*nt*nt;if(h<1.27+radius+.1)vel.y+=(1.27+radius+.1-h)/nt}
 if(p.strike.scale&&p.strike.scale!==1){p.strike.scale=1;p.actions[k].setEffectiveTimeScale(1)}
 sound('hit',power);impact(ball.position,power);report('hit',{player:p.i,kind:k,timing:p.strike.t,power,position:ball.position.toArray()});
 if(state.rally===6||state.rally===10)moment('longRally',{rally:state.rally});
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
 const fam=isFamily(p);
 if(fam)familyTrack(p);
 const input=ai(p.i)?aiInput(p,dt):fam?{x:0,z:0}:keyboard(p);
 // Family steering during a swing reuses the smooth mover with a faster lunge; manual play keeps the original slide.
 if(p.assist){if(fam)familyMove(p,dt,{x:p.assist.x,z:p.assist.z},FAMILY.lunge,40);else steer(p,dt)}
 if(p.pending){if(state.clock>=p.pending.at){const q=p.pending;p.pending=null;if(q.family)beginFamily(p,q.kind,q.power,{skip:0,scale:q.scale});else begin(p,q.kind,q.power,0,true)}else if(fam)runClip(p,p.vel.x,p.vel.z);return}
 if(p.strike){p.strike.t+=dt*(p.strike.scale||1);if(fam&&!p.assist){if(p.strike.whiff)familyTrack(p);familyMove(p,dt,p.strike.whiff?familyTarget(p):null)}const dur=meta[p.label].contacts[p.strike.kind].duration_s;if(p.strike.t>=dur){const old=p.strike;if(!old.hit&&!old.quiet){state.misses++;sound('miss');report('miss',{player:p.i,kind:old.kind});if(old.kind==='serve'&&serving){serving=false;award(1-p.i,'Missed serve')}}p.strike=null;p.assist=null;clip(p,'idle',.12)}return}
 if(fam){familyMove(p,dt,familyTarget(p));runClip(p,p.vel.x,p.vel.z);return}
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
   if(s.assisted){if(s.whiff||s.t<c.time_s||(!serving&&shotServe&&state.bounces===0))continue;if(familyContact(p,s,s.t-c.time_s>=.1))break;continue}
   if(Math.abs(s.t-c.time_s)>.085||(!serving&&shotServe&&state.bounces===0))continue;
   const inv=p.racket.matrixWorld.clone().invert(),a=prevBall.clone().applyMatrix4(p.prevInverse),b=ball.position.clone().applyMatrix4(inv);
   // Racket local glTF axes are X, Z, -Y relative to Blender mesh coordinates.
   const cv=v=>({x:v.x,y:-v.z,z:v.y});
   const localR=radius/p.racket.getWorldScale(V()).x;
   const t=sweptString(cv(a),cv(b),localR);
   if(t!==null){ball.position.copy(prevBall).lerp(ball.position,t);doHit(p);break}
  }
  if(state.phase==='live'&&!serving){
   if(prevBall.z*ball.position.z<0){const t=-prevBall.z/(ball.position.z-prevBall.z),y=THREE.MathUtils.lerp(prevBall.y,ball.position.y,t);if(y<1.27+radius){sound('net');award(1-state.owner,'Net')}}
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
 if(marker){marker.visible=state.phase==='live'&&!serving&&state.bounces===0&&!(isFamily(players[0])&&state.mode==='solo'); if(marker.visible){const t=(vel.y+Math.sqrt(Math.max(0,vel.y*vel.y+2*G*(ball.position.y-radius))))/G;marker.position.set(ball.position.x+vel.x*t,.086,ball.position.z+vel.z*t)}}
 shadow.position.set(ball.position.x,.09,ball.position.z);shadow.scale.setScalar(1+ball.position.y*.13);shadow.material.opacity=clamp(.27-ball.position.y*.025,.06,.27);updateFX(dt);updateCue(dt);updateCamera(dt);
}
let paused=false;
function tick(ms){requestAnimationFrame(tick);if(!players.length||players.length!==2)return;
 if(mirrorView){const dt=prevTime?Math.min((ms-prevTime)/1000,.1):0;prevTime=ms;mirrorFrame(dt);renderer.render(scene,camera);return}
 if(mirrorSend&&ms-mirrorAt>=33){mirrorAt=ms;post({type:'mirror',data:mirrorSnapshot()})}
 if(remote[0].connected&&nativeLive&&(!remote[0].tracked||state.mode==='versus'&&!remote[1].tracked))updateLive();if(new URLSearchParams(location.search).has('test')){if(state.clock!==testRenderClock){renderer.render(scene,camera);testRenderClock=state.clock}return}const delta=prevTime&&!paused?Math.min((ms-prevTime)/1000,.075):0;prevTime=ms;accumulator+=delta;while(accumulator>=STEP){step(STEP);accumulator-=STEP}renderer.render(scene,camera)}
function key(e,down){if(down&&['SELECT','INPUT','BUTTON'].includes(e.target?.tagName)&&e.key!=='Escape')return;const k=e.key.toLowerCase();if([' ','arrowleft','arrowright','arrowup','arrowdown'].includes(k))e.preventDefault();if(down){keys.add(k);if(e.repeat||!players.length||localBlocked())return;const map={j:'forehand',k:'backhand',l:'serve',' ':'auto'};if(map[k]&&state.mode!=='demo'&&state.mode!=='local')playerSwing(players[0],map[k],.65,0,0,false);if(state.mode==='local'){const a={f:'forehand',g:'backhand',h:'serve',' ':'auto',u:'forehand',o:'backhand',p:'serve'};if(lobbyState.sources[0]==='keyboard'&&['f','g','h'].includes(k))stroke(players[0],a[k],.65);if(lobbyState.sources[1]==='keyboard'&&['u','o','p'].includes(k))stroke(players[1],a[k],.65)}}else keys.delete(k)}
addEventListener('keydown',e=>key(e,true));addEventListener('keyup',e=>key(e,false));addEventListener('blur',()=>keys.clear());
$('sound').onclick=()=>{soundOn=!soundOn;$('sound').textContent=soundOn?'Effects on':'Effects off';gameSound.setEffects(soundOn);if(soundOn)unlockAudio()};$('again').onclick=()=>state.mode==='local'?openLobby():resetMatch();$('difficulty').onchange=()=>{if(players.length===2&&state.mode==='solo')resetMatch()};$('mode').onchange=()=>chooseMode($('mode').value);$('reset').onclick=()=>players.length===2&&(state.mode==='local'?openLobby():resetMatch());
// Brief tracking dropouts (an arm across the body, a child stepping half out of frame) should not
// freeze the rally: play continues for TRACK_GRACE before pausing.
const TRACK_GRACE=900;let lastTracked=0,lastTracked2=0,pausedMsg=false;
function nativeState(live,message,pauseText='Paused · step back into view'){
 nativeLive=live;const el=$('nativeStatus');el.textContent=message;el.classList.toggle('native-live',live);
 if(!live&&!pausedMsg&&(remote[0].calibrated||state.mode==='versus')){pausedMsg=true;msg(pauseText)}else if(live&&pausedMsg){pausedMsg=false;msg('Play on!')}
}
// In a two-person match (`versus`) play runs only while both players are present: tracked by the camera,
// or with their phone controller connected.
function updateLive(){
 const r=remote[0],q=remote[1];if(!r.connected)return;
 const now=performance.now(),versus=state.mode==='versus',touch=r.control==='touch';
 const p1=r.calibrated&&(r.tracked||now-lastTracked<TRACK_GRACE);
 const p2=!versus||q.calibrated&&(q.tracked||now-lastTracked2<TRACK_GRACE);
 const message=!p1?(touch?'Player 1 phone disconnected':r.calibrated?'Tracking lost · return to frame':'Calibrate on phone')
  :!p2?'Waiting for Player 2 phone':versus?'LIVE · Two players':r.tracked?'LIVE · Camera controls':'Tracking lost · keep playing';
 nativeState(p1&&p2,message,!p1?(touch?'Paused · reconnect Player 1 phone':versus?'Paused · Player 1, step back into view':'Paused · step back into view'):'Paused · waiting for Player 2 phone');
}
// A `p2` in the controller packets means a second person plays instead of the CPU.
function setVersus(on){
 const mode=on?'versus':'solo';if(state.mode===mode||!['solo','versus'].includes(state.mode))return;
 state.mode=mode;players[1].style=on?'family':defaultStyle;players[1].lag=FAMILY.lag;
 remote[1]={x:0,z:0,connected:false,lastId:remote[1].lastId};
 if(players.length===2)resetMatch();
}
function applyOptions(o={}){
 mirrorSend=o.mirror===true&&!mirrorView;mirrorFx=[];
 const style=o.style==='advanced'?'advanced':'family',lvl=CPU[o.level]?o.level:null;let changed=false;
 // A phone (touch) Player 2 always plays Family.
 const want=p=>state.mode==='versus'&&p.i===1?'family':style;
 if(style!==defaultStyle||players.some(p=>p.style!==want(p))){defaultStyle=style;players.forEach(p=>p.style=want(p));changed=true}
 if(lvl&&$('difficulty').value!==lvl){$('difficulty').value=lvl;changed=true}
 if(changed&&players.length===2&&humanMatch())resetMatch();
}
function connectNativeDisplay(){
 $('nativePair').hidden=true;
 addEventListener('message',e=>{
  if(e.source!==parent||e.origin!==location.origin||e.data?.channel!=='motion-games')return;
  const d=e.data.packet;
  if(d?.type==='restart'){if(players.length===2)state.mode==='local'?openLobby():resetMatch();return}
  if(d?.type==='audio-state'){soundOn=d.effects===true;$('sound').textContent=soundOn?'Effects on':'Effects off';return}
  if(d?.type==='options'){applyOptions(d.options);return}
  if(d?.type==='pause'){paused=d.paused===true;prevTime=0;if(mirrorView)mirrorPause(paused);return}
  if(d?.type==='mirror'){if(mirrorView)mirrorPush(d.data);return}
  if(d?.type!=='motion'||mirrorView)return;
  const r=remote[0];r.connected=true;r.control=d.pad?'touch':'camera';r.positionMode=true;r.calibrated=d.calibrated===true;r.tracked=d.tracked===true;r.depthEnabled=typeof d.z==='number';r.x=Number(d.x)||0;r.z=r.depthEnabled?d.z:0;
  if(r.tracked&&r.calibrated)lastTracked=performance.now();
  const two=!!d.p2&&typeof d.p2==='object';setVersus(two);
  if(two){const q=remote[1];q.connected=true;q.control=d.p2.pad?'touch':'camera';q.positionMode=false;q.calibrated=d.p2.calibrated===true;q.tracked=d.p2.tracked===true;if(q.tracked&&q.calibrated)lastTracked2=performance.now()}
  updateLive();
  // `net`: the display link (added by the TV shell) plus a phone controller's own link to the computer.
  const net=x=>(Number(d.net)||0)+(Number(x.net)||0);
  if(nativeLive&&d.shot&&d.shot.id>r.lastId){r.lastId=d.shot.id;playerSwing(players[0],d.shot.stroke,Number(d.shot.power)||.65,Number(d.shot.age)||0,net(d.shot),true)}
  const s2=two?d.p2.shot:null;
  if(nativeLive&&s2&&s2.id>remote[1].lastId){remote[1].lastId=s2.id;playerSwing(players[1],s2.stroke||'auto',Number(s2.power)||.65,Number(s2.age)||0,net(s2),true)}
  $('connections').textContent='P1 · '+(r.control==='touch'?'phone':'native camera · X '+r.x.toFixed(2))+(two?' / P2 · '+(remote[1].tracked?'phone':'offline'):'');
 });
 parent.postMessage({channel:'motion-games',type:'ready',game:'tennis'},location.origin);
}
// ---------------------------------------------------------------- Player 2 view (TV)
// When a second person plays from their phone and a TV is connected, the computer runs the match and
// posts a snapshot about 30 times a second (positions, animation clips, ball, score, Player 2's cue and
// one-off sounds). A page opened with view=p2 renders those snapshots from Player 2's end, MIRROR_DELAY
// behind the newest one so it can interpolate between two. Swing timing allows for that delay: the
// computer adds it to Player 2's swing age, and Family play learns the rest of the lag per player.
const MIRROR_DELAY=.06,ONE_SHOT=new Set(['forehand','backhand','serve','victory','defeat']);
const r3=v=>Math.round(v*1000)/1000;
function mirrorSnapshot(){
 const over=state.phase==='over'&&state.winner!==null;
 return {t:r3(state.clock),phase:state.phase,serving,scores:[...state.scores],rally:state.rally,msg:$('message').textContent,
  over:over?{winner:state.winner,text:$('winnerText').textContent,score:$('winnerScore').textContent}:null,
  ball:ball.visible?[r3(ball.position.x),r3(ball.position.y),r3(ball.position.z)]:null,
  players:players.map(p=>{const a=p.actions[p.active];return [r3(p.group.position.x),r3(p.group.position.z),r3(p.group.rotation.y),p.active,a?r3(a.time):0,a?r3(a.getEffectiveTimeScale()):1]}),
  ring:ringState(players[1]),cue:cueState(players[1]),fx:mirrorFx.splice(0)};
}
let snaps=[],mirrorClock=null,mirrorShown={},mirrorHud=0,mirrorHeld=false;
function mirrorPush(s){
 if(!s||!Array.isArray(s.players)||s.players.length!==2||!Number.isFinite(s.t))return;
 const last=snaps[snaps.length-1];
 if(last&&s.t<last.t){snaps=[];mirrorClock=null} // the computer started a new game page
 snaps.push(s);if(snaps.length>60)snaps.shift();
}
function mirrorPause(on){mirrorHeld=on;if(on)msg('Paused on the computer');else mirrorShown.msg=null}
const lerp=(a,b,k)=>a+(b-a)*k;
function mirrorFrame(dt){
 if(!snaps.length)return;
 const newest=snaps[snaps.length-1],target=newest.t-MIRROR_DELAY;
 // Follow the computer's clock smoothly; jump after a stall or a long gap. Never run right up to the newest
 // snapshot, so the view keeps something to interpolate toward even when the computer's frame rate drops.
 if(mirrorClock===null||Math.abs(target-mirrorClock)>.3)mirrorClock=target;
 else mirrorClock=Math.min(newest.t-.015,mirrorClock+dt+(target-mirrorClock)*Math.min(1,dt*3));
 let a=snaps[0],b=null;for(const s of snaps){if(s.t<=mirrorClock)a=s;else{b=s;break}}
 const k=b&&b.t>a.t?clamp((mirrorClock-a.t)/(b.t-a.t),0,1):0;
 for(const s of snaps){if(s.t>mirrorClock)break;if(s.fired)continue;s.fired=true;
  for(const f of s.fx||[]){if(f[0]==='impact')impact(V(f[1],f[2],f[3]),f[4]);else if(f[0]==='cue'){gameSound.cue(f[1],f[2]||{});celebrate(f[1],f[2]||{})}else gameSound.effect(f[0],f[1])}}
 while(snaps.length>2&&snaps[1].t<=mirrorClock)snaps.shift();
 state.clock=mirrorClock;state.phase=a.phase;serving=!!a.serving;state.winner=a.over?a.over.winner:null;
 for(let i=0;i<2;i++){
  const p=players[i],q=a.players[i],r=b?b.players[i]:q;
  p.group.position.set(lerp(q[0],r[0],k),0,lerp(q[1],r[1],k));p.group.rotation.y=lerp(q[2],r[2],k);
  const name=q[3],act=name&&p.actions[name];
  if(act){
   const one=ONE_SHOT.has(name),again=one&&name===p.active&&q[4]<(p.mirrorT??0)-.05;
   if(name!==p.active||again)clip(p,name,one?.05:.12,one);
   act.setEffectiveTimeScale(q[5]||1);
   // One-shot strokes stay in step with the computer, so the racket meets the ball on screen.
   const expect=q[4]+(mirrorClock-a.t)*(q[5]||1);
   if(one&&Math.abs(act.time-expect)>.12)act.time=Math.max(0,expect);
   p.mirrorT=q[4];
  }
  p.mixer.update(dt);
 }
 ball.visible=shadow.visible=!!a.ball;
 if(a.ball){
  const q=a.ball,r=b?.ball||q;ball.position.set(lerp(q[0],r[0],k),lerp(q[1],r[1],k),lerp(q[2],r[2],k));
  shadow.position.set(ball.position.x,.09,ball.position.z);shadow.scale.setScalar(1+ball.position.y*.13);shadow.material.opacity=clamp(.27-ball.position.y*.025,.06,.27);
 }
 updateFX(dt);updateCamera(dt);applyRing(approachRing,a.ring);
 mirrorHud+=dt;if(mirrorHud<.055)return;mirrorHud=0;
 applyCue($('shotcue'),a.cue);
 const score=a.scores.join()+'|'+a.rally;if(score!==mirrorShown.score){mirrorShown.score=score;state.scores=[...a.scores];state.rally=a.rally;scoreUI()}
 if(!mirrorHeld&&a.msg!==mirrorShown.msg){mirrorShown.msg=a.msg;msg(a.msg)}
 const over=a.over?a.over.text+'|'+a.over.score:'';
 if(over!==mirrorShown.over){mirrorShown.over=over;$('winner').hidden=!a.over;if(a.over){$('winnerText').textContent=a.over.text;$('winnerScore').textContent=a.over.score}}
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
  const footShadow=new THREE.Mesh(new THREE.CircleGeometry(.86,32),new THREE.MeshBasicMaterial({color:0x293437,transparent:true,opacity:.23,depthWrite:false}));footShadow.rotation.x=-Math.PI/2;footShadow.scale.set(1,.72,1);scene.add(footShadow);players.push({i,label,group,mixer,actions,racket,shadow:footShadow,scale:.85,active:null,strike:null,prevInverse:new THREE.Matrix4(),planId:-1,style:defaultStyle,vel:{x:0,z:0},lag:FAMILY.lag});clip(players[i],'idle',0);
 }
 ball=loaded[3].scene;ball.scale.setScalar(.85);radius=meta.runtime_contract.ball_radius*.85;scene.add(ball);
 shadow=new THREE.Mesh(new THREE.CircleGeometry(.23,24),new THREE.MeshBasicMaterial({color:0x20323a,transparent:true,opacity:.24,depthWrite:false}));shadow.rotation.x=-Math.PI/2;scene.add(shadow);
 marker=new THREE.Mesh(new THREE.RingGeometry(.32,.42,32),new THREE.MeshBasicMaterial({color:0xfff1a6,transparent:true,opacity:.8,side:THREE.DoubleSide,depthWrite:false}));marker.rotation.x=-Math.PI/2;marker.visible=false;scene.add(marker);
 {const g=new THREE.RingGeometry(.76,.83,48);contactRings=Array.from({length:MAX_CUES},()=>{const r=new THREE.Mesh(g,new THREE.MeshBasicMaterial({color:0x70eee3,transparent:true,opacity:.88,side:THREE.DoubleSide,depthWrite:false}));r.rotation.x=-Math.PI/2;r.visible=false;scene.add(r);return r})}
 const makeRing=()=>{const r=new THREE.Mesh(new THREE.RingGeometry(.84,1,48),new THREE.MeshBasicMaterial({color:0x7ff0e6,transparent:true,opacity:.9,side:THREE.DoubleSide,depthWrite:false,depthTest:false}));r.renderOrder=10;r.visible=false;scene.add(r);return r};
 approachRing=makeRing();approachRing2=makeRing();
 cue2=$('shotcue').cloneNode(true);cue2.removeAttribute('id');cue2.querySelectorAll('[id]').forEach(e=>e.removeAttribute('id'));cue2.classList.add('top');cue2.hidden=true;$('game').append(cue2);
 for(let i=0;i<9;i++){const dot=new THREE.Mesh(new THREE.SphereGeometry(.10,8,6),new THREE.MeshBasicMaterial({color:0xfff2af,transparent:true,opacity:.18,depthWrite:false}));dot.visible=false;trailNodes.push(dot);scene.add(dot)}
 $('mode').value=state.mode;resetMatch();if(state.mode==='local')openLobby();scene.updateMatrixWorld(true);requestAnimationFrame(tick);
 $('mode').innerHTML='<option value="solo">Solo vs CPU</option>';state.mode='solo';$('mode').value='solo';$('paircode').textContent='Phone-hosted game';$('pairurl').textContent='Native motion controller';$('controls').textContent='Side-step to move · Swing to hit';$('connections').textContent='Pair your phone';
 if(mirrorView){state.mode='versus';players.forEach(p=>p.style='family');$('nativeStatus').textContent='PLAYER 2 VIEW';$('nativeStatus').classList.add('native-live');resetMatch();msg('Waiting for the match on the computer…')}
 connectNativeDisplay();

 const snapshot=()=>({mode:state.mode,phase:state.phase,score:[...state.scores],hits:state.hits,misses:state.misses,rally:state.rally,players:players.map(p=>({pos:p.group.position.toArray(),clip:p.active,strike:p.strike?.kind,plan:p.plan?.kind})),ball:ball.position.toArray(),events:state.events.slice(-15),remote:remote.map(r=>({connected:r.connected,control:r.control,calibrated:r.calibrated,tracked:r.tracked,positionMode:r.positionMode,x:r.x,z:r.z})),cue:cue?{kind:cue.kind,target:cue.target.toArray(),delta:cue.delta,dist:cue.dist}:null,style:players[0].style,level:level(),clock:state.clock,owner:state.owner,serving,lag:players[0].lag,auto:players[0].auto?{kind:players[0].auto.kind,at:players[0].auto.at,swingAt:players[0].auto.swingAt,target:[players[0].auto.target.x,players[0].auto.target.z],ball:players[0].auto.ball,swung:players[0].auto.swung,stretch:players[0].auto.stretch}:null,feedback:players[0].feedback||null,latency:state.latency.slice(-10),lobby:{...lobbyState,localStarted,blocked:localBlocked()}});window.tennis=testMode?{state,players,ball,vel,stroke,step,resetMatch,ready,award,meta,renderer,camera,setMode:m=>chooseMode(m),snapshot,applyOptions,swing:(power=.65,age=0,net=0)=>playerSwing(players[0],'auto',power,age,net,true)}:{snapshot};
}
init().catch(e=>{console.error(e);$('error').style.display='block';$('error').textContent=e.message;msg('Unable to load game')});
