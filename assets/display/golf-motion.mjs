// Gravity-referenced phone putting. Angles are radians, timestamps monotonic ns.
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=a=>{const n=Math.hypot(...a);return n>1e-6?a.map(x=>x/n):null};
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
const rad=d=>d*Math.PI/180;
function rotate(q,v){const t=cross(q.slice(0,3),v).map(x=>2*x),c=cross(q.slice(0,3),t);return v.map((x,i)=>x+q[3]*t[i]+c[i])}
export function golfPower(back){return clamp(Math.pow(back/rad(55),1.6),0,1)}
export class GolfMotion {
 constructor(){this.reset()}
 reset(base=0){this.base=base;this.angle=base;this.pitch=0;this.back=0;this.power=0;this.speed=0;this.phase='settling';this.ref=null;this.prev=null;this.stableSince=null;this.locked=null;this.lockTime=null;this.lastGyro=null;this.lastTimestamp=null;}
 sample(s){
  const t=Number(s?.timestampNs)/1e9;if(!Number.isFinite(t))return null;
  if(s.sensor==='gyroscope'){if([s.x,s.y,s.z].every(Number.isFinite))this.lastGyro={t,speed:Math.hypot(s.x,s.y,s.z)};return null}
  if(s.sensor!=='orientation'||![s.x,s.y,s.z,s.w].every(Number.isFinite))return null;
  if(this.lastTimestamp!==null&&t<=this.lastTimestamp)return null;
  const dt=this.lastTimestamp===null?0:t-this.lastTimestamp;this.lastTimestamp=t;
  if(dt>.25&&this.phase!=='spent'){this.reset(this.angle);this.lastTimestamp=t}
  const q=unit([s.x,s.y,s.z,s.w]);if(!q)return null;
  const top=rotate(q,[0,1,0]),normal=rotate(q,[0,0,1]),head=unit([normal[0],normal[1],0]);
  if(!head||-top[2]<.38||Math.hypot(normal[0],normal[1])<.3){if(this.phase!=='spent')this.reset(this.angle);return null}
  const tilt=h=>Math.atan2(dot(top,h),-top[2]);
  const absolute=tilt(head),heading=Math.atan2(head[1],head[0]);
  if(this.phase==='spent')return null;
  if(!this.ref){
   const still=this.prev&&dt>0&&Math.abs(wrap(heading-this.prev.heading))/dt<rad(12)&&Math.abs(absolute-this.prev.absolute)/dt<rad(12)&&(!this.lastGyro||Math.abs(t-this.lastGyro.t)>.2||this.lastGyro.speed<.25);
   if(!still)this.stableSince=t;
   this.prev={heading,absolute,pitch:0};
   if(this.stableSince!==null&&t-this.stableSince>=.35){this.ref={heading,absolute};this.phase='aim';return {type:'ready'}}
   return null;
  }
  const pitch=tilt(this.locked?.head||head)-this.ref.absolute;
  const previous=this.pitch;this.pitch=pitch;
  const v=dt>0?(pitch-previous)/dt:0;
  this.speed=v;
  if(this.phase==='aim'){
   this.angle=wrap(this.base-wrap(heading-this.ref.heading));
   if(pitch<=-rad(3)&&v< -rad(5)){
    this.phase='back';this.locked={head,angle:this.angle};this.lockTime=t;this.back=-pitch;this.power=golfPower(this.back);return {type:'lock',angle:this.angle};
   }
  }else if(this.phase==='back'||this.phase==='forward'){
   if(t-this.lockTime>3||Math.abs(wrap(heading-Math.atan2(this.locked.head[1],this.locked.head[0])))>rad(35)){this.reset(this.angle);return {type:'cancel'}}
   this.back=Math.max(this.back,-pitch);this.power=golfPower(this.back);
   if(this.phase==='back'&&pitch>-this.back+rad(1)&&v>0)this.phase='forward';
   if(this.phase==='forward'&&previous<0&&pitch>=0&&v>rad(3)){
    const event={type:'putt',angle:this.locked.angle,power:this.power,back:this.back,velocity:v,contactTime:t-dt*pitch/(pitch-previous)};
    this.phase='spent';return event;
   }
  }
  return null;
 }
 snapshot(){return {phase:this.phase,angle:this.angle,pitch:this.pitch,back:this.back,power:this.power,velocity:this.speed}}
}
