// Family-mode assistance for Smash Tennis. Plain math only (no three.js, no DOM) so it can be
// unit-tested in Node and shared by every player slot (CPU, phone player, a future second phone).
//
// Family mode separates *when the player swung* from *when the racket meets the ball*:
//  - the character runs to a contact point chosen from the ball's predicted flight (planContact);
//  - the phone timestamps the swing and reports how old it is, so the TV judges the player's
//    intended timing (intentTime) rather than the moment the packet happened to arrive;
//  - an accepted swing re-times the stroke animation so its contact frame meets the ball (strokeTiming).
// Timing and swing speed still decide the quality and direction of the return (judge, familyShot).

export const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));

// Accepted swing window around the ideal moment, in seconds. Level = the CPU difficulty selector
// (Relaxed / Balanced / Challenging). Starting points from the design brief; Easy's late side is widened
// from 200 to 250 ms because unknown TV display lag (20-120 ms, only DISPLAY_LAG is subtracted) always
// makes swings look late, and simulated beginners missed mostly on that side. Tune from physical play.
export const WINDOWS={
 easy:{early:.40,late:.25},
 normal:{early:.25,late:.12},
 hard:{early:.12,late:.085},
};
// Typical TV display lag: the player sees the ball this much later than the simulation clock.
// Swings are judged against what the player saw. Needs calibration on real TVs (game mode ~20 ms, others 100 ms+).
export const DISPLAY_LAG=.05;

export const FAMILY={
 moveSpeed:5.6,   // m/s, auto-positioning top speed (CPU easy is 4.3, manual 6.1)
 accel:17,        // m/s², keeps starts and stops smooth
 setBuffer:.14,   // arrive this long before the swing has to start
 reaction:.10,    // pause after the opponent's hit before running, so it reads as a reaction
 heightTolerance:.45,
 minLead:.06,     // shortest time from swing input to racket contact
 lunge:7.5,       // m/s, extra steering allowed during a swing (late swings, stretched plans)
 reach:1.25,      // m, ball-to-sweet-spot distance still accepted at contact (contact correction)
 maxStretch:1.6, minStretch:.62, // animation time-scale limits when re-timing a stroke
 home:{x:0,z:-7.0},
 slack:.25,       // prefer contacts where the ball stays hittable this long afterwards (absorbs late swings)
 lateHeight:.35,  // extra height correction accepted when a late swing meets the ball further along
 lag:.17,         // initial expected swing pipeline latency (s) before any swing has been measured
 minCue:.5,       // the swing cue must leave at least this long to see it coming
 cueLead:.04,     // margin for pipeline jitter: arriving early is absorbed by slowing the stroke, late is not
};

// Expected latency from a real swing to its arrival in the game, learned per player from measured ages.
export function updateLag(previous,ageMs,netMs){return previous*.7+clamp(((Number(ageMs)||0)+(Number(netMs)||0))/1000,0,.4)*.3}
// The moment the player should swing so the swing arrives in time for contact at `contactAt`.
export function swingMoment(contactAt,lag){return contactAt-lag-FAMILY.minLead-DISPLAY_LAG-FAMILY.cueLead}

// Seconds of game clock when the player actually swung. ageMs comes from the phone (time since the swing's
// peak, which can be slightly negative when a fast frame rate confirms the swing before its peak);
// netMs is the one-way network estimate (half the TV↔phone round trip).
// netMs is capped: it is an RTT/2 estimate from the controller, not a measured one-way delay.
export const MAX_NET_MS=250;
export function intentTime(clock,ageMs=0,netMs=0){return clock-(clamp(Number(ageMs)||0,-200,1000)+clamp(Number(netMs)||0,0,MAX_NET_MS))/1000}

// offset < 0 means early. Returns ok, verdict (great/good/early/late), quality 0..1 and direction -1 (early) .. 1 (late).
export function judge(offset,win){
 if(offset<-win.early)return {ok:false,verdict:'early',offset};
 if(offset>win.late)return {ok:false,verdict:'late',offset};
 const norm=offset<0?-offset/win.early:offset/win.late;
 return {ok:true,verdict:norm<=.45?'great':'good',quality:1-norm,direction:offset<0?-norm:norm,offset};
}

