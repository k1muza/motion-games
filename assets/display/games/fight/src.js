import {gameAudio} from '../../audio.js';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
const $=id=>document.getElementById(id), canvas=$('view');
// Optional graphics quality from the host (?scale=0.4-1 render scale, aa=0 disables MSAA, fps=30 caps rendering).
// Integrated GPUs share their time with pose inference, so the desktop host can lighten rendering.
const quality=new URLSearchParams(location.search),renderScale=Math.min(1,Math.max(.4,Number(quality.get('scale'))||1)),fpsCap=Number(quality.get('fps'))||0;
const renderer=new THREE.WebGLRenderer({canvas,antialias:quality.get('aa')!=='0',powerPreference:'high-performance'});
renderer.setPixelRatio(Math.min(devicePixelRatio,1.5)*renderScale);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.2;
const scene=new THREE.Scene();scene.background=new THREE.Color('#a5c9de');scene.fog=new THREE.Fog('#a5c9de',17,38);
const camera=new THREE.PerspectiveCamera(39,1,.1,70);camera.position.set(0,2.9,9.4);camera.lookAt(0,1.45,0);
scene.add(new THREE.HemisphereLight(0xfff2dd,0x758d9a,2.2));const sun=new THREE.DirectionalLight(0xffe2bc,2.6);sun.position.set(-4,8,6);scene.add(sun);
const fill=new THREE.DirectionalLight(0xd9eaff,.8);fill.position.set(5,4,-4);scene.add(fill);
const loader=new GLTFLoader(), players=[], keys=new Set(), ext=[{},{}], effects=[];
const config=[{name:'Axe knight',url:'axe-knight',color:0x60baff,keys:{left:'KeyA',right:'KeyD',attack:'KeyW',guard:'KeyS',dodge:'KeyQ'}},{name:'Sword knight',url:'sword-knight',color:0xffbd54,keys:{left:'ArrowLeft',right:'ArrowRight',attack:'ArrowUp',guard:'ArrowDown',dodge:'Slash'}}];
const manualTest=new URLSearchParams(location.search).has('test');
let paused=false,cameraMove=null;
let cameraLive=false,practice=false,cameraX=0,cameraGuard=false,attackPending=null,lastShot=0,cpu=true,aiClock=0,aiAction={},aiAttack=false;let phase='loading',phaseTime=0,remaining=60,round=1,wins=[0,0],last=performance.now(),ready=false,lastCount=0;
const gameSound=gameAudio('fight',{test:manualTest});
const sound=(kind,power=.65)=>gameSound.effect(kind,power);
const unlock=()=>gameSound.unlock();
window.addEventListener('keydown',e=>{if(Object.values(config[0].keys).includes(e.code)||Object.values(config[1].keys).includes(e.code)){e.preventDefault();unlock();keys.add(e.code)}if(e.code==='KeyR'&&ready)resetMatch()});window.addEventListener('keyup',e=>keys.delete(e.code));window.addEventListener('blur',()=>{keys.clear();ext[0]={};ext[1]={}});
function resize(){const w=canvas.clientWidth,h=canvas.clientHeight;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix()}window.addEventListener('resize',resize);resize();
function blob(color){const cvs=document.createElement('canvas');cvs.width=cvs.height=128;const c=cvs.getContext('2d'),g=c.createRadialGradient(64,64,5,64,64,60);g.addColorStop(0,'rgba(20,24,28,.45)');g.addColorStop(1,'rgba(20,24,28,0)');c.fillStyle=g;c.fillRect(0,0,128,128);const m=new THREE.Mesh(new THREE.PlaneGeometry(2,1.3),new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(cvs),transparent:true,depthWrite:false}));m.rotation.x=-Math.PI/2;m.position.y=.025;return m}
// A separate in-place backward shuffle, derived from the run and guard-ready idle clips.
// Reverse the gait, shorten the stride, and keep weapon/upper body in the idle fighting pose.
function makeRetreatClip(clips){
 const run=clips.find(c=>c.name==='run'),idle=clips.find(c=>c.name==='idle');
 if(!run||!idle)return null;
 const idleTracks=new Map(idle.tracks.map(t=>[t.name,t])),duration=.94,steps=30;
 const times=Array.from({length:steps+1},(_,i)=>duration*i/steps);
 const tracks=run.tracks.map(t=>{
  const ref=idleTracks.get(t.name);if(!ref)return t.clone();
  const walk=t.createInterpolant(),stand=ref.createInterpolant(),size=t.getValueSize();
  const bone=t.name.toLowerCase().split('.').slice(0,-1).join('.');
  const leg=/thigh|leg_|legstretch|legtwist|foot|toes/.test(bone);
  const pelvis=/^root/.test(bone);
  const weight=leg?.65:pelvis?.24:0;
  const values=[];
  for(let i=0;i<=steps;i++){
   const u=i/steps, a=Array.from(stand.evaluate(0)),b=Array.from(walk.evaluate(run.duration*(1-u)));
   if(t.name.endsWith('.quaternion')){
    const q=new THREE.Quaternion(...a).slerp(new THREE.Quaternion(...b),weight).normalize();values.push(q.x,q.y,q.z,q.w);
   }else for(let j=0;j<size;j++)values.push(a[j]+(b[j]-a[j])*weight);
  }
  const copy=t.clone();copy.times=new Float32Array(times);copy.values=new Float32Array(values);return copy;
 });
 return new THREE.AnimationClip('retreat',duration,tracks);
}
function makePlayer(gltf,i){const root=new THREE.Group(), model=clone(gltf.scene);root.add(model);scene.add(root);root.add(blob());const ring=new THREE.Mesh(new THREE.RingGeometry(.42,.48,40),new THREE.MeshBasicMaterial({color:config[i].color,side:THREE.DoubleSide,transparent:true,opacity:.9}));ring.rotation.x=-Math.PI/2;ring.position.y=.04;root.add(ring);const mixer=new THREE.AnimationMixer(model);const clips=[...gltf.animations];const retreat=makeRetreatClip(clips);if(retreat)clips.push(retreat);const actions=Object.fromEntries(clips.map(c=>[c.name,mixer.clipAction(c)]));return {i,root,model,mixer,actions,hp:100,x:0,face:i===0?1:-1,state:'idle',time:0,hit:false,guard:false,held:{},current:null,shake:0,blockRecoil:0}}
function play(p,name,loop=false){const a=p.actions[name]||p.actions.idle;if(p.current===a&&loop)return;if(p.current)p.current.fadeOut(.09);a.reset().setEffectiveWeight(1).setEffectiveTimeScale(1);a.setLoop(loop?THREE.LoopRepeat:THREE.LoopOnce,loop?Infinity:1);a.clampWhenFinished=!loop;a.fadeIn(.09).play();p.current=a}
function setState(p,s,t=0){p.state=s;p.time=t;p.hit=false;play(p,s,s==='idle'||s==='run'||s==='retreat')}
function inputs(i){
 const k=config[i].keys,x=ext[i],p=players[i],other=players[1-i];
 const keyboard=Object.fromEntries(Object.keys(k).map(a=>[a,keys.has(k[a])||!!x[a]]));
 if(i===0&&cameraLive){
  // Relative control (desktop webcam): advance toward / retreat from the opponent. Otherwise the
  // calibrated side-step position maps onto the arena (phone).
  const dir=cameraMove==='advance'?p.face:cameraMove==='retreat'?-p.face:0;
  const target=cameraMove?undefined:THREE.MathUtils.clamp(-1.8+cameraX*4.0,-2.75,2.75),delta=cameraMove?dir:target-p.x;
  // A camera swing made during the recovery after a strike starts the next swing at once (natural
  // combos); one made earlier, or during a dodge or reaction, waits until the knight is free.
  const free=!['attack','dodge','hit_reaction','defeat'].includes(p.state)||p.state==='attack'&&p.time<=COMBO_RECOVERY;
  if(attackPending&&performance.now()-attackPending.at>900)attackPending=null;
  const shot=free?attackPending:null;if(shot)attackPending=null;
  return {...keyboard,left:delta<-.10,right:delta>.10,target,attack:!!shot||keyboard.attack,combo:!!shot,guard:cameraGuard&&!shot||keyboard.guard,power:shot?.power??.65};
 }
 if(i===1&&cpu){
  const gap=Math.abs(other.x-p.x);
  const move=gap>1.60;
  const attack=aiAction.attack===true;aiAction.attack=false;
  return {left:move&&other.x<p.x,right:move&&other.x>p.x,attack,guard:!attack&&aiAction.guard===true,dodge:false,power:.65};
 }
 return {...keyboard,power:.65};
}
$('opponent').onclick=()=>{cpu=!cpu;aiAction={};$('opponent').textContent=cpu?'Use keyboard P2':'Use CPU P2'};
addEventListener('message',e=>{
 if(e.source!==parent||e.origin!==location.origin||e.data?.channel!=='motion-games')return;
 const d=e.data.packet;
 if(d?.type==='restart'){if(ready)resetMatch();return}
 if(d?.type==='pause'){paused=d.paused===true;keys.clear();return}
 if(d?.type==='options'){if(typeof d.options?.practice==='boolean')practice=d.options.practice;if(typeof d.options?.cpu==='boolean'&&d.options.cpu!==cpu){cpu=d.options.cpu;aiAction={};$('opponent').textContent=cpu?'Use keyboard P2':'Use CPU P2'}return}
 if(d?.type!=='motion')return;
 cameraLive=d.tracked===true&&d.calibrated===true;cameraX=Number(d.x)||0;cameraMove=['advance','retreat','neutral'].includes(d.move)?d.move:null;cameraGuard=cameraLive&&d.guard===true;
 if(!cameraLive){attackPending=null;ext[0]={}}
 else if(d.shot&&d.shot.id>lastShot){lastShot=d.shot.id;attackPending={power:THREE.MathUtils.clamp(Number(d.shot.power)||.65,.15,1),at:performance.now()}}
 $('motionStatus').textContent=cameraLive?'LIVE · '+(cameraGuard?'Shield raised':'Camera controls'):'Tracking paused · return to frame';
});

