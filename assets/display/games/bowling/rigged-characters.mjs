import * as T from '../../vendor/three/build/three.module.js';
import {GLTFLoader} from '../../vendor/three/examples/jsm/loaders/GLTFLoader.js';
import {createBowler as createDriver,CHARACTERS,releasePath,handedness} from './characters.mjs';
export {CHARACTERS,handedness};
const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z),Q=()=>new T.Quaternion();
const loader=new GLTFLoader();
const models=await Promise.all(Object.keys(CHARACTERS).map(async id=>[id,(await loader.loadAsync('./assets/characters/'+id+'.glb')).scene]));
function rigAthlete(id,model,driver,scene){
 const root=new T.Group();root.name=CHARACTERS[id].name+' skeletal';root.add(model);scene.add(root);
 let bones={};model.traverse(o=>{if(o.isBone)bones[o.name]=o;if(o.isMesh){o.castShadow=true;o.receiveShadow=true;o.frustumCulled=false;}});
 root.updateMatrixWorld(true);
 const boneEntries=Object.entries(bones);
 const rest={};for(let [n,b] of boneEntries)rest[n]={pos:b.position.clone(),q:b.quaternion.clone(),scale:b.scale.clone(),p:b.getWorldPosition(V()),wq:b.getWorldQuaternion(Q())};
 // World-space queries refresh only the required ancestor chain; final root update commits the complete pose.
 const loc=n=>root.worldToLocal(bones[n].getWorldPosition(V()));
 const setQ=(n,q)=>{let b=bones[n],p=b.parent.getWorldQuaternion(Q());b.quaternion.copy(p.invert().multiply(root.getWorldQuaternion(Q()).multiply(q)));};
 const setP=(n,p)=>{let b=bones[n];b.position.copy(b.parent.worldToLocal(root.localToWorld(p.clone())));};
 // Rest-pose limb measurements never change. Cache them rather than recomputing each frame.
 const limbDirections=new Map(),limbLengths=new Map();
 function aim(n,next,d){const key=n+':'+next;if(!limbDirections.has(key))limbDirections.set(key,rest[next].p.clone().sub(rest[n].p).normalize());let q=Q().setFromUnitVectors(limbDirections.get(key),d.clone().normalize()).multiply(rest[n].wq);setQ(n,q);}
 function length(a,b){const key=a+':'+b;if(!limbLengths.has(key))limbLengths.set(key,rest[a].p.distanceTo(rest[b].p));return limbLengths.get(key);}
 function two(a,mid,end,target,hint){let p=loc(a),delta=target.clone().sub(p),d0=delta.length(),l1=length(a,mid),l2=length(mid,end),limit=l1+l2-.018,zone=.065,reach=d0>limit-zone?limit-zone+zone*Math.tanh((d0-(limit-zone))/zone):d0,d=Math.max(Math.abs(l1-l2)+.006,reach),dir=delta.normalize();let goal=p.clone().addScaledVector(dir,d),u=hint.clone().addScaledVector(dir,-hint.dot(dir));if(u.lengthSq()<.0001)u=V(0,0,1);u.normalize();let along=(l1*l1-l2*l2+d*d)/(2*d),k=p.clone().addScaledVector(dir,along).addScaledVector(u,Math.sqrt(Math.max(0,l1*l1-along*along)));aim(a,mid,k.clone().sub(p));aim(mid,end,goal.clone().sub(loc(mid)));return loc(end);}
 let last='',lastBall,lastMode='',entryBall=null,entryBones=null,entryRoot=null;
 function animate(x,time,player=0,mode='pose',clock=0,mood=0,input={}){
  const k=[x,time,mode,clock,mood,handedness.left].join(':');if(k===last)return lastBall;last=k;
  if(mode==='delivery'&&lastMode!=='delivery'&&time<.15&&lastBall){entryBall=lastBall.clone();entryBones=Object.fromEntries(Object.entries(bones).map(([n,b])=>[n,{p:b.position.clone(),q:b.quaternion.clone()}]));entryRoot=root.position.clone();}
  if(mode!=='delivery'){entryBall=null;entryBones=null;entryRoot=null;}lastMode=mode;
  const oldBall=driver.animate(x,time,player,mode,clock,mood,{...input,poseOnly:true});const p=driver.pose;
  root.position.copy(driver.root.position);root.quaternion.copy(driver.root.quaternion);
  // The IK below works in world rotations, which a mirrored parent would distort: solve unmirrored,
  // then mirror the finished pose for left-handers.
  root.scale.set(1,1,1);
  for(let [n,b] of boneEntries){let r=rest[n];b.position.copy(r.pos);b.quaternion.copy(r.q);b.scale.copy(r.scale);}
  root.updateMatrixWorld(true);
  const m=CHARACTERS[id].height/1.70,hip=p.hip.clone().multiplyScalar(p.height);
  // Preserve the imported skeleton's torso/leg proportions while adapting the established bowling poses.
  hip.y=rest.spine.p.y+(p.hip.y-.94)*p.height-.035;
  if(mode==='delivery'){let u=T.MathUtils.clamp((time-.40)/.46,0,1),w=Math.sin(Math.PI*u)**2;hip.z-=.055*w;hip.y-=.04*w;}
  setP('spine',hip);
  let lean=p.ch.clone().normalize();let tilt=Q().setFromUnitVectors(V(0,1,0),lean);
  setQ('spine',tilt.clone().multiply(rest.spine.wq));
  for(let [j,s] of ['L','R'].entries()){
   let f=p.feet[j].clone().multiplyScalar(p.height);f.y=rest['foot_'+s].p.y+Math.max(0,p.feet[j].y-.055)*p.height;
   two('thigh_'+s,'shin_'+s,'foot_'+s,f,V(0,0,-1));setQ('foot_'+s,rest['foot_'+s].wq);
  }
  let ball=p.target.clone();
  if(mode==='delivery'&&time>=.40&&time<=.88){
   let shoulder=loc('upper_arm_R'),delta=ball.clone().sub(shoulder),distance=delta.length(),maxReach=length('upper_arm_R','forearm_R')+length('forearm_R','hand_R')+.10;
   let need=Math.max(0,distance-maxReach),blend=T.MathUtils.smoothstep(time,.40,.54)*(1-T.MathUtils.smoothstep(time,.75,.88));
   let adjust=delta.normalize().multiplyScalar(Math.min(.075,need)*blend);
   // Only modify the torso rotation, keeping hips and leg contacts intact.
   let spine=loc('spine'),upper=loc('upper_arm_R').sub(spine),newUpper=upper.clone().add(adjust);
   if(adjust.lengthSq()>1e-8){let q=Q().setFromUnitVectors(upper.normalize(),newUpper.normalize()).multiply(tilt.clone().multiply(rest.spine.wq));setQ('spine',q);
    for(let [j,s] of ['L','R'].entries()){let f=p.feet[j].clone().multiplyScalar(p.height);f.y=rest['foot_'+s].p.y+Math.max(0,p.feet[j].y-.055)*p.height;two('thigh_'+s,'shin_'+s,'foot_'+s,f,V(0,0,-1));setQ('foot_'+s,rest['foot_'+s].wq);}
   }
  }
  let sh=loc('upper_arm_R');let toShoulder=sh.clone().sub(ball).normalize();let wristGoal=ball.clone().addScaledVector(toShoulder,(mode==='reaction'||mode==='watch')?.015:.13);
  let wrist=two('upper_arm_R','forearm_R','hand_R',wristGoal,V(1,0,.12));
  if(mode==='idle'||mode==='preview'||mode==='pose'||mode==='delivery'){
   let held=wrist.clone().addScaledVector(toShoulder,-.13);
   let w=mode==='delivery'?T.MathUtils.smoothstep(time,.44,.69):0;
   ball=held.lerp(ball,w);
  }
  let off=p.off.clone().multiplyScalar(p.height);
  if(mode==='idle'||mode==='preview'||mode==='pose')off=ball.clone().add(V(-.13,-.025,.015));
  else if(mode==='delivery')off.lerp(ball.clone().add(V(-.13,-.025,.015)),1-T.MathUtils.smoothstep(time,.03,.21));
  let lw=two('upper_arm_L','forearm_L','hand_L',off,V(-1,.08,.20));
  for(let [s,w,goal] of [['R',wrist,ball],['L',lw,ball]]){
   let n='hand_'+s,next='f_middle_01_'+s;if(!bones[next])next='f_index_01_'+s;if(!bones[next])continue;
   const relaxed=w.clone().sub(loc('forearm_'+s)).normalize(),grip=goal.clone().sub(w).normalize(),restDir=rest[next].p.clone().sub(rest[n].p).normalize();
   let qRelax=Q().setFromUnitVectors(restDir,relaxed).multiply(rest[n].wq),qGrip=Q().setFromUnitVectors(restDir,grip).multiply(rest[n].wq);
   let fade=mode==='reaction'||mode==='watch'?1:mode==='delivery'?(s==='L'?T.MathUtils.smoothstep(time,.06,.27):T.MathUtils.smoothstep(time,.70,.94)):0;
   setQ(n,qGrip.slerp(qRelax,fade));
  }
  if(bones.spine_006){let q=tilt.clone().multiply(rest.spine_006.wq);let yaw=mode==='preview'?-.24:mode==='reaction'?.07*Math.sin(clock*2):0;q.premultiply(Q().setFromAxisAngle(V(0,1,0),yaw));setQ('spine_006',q);}
  root.scale.set(handedness.left?-1:1,1,1);root.updateMatrixWorld(true);lastBall=root.localToWorld(ball.clone());
  if(mode==='delivery'&&time>=.69&&time<=.75)lastBall.copy(oldBall);
  if(mode==='delivery'&&entryBones&&time<.15){let u=T.MathUtils.smoothstep(time,0,.15);for(let [n,b] of Object.entries(bones)){b.position.lerp(entryBones[n].p,1-u);b.quaternion.slerp(entryBones[n].q,1-u);}root.position.lerp(entryRoot,1-u);lastBall.lerp(entryBall,1-u);root.updateMatrixWorld(true);}
  return lastBall;
 }
 animate(0,0);
 return{root,animate,id,height:CHARACTERS[id].height,measuredHeight(){return CHARACTERS[id].height;},bones,model};
}
export function createBowler(scene){// The procedural driver only supplies pose data; keep its invisible mesh hierarchy out of render traversal.
 const driver=createDriver(new T.Group());for(let a of Object.values(driver.roster))a.root.visible=false;
 const roster=Object.fromEntries(models.map(([id,model])=>[id,rigAthlete(id,model,driver.roster[id],scene)]));let current='muku';roster.jemima.root.visible=false;return{get root(){return roster[current].root},get id(){return current},get height(){return roster[current].height},select(id){if(!roster[id]||id===current)return;roster[current].root.visible=false;current=id;roster[current].root.visible=true;},animate(x,t,p,mode,clock,mood,input){return roster[current].animate(x,t,p,mode,clock,mood,input);},roster};}
