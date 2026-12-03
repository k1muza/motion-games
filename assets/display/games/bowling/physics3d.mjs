import {BUMPER} from './family.mjs';
import R from './vendor/rapier/rapier.mjs';
import {clamp,rack,HEAD,WIDTH,frameDone,resetRack,scoring} from './physics.mjs';
export {clamp,rack,HEAD,WIDTH,frameDone,resetRack,scoring};
await R.init();
export const DT=1/120;
export const PIN_PROFILE=[[.027,0],[.042,.01],[.051,.045],[.06,.1],[.055,.15],[.039,.21],[.024,.27],[.026,.30],[.034,.335],[.030,.36],[.009,.378],[0,.381]];
export const LANE={width:1.054,dividerX:.755,dividerWidth:.038,dividerY:.043,dividerHeight:.126,gutterY:-.115,gutterHeight:.08,gutterX:.645,gutterWidth:.23,deckEnd:19.158,deckStart:-.50,pitFloor:-.30,pitEnd:20.12,cushionFront:20.03,kickStart:17.45,kickEnd:20.12,kickHeight:.45,kickWidth:.038};
const vec=(x,y,z)=>({x,y,z}), mag=v=>Math.hypot(v.x,v.y,v.z), up=q=>1-2*(q.x*q.x+q.z*q.z);
function hull(profile){let a=[];for(let [r,y] of profile)for(let i=0;i<16;i++){let t=i*Math.PI/8;a.push(r*Math.cos(t),y,r*Math.sin(t));}return R.ColliderDesc.convexHull(new Float32Array(a));}
const groups={ball:0x0001000e,pin:0x0002000f,environment:0x00040003,adjacent:0x00080002};
export class Sim{
 constructor(pins=rack(),opts={}){
  this.cfg={friction:.42,restitution:.42,topple:.36,hook:.43,...opts};this.world=new R.World(vec(0,-9.81,0));this.world.timestep=DT;this.world.numSolverIterations=8;this.world.maxCcdSubsteps=4;this.queue=new R.EventQueue(true);this.t=0;this.hits=0;this.events=[];this.quiet=0;this.fixed=[];this.pinColliders=new Map();this.maxPenetration=0;
  this.environment();
  this.pins=pins.map(p=>({...p,y:0,q:{x:0,y:0,z:0,w:1},down:false,tilt:0,dir:0,vx:0,vz:0}));
  this.bodies=this.pins.map(p=>{
   let body=this.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(p.x,.001,-p.z).setLinearDamping(.16).setAngularDamping(.24).setCcdEnabled(true).setCanSleep(true));
   // Three convex sections follow the same lathe profile as the visible mesh, including its narrow neck.
   const ranges=[[0,6,1.05],[5,8,.23],[7,12,.31]];
   for(let [a,b,m] of ranges){let d=hull(PIN_PROFILE.slice(a,b));let c=this.world.createCollider(d.setMass(m).setFriction(clamp(this.cfg.friction*.72,.10,.80)).setRestitution(this.cfg.restitution*.75).setCollisionGroups(groups.pin).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS),body);this.pinColliders.set(c.handle,p.id);}
   return body;
  });
  // Settle rack onto the floor before launching, then wake only on impact.
  for(let i=0;i<24;i++)this.world.step();
  this.syncPins();this.events=[];this.hits=0;
 }
 fixedBox(name,x,y,z,w,h,l,friction=.35,restitution=.12,group=groups.environment){
  let c=this.world.createCollider(R.ColliderDesc.cuboid(w/2,h/2,l/2).setTranslation(x,y,-z).setFriction(friction).setRestitution(restitution).setCollisionGroups(group));if(name==='lane'){c.setRestitution(0);c.setRestitutionCombineRule(R.CoefficientCombineRule.Min);}if(name==='gutter'||name==='divider'){c.setFriction(name==='gutter'?.028:.008);c.setFrictionCombineRule(R.CoefficientCombineRule.Min);}this.fixed.push({name,c});return c;
 }
 environment(){
  const L=LANE;
  // Geometry uses the same dimensions and coordinates as the renderer.
  for(let li=-1;li<=1;li++){
   let x=li*1.524,len=L.deckEnd-L.deckStart,mid=(L.deckEnd+L.deckStart)/2;this.fixedBox('lane',x,-.055,mid,WIDTH,.11,len,.13,.04);
   for(let s of [-1,1]){
    this.fixedBox('gutter',x+s*L.gutterX,L.gutterY,mid,L.gutterWidth,L.gutterHeight,len,.075,.05);
    this.fixedBox('divider',x+s*L.dividerX,L.dividerY,mid,L.dividerWidth,L.dividerHeight,len,.10,.15);
   }
  }
  for(let s of [-1,1]){
   this.fixedBox('kickback',s*L.dividerX,(L.kickHeight+L.pitFloor)/2,(L.kickStart+L.kickEnd)/2,L.kickWidth,L.kickHeight-L.pitFloor,L.kickEnd-L.kickStart,.16,.22);
  }
  this.fixedBox('foundation',0,-.26,(L.deckEnd-6.5)/2,5,.24,L.deckEnd+6.5,.35,.06);
  this.fixedBox('pit carpet',0,L.pitFloor-.06,(L.deckEnd+L.pitEnd)/2,1.51,.12,L.pitEnd-L.deckEnd,.50,.03);
  this.fixedBox('rear cushion',0,.05,L.cushionFront+.075,1.51,.70,.15,.52,.04);
  this.fixedBox('pinsetter housing',0,1.11,19.83,1.45,.92,.66,.35,.10);
  if(this.cfg.bumpers){let b=BUMPER;for(let side of [-1,1])this.fixedBox('bumper',side*b.x,b.y,(b.start+b.end)/2,b.width,b.height,b.end-b.start,.06,.55);}
  // Adjacent lanes' static display racks cannot be hit through the kickback wall.
 }
 throw({x=0,angle=0,power=.65,spin=0}){
  const v=4+5*clamp(power,0,1),vx=Math.sin(angle)*v,vz=Math.cos(angle)*v;
  this.ballBody=this.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(clamp(x,-.43,.43),.109,-.22).setLinvel(vx,0,-vz).setAngvel(vec(-vz/.108,0,-vx/.108)).setLinearDamping(.035).setAngularDamping(.02).setCcdEnabled(true).setCanSleep(true));
  this.ballCollider=this.world.createCollider(R.ColliderDesc.ball(.108).setMass(6.2).setFriction(.22).setRestitution(this.cfg.restitution*.55).setCollisionGroups(groups.ball).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS),this.ballBody);
  this.ball={spin:clamp(spin,-1,1),gutter:false,active:true,r:.108,m:6.2};this.t=0;this.lastHit=0;this.syncBall();
 }
 syncBall(){let p=this.ballBody.translation(),v=this.ballBody.linvel(),q=this.ballBody.rotation();Object.assign(this.ball,{x:p.x,y:p.y,z:-p.z,vx:v.x,vy:v.y,vz:-v.z,q:{x:q.x,y:q.y,z:q.z,w:q.w}});}
 /* Audio only: how hard a contact was (0..1), from the bodies' speeds just after it. Reads state; changes nothing. */impactStrength(ballHit,pa,pb){let speed=b=>{if(!b)return{x:0,y:0,z:0};let v=b.linvel();return{x:v.x,y:v.y,z:v.z};},body=id=>{let i=this.pins.findIndex(p=>p.id===id);return i<0?null:this.bodies[i];};let a=ballHit?speed(this.ballBody):speed(body(pa)),c=speed(body(ballHit?(pa??pb):pb)),m=v=>Math.hypot(v.x,v.y,v.z),rel=Math.hypot(a.x-c.x,a.y-c.y,a.z-c.z);return clamp(Math.max(rel,.6*Math.max(m(a),m(c)))/(ballHit?8:5),0,1);}
  syncPins(){for(let i=0;i<this.pins.length;i++){let p=this.pins[i],b=this.bodies[i],t=b.translation(),v=b.linvel(),q=b.rotation(),upright=up(q);Object.assign(p,{x:t.x,y:t.y,z:-t.z,vx:v.x,vy:v.y,vz:-v.z,q:{x:q.x,y:q.y,z:q.z,w:q.w},tilt:Math.acos(clamp(upright,-1,1))/(Math.PI/2),down:upright<Math.cos(clamp(this.cfg.topple,.15,.9)*Math.PI/2+Math.PI*.07)||Math.abs(t.x)>.527+.025||-t.z>LANE.deckEnd||t.y<-.11});}}
 step(dt=DT){
  if(!this.ball||this.finished)return;this.t+=dt;
  const b=this.ball,body=this.ballBody;
  if(b.spin!==0&&!b.gutter&&Math.abs(b.x)<.53&&b.z<18.15){let late=clamp((b.z-7)/10,0,1),v=body.linvel();body.setLinvel(vec(v.x+b.spin*this.cfg.hook*late*dt,v.y,v.z),true);}
  this.world.step(this.queue);this.syncBall();this.syncPins();
  if(!b.gutter&&Math.abs(b.x)>.53&&b.y<.103&&b.z<18.17){b.gutter=true;this.events.push({type:'gutter'});}
  this.queue.drainCollisionEvents((a,c,started)=>{if(!started)return;let pa=this.pinColliders.get(a),pb=this.pinColliders.get(c),ballHit=a===this.ballCollider.handle||c===this.ballCollider.handle;if((ballHit&&(pa!==undefined||pb!==undefined))||(pa!==undefined&&pb!==undefined&&pa!==pb)){this.lastHit=this.t;if(this.t-(this.lastSound??-1)>.035){this.events.push({type:'pin',id:pa??pb,ball:ballHit,strength:this.impactStrength(ballHit,pa,pb)});this.lastSound=this.t;}}});
  this.hits=this.pins.filter(p=>p.down).length;
  const moving=this.bodies.some(p=>mag(p.linvel())>.095||mag(p.angvel())>.55);
  const ballMoving=mag(body.linvel())>.16;
  this.quiet=(!moving&&!ballMoving)?this.quiet+dt:0;
  b.inPit=b.z>LANE.deckEnd+.10&&b.y<-.04;b.active=ballMoving&&!b.inPit;
  if((this.t>3&&this.quiet>.45)||(this.cfg.quick&&b.inPit&&!moving&&this.t-this.lastHit>.55)||this.t>9.5){this.finished=true;b.active=false;this.syncPins();}
 }
 penetrationReport(){
  let max=0,pair=null;
  const fixedNames=new Map(this.fixed.map(({name,c})=>[c.handle,name]));for(let [handle,id] of this.pinColliders){let c=this.world.getCollider(handle);this.world.contactPairsWith(c,fixed=>{let name=fixedNames.get(fixed.handle);if(!name)return;this.world.contactPair(c,fixed,manifold=>{for(let j=0;j<manifold.numContacts();j++){let d=-manifold.contactDist(j);if(d>max){max=d;pair={id,name};}}});});}
  return {max,pair};
 }
 beginSweep(){
  if(this.sweep)return;
  const standing=this.pins.map((p,i)=>!p.down?{i,x:p.x,z:p.z}:null).filter(Boolean);
  for(const p of standing){let b=this.bodies[p.i];b.setBodyType(R.RigidBodyType.KinematicPositionBased,true);}
  let body=this.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0,.65,-17.5));
  let collider=this.world.createCollider(R.ColliderDesc.cuboid(.526,.18,.035).setTranslation(0,.105,0).setFriction(.35).setRestitution(0).setCollisionGroups(groups.environment),body);for(let side of [-1,1])this.world.createCollider(R.ColliderDesc.cuboid(.105,.125,.035).setTranslation(side*.645,-.04,0).setFriction(.35).setRestitution(0).setCollisionGroups(groups.environment),body);
  this.sweep={body,collider,standing,t:0,x:0,y:.65,z:17.5,done:false};
 }
 stepSweep(dt=DT){
  let s=this.sweep;if(!s||s.done)return;
  s.t+=dt;let t=s.t;
  const smooth=v=>{v=clamp(v,0,1);return v*v*(3-2*v);};
  let lift=.55*(t<.42?smooth(t/.42):t<2.12?1:1-smooth((t-2.12)/.38));
  for(let p of s.standing)this.bodies[p.i].setNextKinematicTranslation(vec(p.x,lift+.001,-p.z));
  let y=t<.42?.65-.56*smooth(t/.42):t<1.78?.09:.09+.56*smooth((t-1.78)/.34);
  let z=17.5+(19.76-17.5)*smooth((t-.42)/1.36);
  s.body.setNextKinematicTranslation(vec(0,y,-z));this.world.step();this.syncBall();this.syncPins();this.ball.inPit=this.ball.z>LANE.deckEnd+.10&&this.ball.y<-.04;
  s.y=y;s.z=z;s.done=t>=2.50;
 }
 get done(){return !!this.finished;}
 dispose(){this.queue.free();this.world.free();}
}
export function simulate(input,pins=rack(),opts={}){let s=new Sim(pins,opts);s.throw(input);while(!s.done)s.step();return s;}