function resetRound(){remaining=60;players.forEach((p,i)=>{p.hp=100;p.x=i===0?-1.8:1.8;p.face=i===0?1:-1;p.guard=false;p.held={};p.shake=0;p.blockRecoil=0;setState(p,'idle');p.root.position.set(p.x,0,0);p.model.rotation.y=p.face*Math.PI/2});phase='countdown';phaseTime=3;lastCount=0;attackPending=null;$('notice').textContent='3';$('round').textContent='ROUND '+round;updateHUD()}
function resetMatch(){wins=[0,0];round=1;resetRound()}
function updateHUD(){players.forEach((p,i)=>{$('hp'+i).style.width=p.hp+'%';$('wins'+i).textContent=wins[i];$('state'+i).textContent=p.state==='guard'?'SHIELD READY':p.state.replace('_',' ').toUpperCase()});$('clock').textContent=Math.ceil(remaining)}
function spark(x,blocked){const group=new THREE.Group();group.position.set(x,1.05,.25);for(let i=0;i<9;i++){const m=new THREE.Mesh(new THREE.SphereGeometry(.055,6,5),new THREE.MeshBasicMaterial({color:blocked?0x81d7ff:0xffe295}));m.userData.v=new THREE.Vector3(Math.cos(i*2.4)*2,Math.sin(i*2.4)*2,.3);group.add(m)}scene.add(group);effects.push({group,t:.28})}
function endRound(winner){phase='end';phaseTime=3; if(winner!==null){wins[winner]++;if(players[1-winner].hp<=0)setState(players[1-winner],'defeat',3);setState(players[winner],'idle');sound(wins[winner]>=2?'win':'round')}if(winner===null)sound('draw');$('notice').textContent=winner===null?'DRAW':config[winner].name.toUpperCase()+' WINS!';updateHUD()}
// Weapon reach measured from evaluated Blender mesh during the strike, in arena units.
// A 2.5D body envelope accounts for the opponent's torso and armour.
const attackReachProfiles=[[[0.333333, 0.3821], [0.366667, 0.7538], [0.4, 1.9984], [0.433333, 1.9252], [0.466667, 1.372], [0.5, 0.8322]], [[0.333333, 0.2913], [0.366667, 0.7037], [0.4, 2.0984], [0.433333, 2.1152], [0.466667, 0.97], [0.5, 0.8638]]];
// Seconds left in a 1 s swing once the strike (0.33–0.5 s) is over: the recovery a camera combo may cut.
const COMBO_RECOVERY=.45;
function strikeReach(p,t){
 const a=attackReachProfiles[p.i];
 if(t<a[0][0]||t>a[a.length-1][0])return 0;
 for(let i=1;i<a.length;i++)if(t<=a[i][0]){
  const u=(t-a[i-1][0])/(a[i][0]-a[i-1][0]);
  return THREE.MathUtils.lerp(a[i-1][1],a[i][1],u)+.34;
 }
 return 0;
}
function update(dt){if(!ready)return;
 // Without live tracking the match waits, but the scene keeps animating so a restart shows at once.
 if(!cameraLive){}
 else if(phase==='countdown'){phaseTime-=dt;const count=Math.ceil(phaseTime);$('notice').textContent=phaseTime>0?count:'GO!';if(phaseTime<=0){sound('go');phase='fight';phaseTime=.65}else if(count!==lastCount){lastCount=count;sound('count')}}
 else if(phase==='fight'){phaseTime-=dt;if(phaseTime<=0)$('notice').textContent='';if(!practice)remaining=Math.max(0,remaining-dt);
 aiClock-=dt;if(cpu&&aiClock<=0){const p=players[1],o=players[0],gap=Math.abs(p.x-o.x);aiClock=.25+Math.random()*.3;aiAction={guard:o.state==='attack'&&gap<2.2&&Math.random()<.65,attack:gap<1.9&&p.state!=='attack'&&Math.random()<.65}}const commands=players.map(p=>inputs(p.i));const hits=[];
 players.forEach((p,i)=>{const a=commands[i],other=players[1-i];p.face=other.x>=p.x?1:-1;const chain=a.combo&&p.state==='attack'&&p.time<=COMBO_RECOVERY,locked=!chain&&['attack','dodge','hit_reaction','defeat'].includes(p.state);p.guard=false;
 if(locked){p.time-=dt;if(p.state==='attack'&&!p.hit){const reach=strikeReach(p,1-p.time);if(reach>0&&Math.abs(p.x-other.x)<=reach&&other.state!=='dodge'){p.hit=true;hits.push([p,other])}}
 if(p.state==='dodge'&&p.time>.9)p.x-=p.face*dt*1.45;if(p.time<=0&&p.state!=='defeat')setState(p,'idle')}
 else if(a.attack&&!p.held.attack){p.attackPower=a.power??.65;setState(p,'attack',1);sound('swing',p.attackPower)}
 else if(a.dodge&&!p.held.dodge){setState(p,'dodge',1.45);sound('dodge')}
 else if(a.guard){p.guard=true;if(p.state!=='guard')setState(p,'guard')}
 else {const v=(a.right?1:0)-(a.left?1:0);const backwards=v*p.face<0;const target=backwards?'retreat':'run';const speed=backwards?.90:1.65;const travel=a.target===undefined?speed*dt:Math.min(speed*dt,Math.abs(a.target-p.x));const nextX=THREE.MathUtils.clamp(p.x+v*travel,-2.75,2.75);if(v&&Math.abs(nextX-p.x)>1e-6&&(!(!backwards&&Math.abs(other.x-p.x)<=.801))){p.x=nextX;if(p.state!==target)setState(p,target)}else if(p.state!=='idle')setState(p,'idle')}
 p.held=a;p.x=THREE.MathUtils.clamp(p.x,-2.75,2.75)});
 for(const [p,o] of hits){const blocked=o.guard;const damage=Math.round(6+14*(p.attackPower??.43));if(!practice)o.hp=Math.max(0,o.hp-(blocked?Math.max(1,Math.round(damage*.25)):damage));o.x=THREE.MathUtils.clamp(o.x+p.face*(blocked?.08:.28),-2.75,2.75);if(blocked){play(o,'block_impact');o.blockRecoil=.33}else{setState(o,'hit_reaction',.7);o.shake=.18}spark(o.x-p.face*.24,blocked);sound(blocked?'block':'hit',p.attackPower??.43)}
 const l=players[0],r=players[1];if(r.x-l.x<.8){let m=(l.x+r.x)/2;l.x=Math.max(-2.75,m-.4);r.x=Math.min(2.75,m+.4);if(r.x-l.x<.8){if(l.x===-2.75)r.x=l.x+.8;else l.x=r.x-.8}}
 if(l.hp<=0||r.hp<=0||remaining<=0)endRound(l.hp===r.hp?null:l.hp>r.hp?0:1);
 }else if(phase==='end'){phaseTime-=dt;if(phaseTime<=0){if(Math.max(...wins)>=2){phase='match';$('notice').textContent=config[wins[0]>wins[1]?0:1].name.toUpperCase()+'\nCHAMPION!'}else{round++;resetRound()}}}
 players.forEach(p=>{p.blockRecoil=Math.max(0,p.blockRecoil-dt);const recoil=p.blockRecoil/.33;p.root.position.x=p.x-p.face*.085*Math.sin(Math.PI*recoil);p.model.rotation.y=p.face*Math.PI/2;p.mixer.update(dt);p.shake=Math.max(0,p.shake-dt);p.root.position.z=p.shake?Math.sin(p.shake*90)*.06:0});
 for(let i=effects.length-1;i>=0;i--){const e=effects[i];e.t-=dt;e.group.children.forEach(m=>{m.position.addScaledVector(m.userData.v,dt);m.scale.setScalar(Math.max(0,e.t/.28))});if(e.t<=0){scene.remove(e.group);e.group.children.forEach(m=>{m.geometry.dispose();m.material.dispose()});effects.splice(i,1)}}updateHUD()
}
window.fightController={setInput(player,input){if(player!==0&&player!==1)return false;ext[player]=Object.fromEntries(['left','right','attack','guard','dodge'].map(k=>[k,!!input[k]]));return true},clear(player){ext[player]={}},state(){return {ready,paused,cameraMove,phase,remaining,round,cameraLive,cpu,wins:[...wins],players:players.map(p=>({hp:p.hp,x:p.x,state:p.state,clip:p.current?.getClip().name,animationTime:p.current?.time,animations:Object.keys(p.actions)}))}},restart(){if(ready)resetMatch()}};
async function init(){try{const [arena,...fighters]=await Promise.all([loader.loadAsync('./assets/arenas/medieval-village.glb'),...config.map(c=>loader.loadAsync('./assets/characters/'+c.url+'.glb'))]);scene.add(arena.scene);fighters.forEach((g,i)=>players.push(makePlayer(g,i)));ready=true;resetMatch();parent.postMessage({channel:'motion-games',type:'ready',game:'fight'},location.origin)}catch(e){console.error(e);$('notice').textContent='Unable to load arena.\nCheck local assets.'}}
if(manualTest)window.fightController.advance=(seconds)=>{for(let i=0;i<Math.ceil(seconds*60);i++)update(1/60);renderer.render(scene,camera);return window.fightController.state()};
let lastRender=0;
function frame(t){if(fpsCap&&t-lastRender<1000/fpsCap-2){requestAnimationFrame(frame);return}lastRender=t;let elapsed=Math.min(.5,Math.max(0,(t-last)/1000));last=t;if(!manualTest&&!paused){while(elapsed>0){const dt=Math.min(1/60,elapsed);update(dt);elapsed-=dt}}renderer.render(scene,camera);requestAnimationFrame(frame)}requestAnimationFrame(frame);init();