// First moment in [from, from+within] when the ball is at hitting height (height ±tolerance) before its
// second bounce. Lets a late swing meet a ball that is still dropping into or rising out of range.
export function reachableAfter(samples,from,within,height,tolerance){
 for(let t=from;t<=from+within+1e-9;t+=1/60){const b=ballAt(samples,t);if(!b||b.bounces>=2)return null;if(Math.abs(b.y-height)<=tolerance)return b}
 return null;
}

// Linear interpolation into the flight samples ({at,x,y,z,bounces}, evenly spaced). Null outside the flight.
export function ballAt(samples,time){
 if(!samples.length||time<samples[0].at||time>samples[samples.length-1].at)return null;
 const dt=samples.length>1?samples[1].at-samples[0].at:1;
 const i=Math.min(samples.length-2,Math.max(0,Math.floor((time-samples[0].at)/dt)));
 const a=samples[i],b=samples[i+1]||a,f=b===a?0:clamp((time-a.at)/(b.at-a.at),0,1);
 return {at:time,x:a.x+(b.x-a.x)*f,y:a.y+(b.y-a.y)*f,z:a.z+(b.z-a.z)*f,bounces:a.bounces};
}

// Chooses one contact for the whole incoming shot: which stroke, where to stand and when the ball arrives.
// opts: {now,pos:{x,z},sign(+1 near side, -1 far side),strokes:{forehand:{time,off:{x,y,z}},backhand:{...}},
//        speed,mustBounce,prefer,bounds:{x,zMin,zMax}} (bounds in the player's own frame: z*sign)
export function planContact(samples,opts){
 const {now,pos,sign,strokes,speed=FAMILY.moveSpeed,mustBounce=false,prefer=null,lag=FAMILY.lag}=opts;
 const bounds=opts.bounds||{x:4.65,zMin:-9.0,zMax:-1.65};
 let best=null,fallback=null;
 for(const s of samples){
  const t=s.at-now,swingAt=swingMoment(s.at,lag);
  if(s.z*sign>-1.4||(mustBounce&&s.bounces===0))continue;
  if(swingAt-now<FAMILY.minCue)continue;
  const later=ballAt(samples,s.at+FAMILY.slack);
  for(const kind of ['forehand','backhand']){
   const c=strokes[kind];if(!c)continue;
   const target={x:s.x-c.off.x,z:s.z-c.off.z};
   if(Math.abs(target.x)>bounds.x||target.z*sign<bounds.zMin||target.z*sign>bounds.zMax)continue;
   if(t<c.time+.16)continue;
   const height=Math.abs(s.y-c.off.y);if(height>FAMILY.heightTolerance)continue;
   // Slack: a slightly late swing should still find the ball within reach a moment later.
   const slack=later&&later.bounces===s.bounces&&Math.abs(later.y-c.off.y)<=FAMILY.heightTolerance+.2?0:1.4;
   const dist=Math.hypot(target.x-pos.x,target.z-pos.z),available=Math.max(0,t-c.time-FAMILY.setBuffer-FAMILY.reaction);
   const cost=height*5+dist*.22+slack+(s.bounces===0?.9:0)+Math.max(0,t-1.7)*.5+(prefer&&kind!==prefer?.18:0)+(kind==='backhand'?.08:0);
   const plan={kind,at:s.at,swingAt,target,ball:{x:s.x,y:s.y,z:s.z},cost,stretch:false};
   if(dist<=speed*available+.25){if(!best||cost<best.cost)best=plan}
   else{const late=dist-speed*available;plan.cost+=late*2.5;plan.stretch=true;if(!fallback||plan.cost<fallback.cost)fallback=plan}
  }
 }
 return best||fallback;
}

// How to play an accepted stroke so its contact frame lands at contactAt.
// Returns {delay (wait before starting), skip (animation seconds to skip), scale (animation speed)}.
export function strokeTiming(now,contactAt,contactTime){
 const wait=contactAt-now;
 if(wait>=contactTime/FAMILY.minStretch)return {delay:wait-contactTime/FAMILY.minStretch,skip:0,scale:FAMILY.minStretch};
 if(wait>=contactTime)return {delay:0,skip:0,scale:contactTime/wait};
 const w=Math.max(wait,1e-3),scale=Math.min(FAMILY.maxStretch,contactTime/w);
 return {delay:0,skip:Math.max(0,contactTime-w*scale),scale};
}

