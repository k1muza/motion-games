import {BowlingMotionRecognizer} from './bowling-motion-recognizer.mjs';
// Ported verbatim from the Android transition playground.

// Causal displacement-gated bowling detector; one release per arm.
const peakNorm = v=>Math.hypot(...v);
const peakDot = (a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const peakScale = (v,s)=>v.map(x=>x*s);
const peakAdd = (a,b)=>a.map((x,i)=>x+b[i]);
const peakCross = (a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
function peakRotate(v,q){const n=peakNorm(q),u=q.slice(0,3).map(x=>x/n),w=q[3]/n;const t=peakScale(peakCross(u,v),2);return peakAdd(peakAdd(v,peakScale(t,w)),peakCross(u,t));}
class BowlingPeakDetector {
  constructor(options={}) {
    this.config={filterTau:0.012,startSpeed:1.3,candidateEnd:0.25,backMinAngle:0.65,backMinSpeed:3.5,candidateTimeout:1.4,backTimeout:2,reversalSpeed:0.6,forwardMinAngle:0.25,forwardMinSpeed:3,peakDrop:0.05,confirmSeconds:0.016,forwardTimeout:0.85,maxOrientationAge:0.06,maxGyroGap:0.10,guardSeconds:0.12,...options};
    this.arm(null);
  }
  arm(readyCueTimestampNs=null) {
    this.ready=readyCueTimestampNs==null?null:BigInt(readyCueTimestampNs);
    this.origin=null;this.prev=null;this.orientation=null;this.ot=null;
    this.f=[0,0,0];this.state='SEEK';this.axis=null;this.event=null;
    this.backPeak=0;this.fp=0;this.transitions=[];
  }
  trace(stamp,reason,details={}) {
    if(this.transitions.length<64)this.transitions.push({timestampNs:String(stamp),state:this.state,reason,...details});
  }
  diagnostics() {
    return {state:this.state,backPeakRadS:this.backPeak,forwardPeakRadS:this.fp,transitions:this.transitions.slice()};
  }
  push(s) {
    if(this.ready===null||this.state==='RELEASED'||this.state==='INVALID')return null;
    const stamp=BigInt(s.timestampNs);
    if(this.origin===null)this.origin=stamp;
    const t=Number(stamp-this.origin)/1e9;
    const v=[s.x,s.y,s.z];
    if(!v.every(Number.isFinite))return null;
    if(s.sensor==='orientation'){
      const q=[...v,s.w];
      if(q.every(Number.isFinite)&&peakNorm(q)>0.5&&(this.ot===null||t>=this.ot)){this.orientation=q;this.ot=t;}
      return null;
    }
    if(s.sensor!=='gyroscope'||!this.orientation||t-this.ot>this.config.maxOrientationAge||t<this.ot)return null;
    if(this.prev===null){this.prev=t;return null;}
    const dt=t-this.prev;
    if(dt<=0)return null;
    this.prev=t;
    const c=this.config;
    if(dt>c.maxGyroGap){
      if(this.state!=='SEEK'||this.axis){this.state='INVALID';this.trace(stamp,'gyro_gap',{gapSeconds:dt});return null;}
      this.f=[0,0,0];return null;
    }
    const a=1-Math.exp(-dt/c.filterTau);
    this.f=peakAdd(this.f,peakScale(peakAdd(peakRotate(v,this.orientation),peakScale(this.f,-1)),a));
    if(Number(stamp-this.ready)/1e9<c.guardSeconds)return null;
    const g=this.f,m=peakNorm(g);
    if(this.state==='SEEK'){
      if(!this.axis){
        if(m<c.startSpeed)return null;
        this.axis=peakScale(g,1/m);this.angle=0;this.peak=0;this.start=t;this.vec=[0,0,0];
        this.trace(stamp,'candidate_started',{speedRadS:m,axis:this.axis.slice()});
      }
      if(peakDot(g,this.axis)<c.candidateEnd||t-this.start>c.candidateTimeout){
        this.trace(stamp,'candidate_rejected',{angleRad:this.angle,peakRadS:this.peak});this.axis=null;return null;
      }
      this.vec=peakAdd(this.vec,peakScale(g,dt));this.axis=peakScale(this.vec,1/peakNorm(this.vec));
      const p=peakDot(g,this.axis);this.angle+=p*dt;this.peak=Math.max(this.peak,p);
      if(this.angle>=c.backMinAngle&&this.peak>=c.backMinSpeed){
        this.state='BACK';this.backPeak=this.peak;this.backAngle=this.angle;this.backLock=t;
        this.trace(stamp,'backswing_confirmed',{angleRad:this.angle,backPeakRadS:this.backPeak,axis:this.axis.slice()});
      }
      return null;
    }
    if(this.state==='BACK'){
      if(t-this.backLock>c.backTimeout){this.state='INVALID';this.trace(stamp,'backswing_timeout');return null;}
      const p=peakDot(g,this.axis);
      if(p>this.backPeak){this.backPeak=p;this.axis=peakScale(g,1/m);}
      if(p< -c.reversalSpeed){
        this.state='FORWARD';this.fp=0;this.fa=0;this.rev=t;this.below=null;
        this.trace(stamp,'reversal',{backPeakRadS:this.backPeak});
      }
      return null;
    }
    if(this.state==='FORWARD'){
      if(t-this.rev>c.forwardTimeout){this.state='INVALID';this.trace(stamp,'forward_timeout',{peakRadS:this.fp});return null;}
      const p=-peakDot(g,this.axis);this.fa+=Math.max(0,p)*dt;
      if(p>this.fp){this.fp=p;this.pt=t;this.peakStamp=stamp;this.below=null;}
      if(p<this.fp*(1-c.peakDrop)&&this.fp>=c.forwardMinSpeed&&this.fa>=c.forwardMinAngle){
        if(this.below===null)this.below=t;
        if(t-this.below>=c.confirmSeconds){
          this.state='RELEASED';this.trace(stamp,'peak_confirmed',{peakRadS:this.fp,forwardAngleRad:this.fa});
          return this.event={type:'release',timestampNs:String(stamp),peakTimestampNs:String(this.peakStamp),peakRadS:this.fp,confirmationDelayMs:(t-this.pt)*1000,backPeakRadS:this.backPeak,swingAxis:this.axis.map(x=>-x),backAngleAtLockRad:this.backAngle};
        }
      }else this.below=null;
    }
    return null;
  }
}


function createPositionAim(){
 const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
 const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
 const unit=v=>{const n=Math.hypot(...v);return n>1e-8?v.map(x=>x/n):null;};
 const up=[0,0,1], deg=180/Math.PI;
 const wrap=x=>Math.atan2(Math.sin(x),Math.cos(x));
 const map=(x,dead,full)=>Math.sign(x)*Math.min(1,Math.max(0,(Math.abs(x)-dead)/(full-dead)));
 function rotate(q,v){const u=q.slice(0,3),t=cross(u,v).map(x=>2*x),c=cross(u,t);return v.map((x,i)=>x+q[3]*t[i]+c[i]);}
 function basis(raw){
   if(!Array.isArray(raw)||raw.length!==4||!raw.every(Number.isFinite))return null;
   const q=unit(raw);if(!q)return null;
   // Android device axes: +Y points to the phone top, +X to the right edge
   // (volume buttons on Pixel 7 Pro), +Z out of the display.
   const forward=rotate(q,[0,1,0]), edge=rotate(q,[1,0,0]);
   const horizontal=[forward[0],forward[1],0];
   if(Math.hypot(...horizontal)<0.35)return null;
   const heading=unit(horizontal),right=unit(cross(forward,up)),vertical=unit(cross(right,forward));
   return {heading,roll:Math.atan2(dot(edge,right),dot(edge,vertical))};
 }
 let neutral=null;
 return {
   calibrate(q){const b=basis(q);if(!b)return false;neutral=b;return true;},
   reset(){neutral=null;},
   measure(q,options={}){
     const b=basis(q);if(!neutral||!b)return null;
     const roll=wrap(b.roll-neutral.roll)*deg;
     const yaw=Math.atan2(dot(b.heading,cross(neutral.heading,up)),dot(b.heading,neutral.heading))*deg;
     return {roll,yaw,position:map(roll,options.rollDead??3,options.rollFull??25),
       aimDeg:map(yaw,options.yawDead??2,options.yawFull??25)*(options.aimMax??4)};
   }
 };
}


function createSwingLock(config={}){
 const settings={threshold:2.5,confirmMs:40,lookbackMs:100,minLockMs:2000,stillMs:500,stillAccel:.85,stillGyro:.28,maxGapMs:100,...config};
 let history=[],candidate=null,locked=null,last=null,stillSince=null;
 return {
  settings,get locked(){return locked;},get pending(){return candidate!==null;},
  reset(){history=[];candidate=locked=last=stillSince=null;},
  aim(t,value){
   if(locked||!Number.isFinite(t)||!value||!Number.isFinite(value.position)||!Number.isFinite(value.aimDeg))return;
   if(history.length&&t<=history.at(-1).t)return;
   history.push({t,value:{...value}});
   while(history.length&&t-history[0].t>700)history.shift();
  },
  step(t,accel,gyro,canRecover=true){
   if(!Number.isFinite(t)||!Number.isFinite(accel)||accel<0||last!==null&&t<=last)return null;
   if(last!==null&&t-last>settings.maxGapMs){candidate=null;stillSince=null;}
   last=t;
   if(locked){
    if(accel<settings.stillAccel&&Number.isFinite(gyro)&&gyro<settings.stillGyro){
     if(stillSince===null)stillSince=t;
     if(canRecover&&t-locked.t>=settings.minLockMs&&t-stillSince>=settings.stillMs){
      const event={type:'unlock',t,lockTime:locked.t,reason:'stillness'};
      locked=null;candidate=null;stillSince=null;history=[];return event;
     }
    }else stillSince=null;
    return null;
   }
   if(accel<settings.threshold){candidate=null;return null;}
   if(!candidate){
    const cutoff=t-settings.lookbackMs;
    const before=history.filter(h=>h.t<=t);
    const pick=before.filter(h=>h.t<=cutoff).at(-1)??before[0];
    if(!pick||t-pick.t>settings.lookbackMs+150)return null;
    candidate={onset:t,aimTime:pick.t,aim:{...pick.value},peakAccel:accel};
   }
   candidate.peakAccel=Math.max(candidate.peakAccel,accel);
   if(t-candidate.onset>=settings.confirmMs){
    locked={type:'lock',t,...candidate};candidate=null;stillSince=null;return locked;
   }
   return null;
  }
 };
}


function createFullCycle(){
 const detector=new BowlingPeakDetector({guardSeconds:0});
 let pre=[],active=false,release=null,lockTime=null;
 const ms=s=>Number(BigInt(s.timestampNs))/1e6;
 return {
  get release(){return release;},get active(){return active;},
  config:detector.config,
  reset(){pre=[];active=false;release=null;lockTime=null;detector.arm(null);},
  diagnostics(){return detector.diagnostics();},
  push(s){
   if(s.sensor!=='orientation'&&s.sensor!=='gyroscope')return null;
   if(!active){
    pre.push(s);const t=ms(s);pre=pre.filter(p=>t-ms(p)<=450).slice(-240);return null;
   }
   if(release)return null;
   const event=detector.push(s);
   if(event)release={...event,lockTime};
   return release;
  },
  lock(event){
   if(active)return null;
   active=true;release=null;lockTime=event.t;
   const start=event.onset-120;
   detector.arm(String(BigInt(Math.round(start*1e6))));
   const buffered=pre.filter(s=>ms(s)>=start).sort((a,b)=>ms(a)-ms(b));
   // Keep the earliest preceding orientation when available to seed gyro projection.
   const preceding=pre.filter(s=>s.sensor==='orientation'&&ms(s)<start).sort((a,b)=>ms(b)-ms(a))[0];
   if(preceding)buffered.unshift(preceding);
   pre=[];
   for(const s of buffered){const found=this.push(s);if(found)return found;}
   return null;
  },
  canRecover(t){return !active||!!release||t-lockTime>=4000;}
 };
}

const clampAuto=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const toControls=m=>({x:m.position*.43,angle:clampAuto(m.aimDeg*Math.PI/180,-.065,.065)});

// Live controller: the same causal detector, aim mapping and lock gate as the
// Android transition playground. The older recognizer supplies calibration
// and sensor-health accounting only; it never decides a live delivery.
export class AutoBowlingMotionRecognizer extends BowlingMotionRecognizer {
  constructor(){
    super();
    this.model=createPositionAim();
    this.gate=createSwingLock();
    this.cycle=createFullCycle();
    this.autoAim={x:0,angle:0};
    this.filteredAim=null;
    this.aimStamp=null;
    this.gyroSample=null;
    this.validAimStamp=null;
    this.lockCount=0;
    this.lastLock=null;
    this.resetSerial=0;
  }
  get gestureInProgress(){return !!this.gate?.locked;}
  aim(){return {...(this.locked||this.autoAim||{x:0,angle:0}),power:.72,spin:0};}
  arm(){return false;} // No manual arming in live motion mode.
  _rebaseControls(){} // Keep the calibrated physical neutral across turns.
  _resetDetection(){
    super._resetDetection();
    this.gate?.reset();this.cycle?.reset();
    this.armed=false;this.locked=null;
    this.filteredAim=null;this.aimStamp=null;this.validAimStamp=null;this.gyroSample=null;
    this.resetSerial=(this.resetSerial||0)+1;
  }
  beginCalibration(){
    this.model.reset();this.autoAim={x:0,angle:0};
    super.beginCalibration();
  }
  finishCalibration(now){
    if(!super.finishCalibration(now))return false;
    if(!this._hasLinearAcceleration||!this.referenceOrientation){
      this.calibrated=false;this.calibrationFailureReason='acceleration_samples_missing';return false;
    }
    const q=this.referenceOrientation;
    if(!this.model.calibrate([q.x,q.y,q.z,q.w])){
      this.calibrated=false;this.calibrationFailureReason='orientation_unstable';return false;
    }
    this.autoAim={x:0,angle:0};return true;
  }
  setGameContext(context){
    const previous=this.gameReady;
    const changed=super.setGameContext(context);
    if(previous&&!this.gameReady)this._resetDetection();
    return changed;
  }
  telemetry(){
    const phase=this.cycle?.diagnostics().state;
    const stage=this.gate?.locked?({SEEK:1,BACK:2,FORWARD:3,RELEASED:4}[phase]||1):0;
    return {...super.telemetry(),armed:this.armed?1:0,gestureStage:stage,progress:stage/4};
  }
  addSample(input,arrivalMs=performance.now()){
    // Native lab exports string ns; the Companion bridge supplies numeric ns.
    if(!input||!Number.isSafeInteger(Number(input.timestampNs))||
       ![input.x,input.y,input.z].every(Number.isFinite))return null;
    const sample={...input,timestampNs:Number(input.timestampNs)};
    const serial=this.resetSerial,wasArmed=this.armed;
    this.armed=false;
    super.addSample(sample,arrivalMs); // calibration/health only
    if(serial!==this.resetSerial)return null;
    this.armed=wasArmed;
    if(!this.calibrated||!this.gameReady||
       (this.gameEpoch!=null&&this.spentEpoch===this.gameEpoch))return null;
    const t=sample.timestampNs/1e6;
    const s={...sample,timestampNs:String(sample.timestampNs)};
    const release=this.cycle.push(s);
    if(release)return this._releaseAuto(release);
    if(s.sensor==='orientation'){
      const m=this.model.measure([s.x,s.y,s.z,s.w]);
      this.validAimStamp=m?t:null;
      if(!m){this.aimStamp=null;this.filteredAim=null;return null;}
      if(this.gate.locked)return null;
      const dt=this.aimStamp===null?1:(t-this.aimStamp)/1000;
      this.aimStamp=t;
      const a=1-Math.exp(-Math.max(0,dt)/.035);
      const old=this.filteredAim;
      this.filteredAim={...m,position:old?old.position+a*(m.position-old.position):m.position,
        aimDeg:old?old.aimDeg+a*(m.aimDeg-old.aimDeg):m.aimDeg};
      this.autoAim=toControls(this.filteredAim);
      this.gate.aim(t,this.filteredAim);
    }else if(s.sensor==='gyroscope'){
      this.gyroSample={t,value:Math.hypot(s.x,s.y,s.z)};
    }else if(s.sensor==='linearAcceleration'){
      const gyro=this.gyroSample&&Math.abs(t-this.gyroSample.t)<=100?this.gyroSample.value:NaN;
      const valid=this.validAimStamp!==null&&Math.abs(t-this.validAimStamp)<=100;
      const event=this.gate.step(t,Math.hypot(s.x,s.y,s.z),gyro,this.cycle.canRecover(t)&&valid);
      if(event?.type==='lock'){
        // Never lock an obsolete aim after orientation left the valid range.
        if(!valid){this._resetDetection();return null;}
        this.locked=toControls(event.aim);this.armed=true;
        this.lastLock={...event,controls:{...this.locked}};this.lockCount++;
        const buffered=this.cycle.lock(event);
        if(buffered)return this._releaseAuto(buffered);
      }else if(event?.type==='unlock'){
        this._resetDetection();this.lastRejection='missed_release';this.rejections++;
      }
    }
    return null;
  }
  _releaseAuto(event){
    if(!this.armed||!this.locked||!this.gameReady||
       (this.gameEpoch!=null&&this.spentEpoch===this.gameEpoch))return null;
    const controls={...this.locked};
    this.autoAim=controls;
    // Initial arcade power mapping, not a measured ball-speed calibration.
    const power=clampAuto(this.profile.powerFloor+(1-this.profile.powerFloor)*
      clampAuto((event.peakRadS-3)/9,0,1),.18,1);
    const action={position:controls.x,angle:controls.angle,power,spin:0,
      peakAngularSpeed:event.peakRadS,peakLinearSpeed:0,peakLinearAcceleration:0,
      arcRad:event.backAngleAtLockRad,durationMs:Number(event.timestampNs)/1e6-this.lastLock.onset,
      recognitionLatencyMs:event.confirmationDelayMs,
      estimatedReleaseAgeMs:event.confirmationDelayMs+this._lastQueueAgeMs+
        this._lastNativeBatchAgeMs+this._lastBridgeAgeMs,
      preparationProgress:1,trigger:'auto_peak',metrics:{...event}};
    this.lastAction=action;this.lastAcceptance={...event,power,spin:0};
    this.acceptances++;
    if(this.gameEpoch!=null)this.spentEpoch=this.gameEpoch;
    this.disarm('thrown');
    return action;
  }
}
export {BowlingPeakDetector,createPositionAim,createSwingLock,createFullCycle};
