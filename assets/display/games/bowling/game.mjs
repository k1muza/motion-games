import {createReadyVisibility} from './ready-visibility.mjs';
import {frameDelta,advanceDelivery,runFixedSteps} from './frame-pacing.mjs';
import {tvPixelRatio,nextTvLevel} from './tv-quality.mjs';
import {gameAudio} from '../../audio.js';
import {createConfetti} from './showtime.mjs';
import {createTrajectoryGuide} from './trajectory-guide.mjs';
import {MODES,BUMPER,assistedShot,feedback} from './family.mjs';
import {selectBowlingController,isAuthorizedBowlingAction,acceptBowlingTurnOnce} from '../../bowling-authority.mjs';
import * as T from '../../vendor/three/build/three.module.js';
import {buildVenue} from './venue.mjs';
import {woodMaterial,lighting,contactShadow} from './visuals.mjs?v=2-shadow-profile';
import {createBowler as createProceduralBowler,CHARACTERS,handedness} from './characters.mjs';
let useRigged=new URLSearchParams(location.search).get('rigged')!=='0',createBowler=createProceduralBowler;if(useRigged){try{createBowler=(await import('./rigged-characters.mjs?v=21-ik')).createBowler;}catch(error){useRigged=false;console.warn('Imported bowler assets unavailable; using fallback',error);}}
import {Sim,rack,DT,LANE,PIN_PROFILE,frameDone,resetRack,scoring,clamp} from './physics3d.mjs';
const $=id=>document.getElementById(id);
const scene=new T.Scene();scene.background=new T.Color(0x4c4037);scene.fog=new T.Fog(0x4c4037,22,48);
const camera=new T.PerspectiveCamera(48,innerWidth/innerHeight,.05,80);
let renderer;try{renderer=new T.WebGLRenderer({antialias:true,powerPreference:'high-performance'});}catch(e){$('error').style.display='block';$('error').textContent='WebGL unavailable: '+e.message;throw e;}
const graphicsParams=new URLSearchParams(location.search);
const tvQuality=graphicsParams.get('quality')==='tv';
const shadowOverride=graphicsParams.get('shadows');
const dynamicShadows=shadowOverride==='full'||(!tvQuality&&shadowOverride!=='contact');
let tvLevel=0,tvRequestedLevel=0,tvSlowWindows=0,tvWindowStart=null,tvSamples=[];
function resizeRenderer(){
 const ratio=tvQuality?tvPixelRatio(innerWidth,innerHeight,devicePixelRatio,tvLevel):Math.min(devicePixelRatio,1.5);
 renderer.setPixelRatio(ratio);renderer.setSize(innerWidth,innerHeight);
}
resizeRenderer();renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.12;$('game').append(renderer.domElement);
const mat=(c,r=.45,m=0)=>new T.MeshStandardMaterial({color:c,roughness:r,metalness:m});
const navy=mat(0x3b3837),teal=mat(0x7b6653),orange=mat(0xa7754d),cream=mat(0xd5b58c),dark=mat(0x302e2e),white=mat(0xf6f0e5,.25),red=mat(0xa52e28,.3),blue=mat(0x235d88,.22,.25);
const glow=new T.MeshStandardMaterial({color:0xffd294,emissive:0xffb75b,emissiveIntensity:.85});
const aqua=new T.MeshStandardMaterial({color:0x60f0d4,emissive:0x16c5b2,emissiveIntensity:.8});
const laneWood=woodMaterial();const woods=[0xc19261,0xc69966,0xcca170,0xc79a67,0xcba06c].map(c=>mat(c,.26));
function box(x,y,z,w,h,l,m){let r=Math.min(.065,w*.17,h*.17,l*.17),geo;if(r>.018&&h<1.8&&l<2.5){geo=new T.BoxGeometry(w,h,l,4,4,4);let a=geo.attributes.position;for(let i=0;i<a.count;i++){let q=new T.Vector3(a.getX(i),a.getY(i),a.getZ(i)),c=q.clone().clamp(new T.Vector3(-w/2+r,-h/2+r,-l/2+r),new T.Vector3(w/2-r,h/2-r,l/2-r)),d=q.sub(c).normalize().multiplyScalar(r).add(c);a.setXYZ(i,d.x,d.y,d.z);}geo.computeVertexNormals();}else geo=new T.BoxGeometry(w,h,l);const o=new T.Mesh(geo,m);o.position.set(x,y,-z);o.castShadow=h>.025&&y<2.2;o.receiveShadow=true;scene.add(o);return o;}
const resinCache=new Map(),ballGeometry=new T.SphereGeometry(.108,48,32);
function ballMesh(m){let key=m.color.getHex();if(!resinCache.has(key)){let resin=new T.MeshPhysicalMaterial({color:key,roughness:.13,metalness:0,clearcoat:1,clearcoatRoughness:.045,ior:1.5,envMapIntensity:1.15});resin.name='Polished bowling resin';resinCache.set(key,resin);}let o=new T.Mesh(ballGeometry,resinCache.get(key));o.castShadow=true;o.receiveShadow=true;return o;}
const profile=PIN_PROFILE.map(p=>new T.Vector2(...p));
const pg=new T.LatheGeometry(profile,24),ringGeo=new T.CylinderGeometry(.026,.028,.014,24);
function pinMesh(){let g=new T.Group();g.add(new T.Mesh(pg,white));for(let y of [.27,.295]){let r=new T.Mesh(ringGeo,red);r.position.y=y;g.add(r);}g.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;}});return g;}
// Decorative racks never move. Instance per lane to preserve culling and leave
// the active rack's individual meshes, transforms and physics untouched.
function staticRack(x){
 const pins=rack(),bodies=new T.InstancedMesh(pg,white,pins.length),rings=new T.InstancedMesh(ringGeo,red,pins.length*2),matrix=new T.Matrix4();
 for(let i=0;i<pins.length;i++){
  const p=pins[i];bodies.setMatrixAt(i,matrix.makeTranslation(x+p.x,0,-p.z));
  for(let j=0;j<2;j++)rings.setMatrixAt(i*2+j,matrix.makeTranslation(x+p.x,[.27,.295][j],-p.z));
 }
 for(const mesh of [bodies,rings]){
  mesh.name='Decorative rack';mesh.castShadow=true;mesh.receiveShadow=true;
  mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingBox();mesh.computeBoundingSphere();scene.add(mesh);
 }
}
function sign(text,x,y,z,w,h){let c=document.createElement('canvas');c.width=1024;c.height=256;let ctx=c.getContext('2d');ctx.fillStyle='#302b29';ctx.fillRect(0,0,1024,256);ctx.strokeStyle='#9e805d';ctx.lineWidth=5;ctx.strokeRect(12,12,1000,232);ctx.fillStyle='#f3d4a4';ctx.font='900 106px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,512,128);const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;let o=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:t}));o.position.set(x,y,-z);scene.add(o);}
lighting(scene,renderer,{dynamicShadows});
box(0,-.26,(LANE.deckEnd-6.5)/2,9,.24,LANE.deckEnd+6.5,navy);const laneLen=LANE.deckEnd-LANE.deckStart,laneMid=(LANE.deckEnd+LANE.deckStart)/2;
for(let li=-2;li<=2;li++){let x=li*1.524;box(x,-.055,laneMid,1.054,.11,laneLen,laneWood);for(let s of [-1,1]){box(x+s*LANE.gutterX,LANE.gutterY,laneMid,LANE.gutterWidth,LANE.gutterHeight,laneLen,dark);box(x+s*LANE.dividerX,LANE.dividerY,laneMid,LANE.dividerWidth,LANE.dividerHeight,laneLen,teal);}box(x,-.05,-2.4,1.5,.1,4.8,laneWood);box(x,.006,0,1.054,.008,.032,dark);for(let j=-3;j<=3;j++)box(x+j*.105,.007,4.4+Math.abs(j)*.18,.021,.008,.095,dark);if(li)staticRack(x);}
for(let li=-2;li<=2;li++)for(let side of [-1,1]){if((li===-1&&side===1)||(li===1&&side===-1)||(li===-2&&side===1)||(li===2&&side===-1))continue;box(li*1.524+side*LANE.dividerX,(LANE.kickHeight+LANE.pitFloor)/2,(LANE.kickStart+LANE.kickEnd)/2,LANE.kickWidth,LANE.kickHeight-LANE.pitFloor,LANE.kickEnd-LANE.kickStart,teal);}
const bumpers=new T.Group();scene.add(bumpers);for(let side of [-1,1]){let b=BUMPER;let m=box(side*b.x,b.y,(b.start+b.end)/2,b.width,b.height,b.end-b.start,mat(0xe1a449,.32));bumpers.add(m);}bumpers.visible=false;
const venue=buildVenue(scene,{lane:LANE,ballMesh,ballMats:[blue,orange,mat(0x476759,.28),red],sign});
const sweepBar=new T.Group(),sweepMat=mat(0x8b765f,.56);scene.add(sweepBar);sweepBar.add(box(0,.105,0,1.052,.36,.07,sweepMat));for(let side of [-1,1])sweepBar.add(box(side*.645,-.04,0,.21,.25,.07,sweepMat));sweepBar.position.set(0,.65,-17.5);sweepBar.visible=false;const bowler=createBowler(scene),ballShade=contactShadow(scene,.19,.65);let pinShades=[];let deliveryInput=null,deliveryTime=0;const ball=ballMesh(blue);scene.add(ball);const stripe=new T.Mesh(new T.TorusGeometry(.101,.005,8,32),cream);ball.add(stripe);stripe.rotation.x=Math.PI/2;
const line=new T.Line(new T.BufferGeometry(),new T.LineDashedMaterial({color:0xffffa4,dashSize:.18,gapSize:.12,transparent:true,opacity:.8}));scene.add(line);line.material.depthTest=false;line.renderOrder=3;
const readyVisibility=createReadyVisibility(bowler);
const footShades=dynamicShadows?[]:['L','R'].map(()=>contactShadow(scene,.22,.52)),footPoint=new T.Vector3();
function updateFootShadows(){
 if(!footShades.length)return;
 const athlete=bowler.roster[bowler.id];
 for(let j=0;j<footShades.length;j++){
  const shadow=footShades[j],bone=athlete.bones?.['foot_'+['L','R'][j]],foot=athlete.pose?.feet?.[j];
  if(bone)bone.getWorldPosition(footPoint);else if(foot)athlete.root.localToWorld(footPoint.copy(foot));else {shadow.visible=false;continue;}
  shadow.visible=true;shadow.position.set(footPoint.x,.009,footPoint.z);
  const height=Math.max(0,footPoint.y-.06),size=1+Math.min(.6,height);
  shadow.scale.set(size,size,1);shadow.material.opacity=.52*readyVisibility.opacity*Math.max(.12,1-height*1.5);
 }
}
const confetti3d=createConfetti(scene);let showtimeBurst=false,shotCameraStage="prep";
let predictedPath=[];const trajectoryGuide=createTrajectoryGuide('family',points=>{predictedPath=points;let pts=points.map(p=>new T.Vector3(p.x,.015,-p.z));line.geometry.dispose();line.geometry=new T.BufferGeometry().setFromPoints(pts);line.computeLineDistances();});
let lastGuide='',lastShadow=0,lastShadowKey='',lastTelemetry=0;let previousBall=null,previousPins=[],lastFrameMs=0;const cameraTarget=new T.Vector3(0,.15,-5.8),cameraGoal=new T.Vector3(),targetGoal=new T.Vector3(),rollGoal=new T.Vector3(),rollTarget=new T.Vector3(),tempQ=new T.Quaternion();let trackingProgress=0;// Keep independent snapshots for interpolation, but reuse them at 120 Hz.
function poseCopy(p,out={}){out.x=p.x;out.y=p.y??0;out.z=p.z;if(p.q){out.q??={};out.q.x=p.q.x;out.q.y=p.q.y;out.q.z=p.q.z;out.q.w=p.q.w;}else out.q=null;return out;}
function savePrevious(){previousBall=poseCopy(sim.ball,previousBall??{});for(let j=0;j<sim.pins.length;j++)previousPins[j]=poseCopy(sim.pins[j],previousPins[j]);previousPins.length=sim.pins.length;}function blendPose(o,a,b,t){o.position.set(T.MathUtils.lerp(a?.x??b.x,b.x,t),T.MathUtils.lerp(a?.y??b.y??0,b.y??0,t),-T.MathUtils.lerp(a?.z??b.z,b.z,t));if(b.q){let q=a?.q??b.q;o.quaternion.set(q.x,q.y,q.z,q.w);tempQ.set(b.q.x,b.q.y,b.q.z,b.q.w);o.quaternion.slerp(tempQ,t);}else o.quaternion.identity();}let resetTime=0,fullRackReset=false,characterPicker=false,previewPlayer=0,previewCut=false,characterClock=0,reactionClock=0,reactionMood=0,reactionCut=false;let characterChoices=['muku','jemima','muku','jemima'];try{let saved=JSON.parse(localStorage.getItem('sunset-strike-characters')||'null');if(Array.isArray(saved))characterChoices=characterChoices.map((id,i)=>CHARACTERS[saved[i]]?saved[i]:id);}catch{}const returnBall=ballMesh(blue);scene.add(returnBall);returnBall.visible=false;let pinObjects=[],pins=rack(),sim=null,phase='aim',players=[],player=0,nframes=3,practice=false,last=null,acc=0,notice=0,resultTimer=0,motionEpoch=0,lastMotionState='',motionGestureStage=0,motionGestureProgress=0,motionGesturePreview=0;
let modeChoices=['little','little','family','family'],bumperChoices=[true,true,false,false],setupOpen=false,soundChosen=false;try{let saved=JSON.parse(localStorage.getItem('sunset-family-v17')||'null');if(saved){modeChoices=modeChoices.map((v,i)=>MODES[saved.modes?.[i]]?saved.modes[i]:v);bumperChoices=bumperChoices.map((v,i)=>typeof saved.bumpers?.[i]==='boolean'?saved.bumpers[i]:v);}}catch{}
let setupDraft=null;
const activeMode=()=>players[player]?.mode||'little';const activeBumpers=()=>activeMode()==='little'||activeMode()==='family'&&!!players[player]?.bumpers;
let readyWorld=null,readyKey='';function prepareWorld(){let key=JSON.stringify([pins.map(p=>[p.id,p.x,p.z]),config()]);if(readyWorld&&key===readyKey)return;readyWorld?.dispose();readyWorld=new Sim(pins,config());readyKey=key;}
function loadPins(list){for(let o of pinObjects)scene.remove(o);for(let o of pinShades){scene.remove(o);o.geometry.dispose();o.material.dispose();}pins=list;pinObjects=list.map(p=>{let o=pinMesh();scene.add(o);return o;});pinShades=list.map(()=>contactShadow(scene,.115,.60));prepareWorld();}
function config(){return{bumpers:activeBumpers(),quick:activeMode()!=='pro',friction:+$('friction').value,restitution:+$('restitution').value,topple:+$('topple').value};}
for(let id of ['friction','restitution','topple'])$(id).addEventListener('change',()=>{if(phase==='aim')prepareWorld();});
function inputs(){return{x:+$('pos').value,angle:+$('aim').value,power:+$('power').value,spin:+$('spin').value};}
let matchEpoch=Date.now(),acceptedRemoteDeliveries=new Set(),acceptedRemoteAdvances=new Set(),acceptedRemoteDeliveryIds=new Set(),acceptedRemoteAdvanceIds=new Set();
let deliveryReceivedAt=null,receivedReleaseAgeMs=null,lastInteractionLatencyMs=null;
const originalNewMatch=newMatch;
newMatch=function(){matchEpoch++;acceptedRemoteDeliveries.clear();acceptedRemoteAdvances.clear();acceptedRemoteDeliveryIds.clear();acceptedRemoteAdvanceIds.clear();deliveryReceivedAt=null;receivedReleaseAgeMs=null;lastInteractionLatencyMs=null;return originalNewMatch();};
function newMatch(){clearTimeout(countTimer);confetti3d.clear();showtimeBurst=false;setupOpen=false;$('familySetup').hidden=true;characterClock=0;reactionClock=0;reactionCut=false;characterPicker=false;$('characterPicker').hidden=true;nframes=+$('frames').value;players=Array.from({length:+$('players').value},(_,i)=>({frames:[],streak:0,character:characterChoices[i],mode:modeChoices[i],bumpers:bumperChoices[i]}));player=0;practice=false;phase='aim';motionEpoch++;lastMotionState='';returnBall.visible=false;ball.visible=true;sweepBar.visible=false;sim?.dispose();sim=null;deliveryInput=null;deliveryTime=0;previousBall=null;previousPins=[];trackingProgress=0;loadPins(rack());$('next').hidden=true;$('throw').disabled=false;banner('READY','THE LANES ARE YOURS',1);cue('intro',{players:players.length,rematch:hadMatch});hadMatch=true;update();}
function current(){let p=players[player];if(!p.frames.length||frameDone(p.frames.at(-1),p.frames.length===nframes)){if(p.frames.length<nframes)p.frames.push([]);}return p.frames.at(-1);}
function announceMotionState(){if(!embedded)return;const value={phase,mode:activeMode(),player,epoch:matchEpoch*1000+motionEpoch,matchEpoch,turnEpoch:motionEpoch,interactionLatencyMs:lastInteractionLatencyMs,ready:phase==='aim'&&!setupOpen&&!characterPicker};const key=JSON.stringify(value);if(key===lastMotionState)return;lastMotionState=key;tell('bowling-state',{state:value});}
function update(){document.body.dataset.phase=phase;window.refreshReadouts?.();let mode=activeMode(),kid=mode==='little';bumpers.visible=activeBumpers();$('modeLabel').textContent=MODES[mode].name;$('familyBtn').disabled=phase!=='aim'&&phase!=='over';document.querySelectorAll('.control').forEach(el=>{let id=el.querySelector('input')?.id;el.hidden=mode==='family'&&['pos','spin'].includes(id);});$('kidHint').hidden=!kid||phase!=='aim';$('throw').textContent=phase==='over'?'PLAY AGAIN':kid?'🎳 BOWL!':'BOWL';$('throw').disabled=setupOpen||characterPicker||!['aim','over'].includes(phase);$('charactersBtn').textContent='Bowler: '+CHARACTERS[players[player]?.character||'muku'].name;$('charactersBtn').disabled=phase!=='aim';let p=players[player],f=p.frames.at(-1)||[],s=scoring(p.frames,nframes);$('board').innerHTML='<div class="muted">PLAYER '+(player+1)+' / '+players.length+' • '+CHARACTERS[p.character||'muku'].name+' · '+MODES[mode].name+' · '+(practice?'PRACTICE':nframes+' frames')+'</div><div class="score">'+(mode==='little'?p.frames.flat().reduce((a,b)=>a+b,0):s.total)+' <span class="muted">'+(mode==='little'?'pins down':'PTS')+(mode!=='little'&&s.sums.some(v=>v===null)?' · bonus pending':'')+'</span></div>'+(mode==='little'?'<div class="muted">Bowling score: '+s.total+'</div>':'')+'<div class="frames">'+Array.from({length:nframes},(_,i)=>{let a=p.frames[i]||[];let marks=a.map((v,j)=>v===10?'X':j&&a[j-1]!==10&&a[j-1]+v===10?'/':v===0?'–':v).join(' ');return '<div class="frame '+(i===Math.max(0,p.frames.length-1)?'active':'')+'">'+(i+1)+'<br>'+ (marks||'·')+'<br>'+(mode==='little'?(a.length?a.reduce((x,y)=>x+y,0):'–'):(s.sums[i]??'–'))+'</div>';}).join('')+'</div>';$('status').textContent=phase==='aim'?(kid?'Aim your shot · Bumpers on':'Aim your shot · Space to bowl'):phase==='delivery'?'DELIVERY…':phase==='sweeping'?'CLEARING THE DECK…':phase==='resetting'?'BALL RETURN • READYING PINS…':phase==='rolling'?'Watch the pins':phase==='result'?(MODES[mode].auto?'GREAT EFFORT • GET READY':'Space to continue'):'MATCH COMPLETE';announceMotionState();}
function banner(t,sub='',sec=1.5){$('banner').classList.remove('reactionBanner');$('banner').innerHTML='<span class="resultWord">'+t+'</span><small>'+sub+'</small>';$('banner').style.opacity=1;notice=performance.now()+sec*1000;}
// Audio lives in the shared engine (../../audio.js + ../../bowling-audio.js): on the TV the shell plays it,
// standalone it runs here. The game only reports what happened; ?test=1 keeps it silent.
const sfx=gameAudio('bowling',{test:new URLSearchParams(location.search).has('test')});let sound=true,rollTimer=0,hadMatch=false,countTimer=0;
// Embedded, the shell ignores cues until the game has said it is ready, so the opening count-in waits for that.
let announced=false,heldIntro=null;
function cue(kind,data={}){if(sfx.embedded&&!announced){if(kind==='intro')heldIntro=data;return;}sfx.cue(kind,data);}
$('sound').textContent='Sound off';$('sound').onclick=()=>{soundChosen=true;sound=!sound;sfx.setMuted(!sound);if(sound)sfx.unlock();$('sound').textContent=sound?'Sound off':'Sound on';};
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
// Streaks keep climbing past the turkey, and the band climbs with them.
function streakTitle(k){return k>=12?'PERFECT GAME!':k>=6?'HOT STREAK!':k===5?'FIVE-BAGGER!':k===4?'FOUR-BAGGER!':k===3?'TURKEY!':k===2?'DOUBLE!':'STRIKE!';}
// The roll about to be bowled belongs to the player's last frame.
function inFinalFrame(p){if(practice||!p)return false;let f=p.frames.at(-1);return p.frames.length===nframes&&!frameDone(f,true)||p.frames.length===nframes-1&&(!f||frameDone(f,false));}
// Open frames are counted up one pin at a time, in step with the climbing notes from the audio.
function countUp(n,make){clearTimeout(countTimer);let k=0;banner(...make(0),2.8);const step=()=>{k++;banner(...make(k),2.8);if(!reducedMotion)$('banner').querySelector('.resultWord')?.animate([{transform:'scale(1.14)'},{transform:'scale(1)'}],{duration:150,easing:'ease-out'});if(k<n)countTimer=setTimeout(step,90);};countTimer=setTimeout(step,150);}
function start(input=inputs(),motionStartTime=null){if(phase!=='aim'||characterPicker||setupOpen)return;sfx.unlock();current();deliveryInput=assistedShot(activeMode(),input,pins);deliveryTime=Number.isFinite(motionStartTime)?clamp(motionStartTime,0,.60):0;sim?.dispose();prepareWorld();sim=readyWorld;readyWorld=null;readyKey='';phase='delivery';motionGestureStage=0;motionGestureProgress=0;$('throw').disabled=true;line.visible=false;update();}
function finish(){showtimeBurst=false;reactionClock=0;reactionCut=false;let p=players[player],mode=activeMode(),final=inFinalFrame(p),f=current(),n=sim.pins.filter(x=>x.down).length;f.push(n);let strike=n===10&&(f.length===1||f.length>1&&(f[f.length-2]===10||f.length===3&&f[0]+f[1]===10)),spare=!strike&&(f.length===2&&f[0]+f[1]===10||f.length===3&&f[0]===10&&f[1]<10&&f[1]+f[2]===10);
 let little=mode==='little',[title,sub]=little?feedback(n):[n+' PINS',n===0?'SHAKE IT OFF • NEXT SHOT':'NICE ROLL'];
 if(strike){p.streak++;title=streakTitle(p.streak);sub=p.streak>=2?p.streak+' STRIKES IN A ROW':'ALL TEN DOWN';}else{p.streak=0;if(spare){title='SPARE!';sub='CLEAN FINISH';}}
 cue('result',{pins:n,strike,spare,streak:p.streak,mode,player,final,players:players.length});
 reactionMood=strike?1:spare?.85:n===0?0:.35+n*.04;pins=sim.pins.filter(x=>!x.down);phase='result';
 if(strike||spare||n===0)banner(title,little&&!strike&&!spare?'0 PINS • '+sub:sub,strike||spare?5.4:2.8);
 else countUp(n,k=>little?[title,k+' '+(k===1?'PIN':'PINS')+' • '+sub]:[k+' PINS',sub]);
 $('next').hidden=false;resultTimer=performance.now()+(strike||spare?5200:1700+n*90);if(strike||spare)celebrate(strike?Math.min(70,40+10*(p.streak-1)):23);update();}
function advance(){if(phase!=='result')return;clearTimeout(countTimer);cue('sweep');confetti3d.clear();$('banner').style.opacity=0;$('banner').classList.remove('reactionBanner');reactionCut=false;previewCut=true;sim.beginSweep();sweepBar.visible=true;phase='sweeping';acc=0;$('next').hidden=true;update();}
function completeAdvance(){if(phase!=='sweeping')return;sweepBar.visible=false;fullRackReset=false;let p=players[player],f=p.frames.at(-1),lastFrame=p.frames.length===nframes;if(practice){loadPins(rack().filter(x=>[6,9].includes(x.id)));p.frames=[];}else if(frameDone(f,lastFrame)){let next=-1;for(let i=1;i<=players.length;i++){let j=(player+i)%players.length,q=players[j];if(q.frames.length<nframes||!frameDone(q.frames.at(-1),true)){next=j;break;}}if(next<0){phase='over';$('next').hidden=true;$('throw').disabled=true;let scores=players.map(q=>scoring(q.frames,nframes).total);let best=Math.max(...scores),winners=scores.map((v,i)=>v===best?i+1:null).filter(Boolean);
 let key='sunset-strike-best-'+nframes,saved=0;try{saved=+localStorage.getItem(key)||0;}catch{}let highScore=best>0&&best>saved;if(highScore)try{localStorage.setItem(key,String(best));}catch{}
 banner(highScore?'NEW HIGH SCORE!':'GREAT GAME!',(winners.length>1?'IT’S A TIE • ':players.length>1?'PLAYER '+winners[0]+' • ':'')+best+' POINTS'+(highScore&&saved?' • BEAT '+saved:''),30);cue('victory',{players:players.length,winner:winners.length===1?winners[0]:0,score:best,highScore});celebrate(highScore?70:55);update();return;}if(next!==player&&players.length>1)cue('turn',{player:next});player=next;loadPins(rack());fullRackReset=true;}else if(resetRack(f,lastFrame)){loadPins(rack());fullRackReset=true;}else loadPins(pins.map(x=>({...x,y:0,q:{x:0,y:0,z:0,w:1},vx:0,vz:0})));sim?.dispose();sim=null;previousBall=null;previousPins=[];trackingProgress=0;phase='resetting';cue('reset');resetTime=0;returnBall.visible=true;ball.visible=false;$('throw').disabled=true;$('next').hidden=true;update();}
$('throw').onclick=()=>phase==='over'?newMatch():start({...inputs(),auto:true});$('next').onclick=advance;$('restart').onclick=newMatch;$('split').onclick=()=>{newMatch();practice=true;loadPins(rack().filter(p=>[6,9].includes(p.id)));update();};$('labBtn').onclick=()=>$('lab').classList.toggle('open');$('theme').onchange=()=>{let c={Sunset:[0x3b3837,0x7b6653,0xa7754d,0xd5b58c],Cosmic:[0x17133f,0x652cc8,0x0ca9dc,0x8c7cde],Resort:[0x255748,0x2f9572,0xe6a84a,0xf1d8a0]}[$('theme').value];venue.userData.applyTheme($('theme').value);[navy,teal,orange,cream].forEach((m,i)=>m.color.setHex(c[i]));};
function celebrate(n){let layer=$('confetti');layer.replaceChildren();for(let j=0;j<n;j++){let el=document.createElement('i');el.style.setProperty('--x',Math.random()*100+'%');el.style.setProperty('--d',Math.random()*.5+'s');el.style.setProperty('--r',Math.random()*720+'deg');el.style.background=['#ffd06d','#77e5bd','#f18d68','#fff4d7'][j%4];layer.append(el);} }
function renderSetup(){let rows=$('playerModes');rows.replaceChildren();for(let i=0;i<+$('players').value;i++){let row=document.createElement('div');row.className='playerSetup';let label=document.createElement('strong');label.textContent='Player '+(i+1);let select=document.createElement('select');select.setAttribute('aria-label','Player '+(i+1)+' difficulty');for(let [id,m] of Object.entries(MODES)){let o=document.createElement('option');o.value=id;o.textContent=m.name;select.append(o);}select.value=modeChoices[i];let check=document.createElement('label');let input=document.createElement('input');input.type='checkbox';input.checked=bumperChoices[i];input.disabled=modeChoices[i]!=='family';check.append(input,' Bumpers');check.hidden=modeChoices[i]!=='family';select.onchange=()=>{modeChoices[i]=select.value;renderSetup();};input.onchange=()=>bumperChoices[i]=input.checked;let character=document.createElement('select');character.setAttribute('aria-label','Player '+(i+1)+' character');for(let [id,c] of Object.entries(CHARACTERS)){let o=document.createElement('option');o.value=id;o.textContent=c.name;character.append(o);}character.value=characterChoices[i];character.onchange=()=>characterChoices[i]=character.value;row.append(label,character,select,check);rows.append(row);}}
function openSetup(){if(!['aim','over'].includes(phase))return;setupDraft={modes:[...modeChoices],bumpers:[...bumperChoices],characters:[...characterChoices],players:$('players').value,frames:$('frames').value};setupOpen=true;$('familySetup').hidden=false;renderSetup();update();}
function closeSetup(){if(setupDraft){modeChoices=setupDraft.modes;bumperChoices=setupDraft.bumpers;characterChoices=setupDraft.characters;$('players').value=setupDraft.players;$('frames').value=setupDraft.frames;setupDraft=null;}setupOpen=false;$('familySetup').hidden=true;update();}
$('familyBtn').onclick=openSetup;$('closeSetup').onclick=closeSetup;$('players').onchange=renderSetup;$('startFamily').onclick=()=>{setupDraft=null;try{localStorage.setItem('sunset-family-v17',JSON.stringify({modes:modeChoices,bumpers:bumperChoices}));localStorage.setItem('sunset-strike-characters',JSON.stringify(characterChoices));}catch{}newMatch();};
function refreshCharacterPicker(){
 $('characterPlayer').replaceChildren(...players.map((p,i)=>{let o=document.createElement('option');o.value=i;o.textContent='Player '+(i+1);return o;}));
 $('characterPlayer').value=previewPlayer;
 let id=players[previewPlayer].character;
 document.querySelectorAll('[data-character]').forEach(b=>{let selected=b.dataset.character===id;b.classList.toggle('selected',selected);b.setAttribute('aria-pressed',selected?'true':'false');});
 $('characterCaption').textContent=CHARACTERS[id].name+' • '+(CHARACTERS[id].height*100).toFixed(0)+' cm';
}
function openCharacters(){if(phase!=='aim')return;characterPicker=true;previewCut=true;previewPlayer=player;$('characterPicker').hidden=false;$('throw').disabled=true;refreshCharacterPicker();}
function closeCharacters(){characterPicker=false;previewCut=true;$('characterPicker').hidden=true;$('throw').disabled=phase!=='aim';update();}
function chooseCharacter(id,index=previewPlayer){if(phase!=='aim'||!CHARACTERS[id]||!players[index])return false;players[index].character=id;characterChoices[index]=id;try{localStorage.setItem('sunset-strike-characters',JSON.stringify(characterChoices));}catch{}if(characterPicker)refreshCharacterPicker();update();lastShadowKey='';return true;}
$('charactersBtn').onclick=openCharacters;$('closeCharacters').onclick=closeCharacters;$('characterPlayer').onchange=e=>{previewPlayer=+e.target.value;refreshCharacterPicker();};document.querySelectorAll('[data-character]').forEach(b=>b.onclick=()=>chooseCharacter(b.dataset.character));
window.addEventListener('keydown',e=>{if(setupOpen){if(e.code==='Escape')closeSetup();return;}if(characterPicker){if(e.code==='Escape')closeCharacters();return;}if(e.target.matches('input,select,button'))return;if(e.code==='Space'){e.preventDefault();if(phase==='result')advance();else if(phase==='over')newMatch();else if(!e.repeat)start({...inputs(),auto:true});}if(e.code==='ArrowLeft'||e.code==='ArrowRight')$('pos').value=clamp(+$('pos').value+(e.code==='ArrowLeft'?-.025:.025),-.43,.43);});
let touch=null;renderer.domElement.style.touchAction='none';renderer.domElement.addEventListener('pointerdown',e=>{if(phase==='aim'&&!setupOpen&&!characterPicker)touch={x:e.clientX,y:e.clientY,t:performance.now()};});renderer.domElement.addEventListener('pointerup',e=>{if(!touch)return;let dy=touch.y-e.clientY,dx=e.clientX-touch.x,dt=Math.max(75,performance.now()-touch.t);touch=null;if(dy>(activeMode()==='little'?12:25)){let i=inputs();i.power=clamp(dy/dt*1.25,.12,1);i.angle=clamp(i.angle+dx/Math.max(dy,1)*.025,-.065,.065);start(i);}});
const embedded=parent!==window;let remoteShot=-1,remoteOptions='';
function tell(type,data={}){if(embedded)parent.postMessage({channel:'motion-games',game:'bowling',type,...data},location.origin);}
// Webcam lane position. A body is never still and the torso shifts as the arm swings, so the raw
// position is eased, finer near the centre, held inside a small dead band, and the ball leaves from
// where the bowler stood before the swing began rather than where the swing carried them.
const CAM_EASE=.3,CAM_BAND=.035,CAM_PRESWING=800,camLane={v:null,shown:0,t:0,hist:[]};
function cameraLane(x){let now=performance.now(),target=.43*Math.sign(x)*Math.min(1,Math.abs(x))**1.4;
 if(camLane.v==null)camLane.v=camLane.shown=target;else camLane.v+=(target-camLane.v)*(1-Math.exp(-Math.min(.25,(now-camLane.t)/1000)/CAM_EASE));
 camLane.t=now;camLane.shown=clamp(camLane.shown,camLane.v-CAM_BAND,camLane.v+CAM_BAND);
 camLane.hist.push({t:now,v:camLane.shown});while(camLane.hist.length&&camLane.hist[0].t<now-2000)camLane.hist.shift();return camLane.shown;}
function preSwingLane(age=0){let at=performance.now()-age-CAM_PRESWING,h=camLane.hist,pick=h[0];for(let e of h){if(e.t>at)break;pick=e;}return pick?pick.v:camLane.shown;}
// Phone motion check: a small phone that turns as the controller phone does, with its swing strength
// against the threshold (the gold mark), so players can see what the sensors detect.
let phoneVizTimer=0,phoneSwingTimer=0;
function showPhone(b){const el=$('phoneViz');if(!b||b.motion!==1){el.hidden=true;return;}
 el.hidden=false;el.style.top=Math.round($('board').getBoundingClientRect().bottom+10)+'px';
 // Phone axes (x right, y up, z out of the screen) drawn in CSS axes (y down): pitch and roll flip.
 $('pvPhone').style.transform=`rotateY(${b.yaw}rad) rotateX(${-b.pitch}rad) rotateZ(${-b.roll}rad)`;
 const e=b.energy||0,armed=b.armed===1;el.querySelector('.pvMeter b').style.width=Math.min(100,e/3*100)+'%';
 el.classList.toggle('armed',armed);el.classList.toggle('over',e>=1);
 $('pvLabel').textContent=armed?(e>=1?'Swing!':'Aim locked · swing!'):e>=1?'Swing seen · lock aim first':Math.abs(b.yaw)<.035&&Math.abs(b.pitch)<.035?'Phone centred':'Aiming';
 clearTimeout(phoneVizTimer);phoneVizTimer=setTimeout(()=>{el.hidden=true;},2000);}
function flashPhone(){const el=$('phoneViz');if(el.hidden)return;el.classList.add('swing');clearTimeout(phoneSwingTimer);phoneSwingTimer=setTimeout(()=>el.classList.remove('swing'),700);}
remoteControls=function(packet){
 const {mode,controllerSlot:inferredSlot,source}=selectBowlingController(packet,player);
 if(!source?.tracked||!source.calibrated){camLane.v=null;camLane.hist.length=0;motionGestureStage=0;motionGestureProgress=0;return;}
 const input=source.bowling,lane=input?null:cameraLane(Number(source.x)||0);
 if(source.pad)showPhone(input);
 if(input?.motion===1){motionGestureStage=clamp(Math.round(Number(input.gestureStage)||0),0,4);motionGestureProgress=clamp(Number(input.progress)||0,0,1);}
 else{motionGestureStage=0;motionGestureProgress=0;}
 if(phase==='aim'&&!setupOpen&&!characterPicker){
  $('pos').value=clamp(input?.x??lane,-.43,.43);
  if(input){$('aim').value=clamp(input.angle,-.065,.065);$('power').value=clamp(input.power,0,1);$('spin').value=clamp(input.motion===1&&activeMode()==='little'?0:input.spin,-1,1);}
  window.refreshReadouts?.();
 }
 const authorized=(packetSource,action,expectedPhase)=>isAuthorizedBowlingAction({
  packetSource,action,mode,controllerSlot:inferredSlot,player,matchEpoch,
  turnEpoch:motionEpoch,phase,expectedPhase,
 });
 for(const packetSource of [packet,packet.p2].filter(Boolean)){
  const advanceAction=packetSource.advance;
  if(activeMode()==='pro'&&authorized(packetSource,advanceAction,'result')){
   if(!acceptedRemoteAdvanceIds.has(advanceAction.deliveryId)&&
      acceptBowlingTurnOnce(acceptedRemoteAdvances,{matchEpoch,turnEpoch:motionEpoch,player})){
    acceptedRemoteAdvanceIds.add(advanceAction.deliveryId);advance();
   }
   return;
  }
 }
 for(const packetSource of [packet,packet.p2].filter(Boolean)){
  const shot=packetSource.shot;
  if(!authorized(packetSource,shot,'aim'))continue;
  const key=[matchEpoch,motionEpoch,player].join(':');
  if(acceptedRemoteDeliveryIds.has(shot.deliveryId)||acceptedRemoteDeliveries.has(key))continue;
  if(!input)$('pos').value=clamp(preSwingLane(Number(shot.age)||0),-.43,.43);
  if(packetSource.pad)flashPhone();
  start({...inputs(),power:clamp(shot.power,0,1)},input?.motion===1?motionGesturePreview:null);
  if(phase==='delivery'){
   acceptBowlingTurnOnce(acceptedRemoteDeliveries,{matchEpoch,turnEpoch:motionEpoch,player});
   acceptedRemoteDeliveryIds.add(shot.deliveryId);
   receivedReleaseAgeMs=shot.releaseAgeMs!=null&&Number.isFinite(Number(shot.releaseAgeMs))?clamp(Number(shot.releaseAgeMs),0,2000):null;
   deliveryReceivedAt=performance.now();
   lastInteractionLatencyMs=null;
   return;
  }
 }
};
function remoteControls(packet){if(!packet.tracked||!packet.calibrated){camLane.v=null;camLane.hist.length=0;motionGestureStage=0;motionGestureProgress=0;return;}let input=packet.bowling,lane=input?null:cameraLane(Number(packet.x)||0);if(packet.pad)showPhone(input);if(input?.motion===1){motionGestureStage=clamp(Math.round(Number(input.gestureStage)||0),0,4);motionGestureProgress=clamp(Number(input.progress)||0,0,1);}else{motionGestureStage=0;motionGestureProgress=0;}
 if(phase==='aim'&&!setupOpen&&!characterPicker){$('pos').value=clamp(input?.x??lane,-.43,.43);if(input){$('aim').value=clamp(input.angle,-.065,.065);$('power').value=clamp(input.power,0,1);$('spin').value=clamp(input.motion===1&&activeMode()==='little'?0:input.spin,-1,1);}window.refreshReadouts?.();}
 if(packet.shot&&Number.isFinite(packet.shot.id)&&packet.shot.id>remoteShot){remoteShot=packet.shot.id;if(packet.pad)flashPhone();if(phase==='result'&&activeMode()==='pro'){advance();return;}if(phase==='over'){newMatch();return;}if(phase==='aim'){if(!input)$('pos').value=clamp(preSwingLane(Number(packet.shot.age)||0),-.43,.43);start({...inputs(),power:clamp(packet.shot.power,0,1)},input?.motion===1?motionGesturePreview:null);}}}
window.addEventListener('message',e=>{if(e.source!==parent||e.origin!==location.origin||e.data?.channel!=='motion-games')return;let p=e.data.packet;if(!p)return;
 if(p.type==='motion')remoteControls(p);else if(p.type==='restart')newMatch();else if(p.type==='options'){let o=p.options||{},key=JSON.stringify(o);if(key===remoteOptions)return;remoteOptions=key;let n=clamp(Math.round(Number(o.players)||1),1,4);$('players').value=n;$('frames').value=o.frames===10?'10':'3';for(let i=0;i<n;i++){let mode=o.modes?.[i]??o.mode;modeChoices[i]=MODES[mode]?mode:'little';let char=o.characters?.[i];if(CHARACTERS[char])characterChoices[i]=char;bumperChoices[i]=modeChoices[i]!=='pro';}handedness.left=o.hand==='left';newMatch();}else if(p.type==='audio-state'){sound=!p.muted&&p.unlocked&&p.effects;$('sound').textContent=sound?'Sound off':'Sound on';}});
if(embedded){$('sound').hidden=true;}

const originalTick=tick;
tick=function(now){
 const wasDelivery=phase==='delivery';
 originalTick(now);
 if(wasDelivery&&phase==='rolling'&&deliveryReceivedAt!=null){
  if(Number.isFinite(receivedReleaseAgeMs))lastInteractionLatencyMs=receivedReleaseAgeMs+Math.max(0,performance.now()-deliveryReceivedAt);
  deliveryReceivedAt=null;receivedReleaseAgeMs=null;update();
 }
};

window.addEventListener('message',e=>{if(e.origin!==location.origin)return;let m=e.data;if(m?.type==='bowling-throw')start(m);});
// A small, allocation-free rolling window for frame pacing, plus cumulative stall counters.
const frameHistory=new Float32Array(120),animationHistory=new Float32Array(120);let animationMs=0,animationCursor=0,animationCount=0;let frameCursor=0,frameCount=0,longFrames=0,worstFrameMs=0,physicsSteps=0,physicsMs=0,renderSubmitMs=0,droppedPhysicsSeconds=0,clampedWallSeconds=0,physicsBudgetHits=0;
function simulateFrame(delta,sweeping){
 const began=performance.now();
 const result=runFixedSteps(acc,delta,DT,()=>{savePrevious();if(sweeping)sim.stepSweep();else sim.step();},()=>sweeping?sim.sweep.done:sim.done);
 acc=result.acc;physicsSteps+=result.steps;physicsMs+=performance.now()-began;droppedPhysicsSeconds+=result.droppedSeconds;
 if(result.droppedSeconds>0)physicsBudgetHits++;
}
function pacingStats(){
 const values=Array.from(frameHistory.subarray(0,frameCount)).sort((a,b)=>a-b),avg=values.length?values.reduce((a,b)=>a+b,0)/values.length:0;
 const animationValues=Array.from(animationHistory.subarray(0,animationCount)).sort((a,b)=>a-b);
 return{animationMs,animationP95Ms:animationValues.length?animationValues[Math.ceil(animationValues.length*.95)-1]:0,fps:avg?1000/avg:0,p95FrameMs:values.length?values[Math.ceil(values.length*.95)-1]:0,worstFrameMs,longFrames,physicsSteps,physicsMs,renderSubmitMs,droppedPhysicsSeconds,clampedWallSeconds,physicsBudgetHits};
}
// Downshift only between shots, not during release, ball travel or pin impact.
function updateTvQuality(now,raw){
 if(!tvQuality||document.hidden)return;
 if(tvWindowStart===null){tvWindowStart=now;return;}
 if(raw>0)tvSamples.push(raw*1000);
 if(now-tvWindowStart>=1800){
  if(tvSamples.length>=3){
   tvSamples.sort((a,b)=>a-b);
   const mean=tvSamples.reduce((sum,v)=>sum+v,0)/tvSamples.length;
   const p95=tvSamples[Math.ceil(tvSamples.length*.95)-1];
   if(tvRequestedLevel===tvLevel){
    const next=nextTvLevel(tvLevel,tvSlowWindows,mean,p95);
    tvRequestedLevel=next.level;tvSlowWindows=next.slowWindows;
   }
  }
  tvSamples.length=0;tvWindowStart=now;
 }
 if(tvRequestedLevel!==tvLevel&&(phase==='aim'||phase==='over')){
  tvLevel=tvRequestedLevel;resizeRenderer();tvSamples.length=0;tvWindowStart=now;
 }
}
document.addEventListener('visibilitychange',()=>{tvWindowStart=null;tvSamples.length=0;tvSlowWindows=0;});
let perfOverlay=null,perfOverlayAt=0;
if(graphicsParams.get('perf')==='1'){
 perfOverlay=document.createElement('pre');
 perfOverlay.setAttribute('aria-hidden','true');
 Object.assign(perfOverlay.style,{position:'fixed',top:'8px',left:'8px',zIndex:'100',margin:'0',padding:'8px',background:'#000c',color:'#fff',font:'13px monospace',pointerEvents:'none'});
 document.body.append(perfOverlay);
}
function updatePerfOverlay(now){
 if(!perfOverlay||now-perfOverlayAt<1000)return;
 perfOverlayAt=now;const s=pacingStats();
 perfOverlay.textContent=[(tvQuality?'TV':'Full')+' / '+(dynamicShadows?'dynamic':'contact')+' shadows',Math.round(s.fps)+' FPS | p95 '+s.p95FrameMs.toFixed(1)+' ms',renderer.domElement.width+' x '+renderer.domElement.height+' | '+renderer.info.render.calls+' calls','IK p95 '+s.animationP95Ms.toFixed(1)+' ms | physics '+s.physicsMs.toFixed(1)+' ms','Render submit '+s.renderSubmitMs.toFixed(1)+' ms | '+s.physicsBudgetHits+' budget hits'].join('\n');
}
function tick(now){requestAnimationFrame(tick);const {raw,dt}=frameDelta(now,last);lastFrameMs=raw*1000;
 if(last!==null){frameHistory[frameCursor]=lastFrameMs;frameCursor=(frameCursor+1)%frameHistory.length;frameCount=Math.min(frameCount+1,frameHistory.length);if(lastFrameMs>50)longFrames++;worstFrameMs=Math.max(worstFrameMs,lastFrameMs);clampedWallSeconds+=raw-dt;}
 last=now;updateTvQuality(now,raw);physicsSteps=0;physicsMs=0;characterClock+=dt;if(phase==='result')reactionClock+=dt;const previewTarget=phase==='aim'&&motionGestureStage>=1&&motionGestureStage<=3?motionGestureProgress*.58:0;motionGesturePreview+= (previewTarget-motionGesturePreview)*(1-Math.exp(-dt/.12));let rollingDt=dt;if(notice&&now>notice){$('banner').style.opacity=0;notice=0;}
if(phase==='delivery'){const delivery=advanceDelivery(deliveryTime,dt);deliveryTime=delivery.time;if(delivery.release){rollingDt=delivery.rollingDt;sim.throw(deliveryInput);savePrevious();acc=0;trackingProgress=0;phase='rolling';cue('release',{power:deliveryInput.power});update();}}else if(phase==='rolling'||phase==='result'){deliveryTime=Math.min(1.42,deliveryTime+dt);}
if(phase==='resetting'){resetTime+=dt*(MODES[activeMode()].auto?1.45:1);let u=T.MathUtils.smoothstep(resetTime,0,.9);returnBall.position.set(1.48,.83,1.58+u*.91);returnBall.rotation.x=u*8.4;if(resetTime>=1.05){returnBall.visible=false;ball.visible=true;phase='aim';motionEpoch++;$('throw').disabled=false;let pl=players[player],final=inFinalFrame(pl),firstOfFinal=final&&(pl.frames.length<nframes||!pl.frames.at(-1)?.length);cue('aim',{final});if(firstOfFinal)banner('FINAL FRAME',players.length>1?'PLAYER '+(player+1)+' • '+CHARACTERS[pl.character].name:'MAKE IT COUNT',1.6);else if(MODES[activeMode()].auto)banner('PLAYER '+(player+1),CHARACTERS[pl.character].name+' • YOUR TURN',1.2);update();}}
if(phase==='result'&&MODES[activeMode()].auto&&now>=resultTimer)advance();
if(phase==='sweeping'){simulateFrame(dt*(MODES[activeMode()].auto?1.6:1),true);sweepBar.position.set(0,sim.sweep.y,-sim.sweep.z);if(sim.sweep.done)completeAdvance();}
if(phase==='rolling'){if(now>rollTimer){let rb=sim.ball;cue('roll',{speed:rb.active&&!rb.inPit?Math.hypot(rb.vx,rb.vz):0,gutter:!!rb.gutter});rollTimer=now+80;}simulateFrame(rollingDt,false);while(sim.events.length){let e=sim.events.shift();if(e.type==='pin')cue('impact',{strength:e.strength,ball:e.ball,standing:pins.length});else cue(e.type);}if(sim.done)finish();}
let b=sim?.ball,i=inputs();if(phase==='aim'&&activeMode()!=='pro')i=assistedShot(activeMode(),i,pins);let character=players[characterPicker?previewPlayer:player]?.character||'muku';bowler.select(character);const showingMotionPreview=phase==='aim'&&!characterPicker&&motionGesturePreview>.025;let motion=characterPicker?'preview':showingMotionPreview?'delivery':phase==='aim'||phase==='resetting'?'idle':phase==='result'&&reactionClock>(reactionMood>=.8?.65:1.05)?'reaction':phase==='rolling'&&deliveryTime>=1.42||phase==='result'?'watch':'delivery';
 let poseTime=motion==='preview'||motion==='idle'?0:showingMotionPreview?motionGesturePreview:motion==='reaction'||motion==='watch'?1.42:deliveryTime;
 const animationBegan=performance.now();let hand=bowler.animate(phase==='aim'||phase==='resetting'?i.x:(deliveryInput?.x??i.x),poseTime,player,motion,motion==='reaction'?reactionClock-(reactionMood>=.8?.65:1.05):characterClock,reactionMood,deliveryInput||i);animationMs=performance.now()-animationBegan;animationHistory[animationCursor]=animationMs;animationCursor=(animationCursor+1)%animationHistory.length;animationCount=Math.min(animationCount+1,animationHistory.length);if(b){let alpha=(phase==='rolling'||phase==='sweeping')?clamp(acc/DT,0,1):1;blendPose(ball,previousBall,b,alpha);/* On the flat lane, hide millimetre-scale solver contact penetration only. Never constrain real impact or gutter motion. */const grounded=!b.gutter&&b.z<17.95&&Math.abs(ball.position.x)<.418&&Math.abs(ball.position.y-.108)<.009&&Math.abs(b.vy)<.15;if(grounded)ball.position.y=.108;ball.castShadow=!grounded;}else{ball.castShadow=true;ball.position.copy(hand);ball.quaternion.identity();line.visible=phase==='aim';if(phase==='aim'){let shot={x:i.x,angle:i.angle,power:i.power,spin:i.spin};trajectoryGuide.request(shot,config(),Math.min(19.1,Math.max(18.29,...pins.map(p=>p.z))));}}
ballShade.position.set(ball.position.x,.009,ball.position.z);ballShade.material.opacity=!ball.visible||b?.gutter||b?.inPit||-ball.position.z>LANE.deckEnd?0:Math.max(.08,.70-ball.position.y*.5);let list=sim?.pins||pins;list.forEach((p,j)=>{let o=pinObjects[j];if(!o)return;blendPose(o,sim?previousPins[j]:null,p,(phase==='rolling'||phase==='sweeping')?clamp(acc/DT,0,1):1);if(phase==='resetting'&&fullRackReset)o.position.y+=.65*(1-T.MathUtils.smoothstep(resetTime,.05,.8));let sh=pinShades[j];if(sh){sh.position.set(o.position.x,.009,o.position.z);sh.scale.set(p.down?1.5:1,1,1);sh.visible=-o.position.z<LANE.deckEnd&&o.position.y<.25;}});
cameraGoal.set(0,2.7,6.15);targetGoal.set(0,.15,-5.8);let mode=$('camera').value;shotCameraStage='prep';
if(['aim','delivery'].includes(phase)&&!characterPicker&&mode!=='pins'){cameraGoal.set(0,1.86,3.65);targetGoal.set(0,.16,-8.1);shotCameraStage=phase==='aim'?'ready':'delivery';}
if(characterPicker){let x=i.x;cameraGoal.set(x+1.25,1.36,-1.15);targetGoal.set(x-.30,bowler.height*.52,1.37);shotCameraStage='character';}
else if(motion==='reaction'&&mode==='follow'){let x=deliveryInput?.x??i.x;cameraGoal.set(x+.68,1.16,3.95);targetGoal.set(x-.48,bowler.height*.49,.94);shotCameraStage='celebration';if(!reactionCut){previewCut=true;reactionCut=true;$('banner').classList.add('reactionBanner');notice=now+(reactionMood>=.8?4400:2400);}if(reactionMood>=.8&&!showtimeBurst&&reactionClock>1.15){showtimeBurst=true;confetti3d.burst(new T.Vector3(x-.48,0,1.02),reactionMood>.95);}}
else if(mode==='pins'){cameraGoal.set(.48,1.58,-15.7);targetGoal.set(0,.20,-18.75);shotCameraStage='pins';}
else if(b&&mode==='follow'&&['rolling','result','sweeping'].includes(phase)){let z=-ball.position.z,x=ball.position.x;trackingProgress=Math.max(trackingProgress,z);let mix=T.MathUtils.smoothstep(trackingProgress,11.5,15.3);let clear=T.MathUtils.smoothstep(trackingProgress,.22,2.4);rollGoal.set(x*.38+.16,.72,-Math.min(trackingProgress,15.2)+2.25);rollTarget.set(x*.5,.19,-Math.min(18.5,trackingProgress+3.1));cameraGoal.lerp(rollGoal,clear).lerp(new T.Vector3(.64,1.48,-15.55),mix);targetGoal.lerp(rollTarget,clear).lerp(new T.Vector3(0,.20,-18.65),mix);shotCameraStage=mix>.8?'impact':'tracking';}
else if(phase==='resetting'||phase==='sweeping'){shotCameraStage='reset';}
confetti3d.tick(dt);
readyVisibility.tick(dt,shotCameraStage==='ready');updateFootShadows();let ease=previewCut?1:1-Math.exp(-dt*(shotCameraStage==='tracking'?10:shotCameraStage==='ready'?4.5:7));previewCut=false;camera.position.lerp(cameraGoal,ease);cameraTarget.lerp(targetGoal,ease);camera.lookAt(cameraTarget);let lens=['ready','delivery'].includes(shotCameraStage)?38:shotCameraStage==='prep'?43:48;let nextFov=T.MathUtils.lerp(camera.fov,lens,ease);if(Math.abs(nextFov-camera.fov)>.015){camera.fov=nextFov;camera.updateProjectionMatrix();}
if(now-lastTelemetry>120){lastTelemetry=now;$('telemetry').textContent=sim?'t '+sim.t.toFixed(2)+'s • '+sim.hits+' impacts • '+(b?Math.hypot(b.vx,b.vz).toFixed(1):0)+' m/s':'Ready • '+pins.length+' standing';}let shadowKey=phase+':'+i.x+':'+player+':'+pins.length+':'+character;if(dynamicShadows&&(shadowKey!==lastShadowKey||((phase==='delivery'||phase==='rolling'||phase==='sweeping'||phase==='resetting')&&now-lastShadow>40)||((phase==='aim'||phase==='result')&&now-lastShadow>125))){renderer.shadowMap.needsUpdate=true;lastShadow=now;lastShadowKey=shadowKey;}const renderBegan=performance.now();renderer.render(scene,camera);renderSubmitMs=performance.now()-renderBegan;updatePerfOverlay(now);}
camera.position.set(0,2.7,6.15);camera.lookAt(0,.15,-5.8);window.addEventListener('resize',()=>{resizeRenderer();camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();});newMatch();requestAnimationFrame(tick);window.bowling={get performance(){const {calls,triangles,points,lines}=renderer.info.render;return{...pacingStats(),phase,quality:tvQuality?'tv':'full',shadows:dynamicShadows?'dynamic':'contact',tvLevel,renderWidth:renderer.domElement.width,renderHeight:renderer.domElement.height,pixelRatio:renderer.getPixelRatio(),frameMs:lastFrameMs,drawCalls:calls,triangles,points,lines,geometries:renderer.info.memory.geometries,textures:renderer.info.memory.textures,venueMeshDrawsSaved:venue.userData.drawCallsSaved,decorativePinMeshDrawsSaved:112,physicsHz:1/DT};},get cameraStage(){return shotCameraStage;},get characterModel(){return useRigged?'imported-rigged':'procedural-fallback';},get readyOpacity(){return readyVisibility.opacity;},get predictedPath(){return predictedPath.map(p=>({...p}));},characterHeight(id){let a=bowler.roster[id];a.animate(0,0,0);return a.measuredHeight();},characterSnapshot(id,mode='pose',clock=0,mood=0){let a=bowler.roster[id];if(!a)return null;a.animate(0,mode==='reaction'||mode==='watch'?1.42:0,0,mode,clock,mood);a.root.updateMatrixWorld(true);let out=[];a.root.traverse(o=>{if(!o.isMesh||!o.visible)return;for(let q=o.parent;q&&q!==a.root;q=q.parent)if(!q.visible)return;let g=o.geometry,m=o.material,tex=m.map?.image;out.push({name:o.name||'detail',matrix:o.matrixWorld.toArray(),positions:Array.from(g.attributes.position.array),indices:g.index?Array.from(g.index.array):null,uv:g.attributes.uv?Array.from(g.attributes.uv.array):null,color:m.color?.toArray()||[1,1,1],roughness:m.roughness??.6,texture:tex?.toDataURL?tex.toDataURL('image/png'):null});});return out;},sampleMotion(id,t,input={x:0,angle:0,power:.75,spin:0}){let a=bowler.roster[id];let v=a.animate(input.x,t,0,'delivery',t,0,input);return {ball:v.toArray(),wrist:a.bones?.hand_R?.getWorldPosition(new T.Vector3()).toArray()??null,joints:a.bones?Object.fromEntries(Object.entries(a.bones).filter(([n])=>/^(spine|upper_arm|forearm|hand|thigh|shin|foot)/.test(n)).map(([n,b])=>[n,{q:b.getWorldQuaternion(new T.Quaternion()).toArray(),p:b.getWorldPosition(new T.Vector3()).toArray()}])):null};},get visual(){return{phase,deliveryTime,character:bowler.id,characterHeight:bowler.height,characterClock,reactionClock,reactionMood,frameMs:lastFrameMs,ball:{x:ball.position.x,y:ball.position.y,z:-ball.position.z},camera:{x:camera.position.x,y:camera.position.y,z:camera.position.z},physicalBall:sim?.ball?{x:sim.ball.x,y:sim.ball.y,z:sim.ball.z,vy:sim.ball.vy}:null,alpha:(phase==='rolling'||phase==='sweeping')?clamp(acc/DT,0,1):1}},get state(){return{phase,player,matchEpoch,turnEpoch:motionEpoch,mode:activeMode(),character:players[player]?.character,characters:players.map(p=>p.character),modes:players.map(p=>p.mode),bumpers:activeBumpers(),launch:deliveryInput,pinTotals:players.map(p=>p.frames.flat().reduce((a,b)=>a+b,0)),pins:pins.length,physics:'rapier-3d',pit:sim?.ball?.inPit??false,frames:players.map(p=>p.frames),scores:players.map(p=>scoring(p.frames,nframes).total)}},start,advance,newMatch,chooseCharacter,openCharacters,closeCharacters};

if(embedded){tell("ready");announced=true;if(heldIntro)cue('intro',heldIntro);}