// Where an assisted return goes. Early swings pull cross-court, late swings push the other way, like
// a real racket face. Family returns always land in: the player loses points by missing, not by aiming.
export function familyShot(j,power,kind,sign){
 const side=kind==='forehand'?1:-1;
 const lateral=clamp(-j.direction*side*2.7,-3.3,3.3)*sign;
 const depth=5.2+j.quality*.9+power*.5;
 const time=1.48-.34*power*(.55+.45*j.quality);
 return {x:lateral,z:sign*Math.min(depth,6.9),time};
}

// CPU behaviour per level for Family play. Advanced keeps the original CPU (see game.js `difficulty`).
// flight: [base, power factor] seconds of flight; spread: how far from the player it aims; mistake chance
// per CPU shot = min(max, base + perShot × shots beyond `after`) plus `pressure` after a great player shot.
export const CPU={
 easy:{flight:[1.82,.20],depth:[4.9,5.9],spread:1.3,serve:1.40,mistake:{base:.02,perShot:.055,after:4,max:.45,pressure:.22}},
 normal:{flight:[1.60,.28],depth:[5.2,6.4],spread:2.1,serve:1.22,mistake:{base:.03,perShot:.035,after:4,max:.35,pressure:.08}},
 hard:{flight:[1.42,.38],depth:[5.7,6.8],spread:2.9,serve:1.05,mistake:{base:.015,perShot:.015,after:6,max:.18,pressure:.05}},
};
export function mistakeChance(level,rally,pressure=false){
 const m=(CPU[level]||CPU.normal).mistake;
 return Math.min(m.max,m.base+m.perShot*Math.max(0,rally-m.after))+(pressure?m.pressure:0);
}
// Believable mistakes: into the net, long, or wide. Returns null for a good shot.
export function cpuMistake(random,level,rally,pressure=false){
 if(random()>=mistakeChance(level,rally,pressure))return null;
 const r=random();return r<.4?'net':r<.75?'long':'wide';
}
// A CPU return: aimed near the opponent so it stays reachable, with variety from the seeded random source.
export function cpuShot(random,level,opponentX,power,sign,mistake=null){
 const c=CPU[level]||CPU.normal;
 let x=clamp(opponentX*.5+(random()*2-1)*c.spread,-3.4,3.4),depth=c.depth[0]+random()*(c.depth[1]-c.depth[0]);
 let time=c.flight[0]-c.flight[1]*power;
 if(mistake==='long')depth=8.6+random()*.8;
 if(mistake==='wide')x=(x<0?-1:1)*(4.8+random()*.6);
 if(mistake==='net'){depth=2.2+random()*.8;time*=.8}
 return {x,z:sign*depth,time,clearNet:mistake!=='net'};
}

// Small seeded PRNG (mulberry32) so CPU variety and mistakes are reproducible in tests.
export function rng(seed=1){let a=seed>>>0;return()=>{a=a+0x6D2B79F5>>>0;let t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return((t^t>>>14)>>>0)/4294967296}}

// Arrive-style movement: accelerate toward the target and brake to stop on it. Velocity never changes by
// more than accel·dt per step (no snapping), so starts, turns and stops stay smooth; it only settles
// exactly onto the target once it is there and almost stationary.
export function approach(pos,vel,target,dt,maxSpeed=FAMILY.moveSpeed,accel=FAMILY.accel){
 const dx=target.x-pos.x,dz=target.z-pos.z,dist=Math.hypot(dx,dz),lim=accel*dt;
 if(dist<.0015&&Math.hypot(vel.x,vel.z)<=lim)return {x:target.x,z:target.z,vx:0,vz:0};
 // Braking speed with a margin (.8 of the limit) so curved arrivals still stop in time.
 const want=Math.min(maxSpeed,Math.sqrt(2*accel*.8*dist));
 const wx=dist<1e-6?0:dx/dist*want,wz=dist<1e-6?0:dz/dist*want;
 let ax=wx-vel.x,az=wz-vel.z;const a=Math.hypot(ax,az);if(a>lim){ax*=lim/a;az*=lim/a}
 const vx=vel.x+ax,vz=vel.z+az;
 return {x:pos.x+vx*dt,z:pos.z+vz*dt,vx,vz};
}
