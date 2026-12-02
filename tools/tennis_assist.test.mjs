// Unit tests for the Family-mode assistance module (pure math, no browser).
//   node --test tools/tennis_assist.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {WINDOWS,FAMILY,DISPLAY_LAG,judge,intentTime,ballAt,planContact,strokeTiming,familyShot,mistakeChance,cpuMistake,cpuShot,rng,approach,reachableAfter,swingMoment,updateLag} from '../assets/display/games/tennis/assist.js';

const STEP=1/120;
// Ballistic flight with the game's bounce rule, from the far court towards the near (z<0) player.
function flight(from,v,now=0,horizon=2.8,r=.216){
 const s=[],q={...from},w={...v};let bounces=0;
 for(let i=1;i*STEP<=horizon;i++){q.x+=w.x*STEP;q.y+=w.y*STEP-.5*9.81*STEP*STEP;q.z+=w.z*STEP;w.y-=9.81*STEP;
  if(q.y<=r&&w.y<0){if(++bounces>=2)break;q.y=r;w.y=-w.y*.76;w.x*=.91;w.z*=.91}
  s.push({at:now+i*STEP,x:q.x,y:q.y,z:q.z,bounces})}
 return s;
}
const strokes={forehand:{time:1/3,off:{x:-1.87,y:1.04,z:1.77}},backhand:{time:.25,off:{x:1.05,y:1.56,z:2.0}}};
const cpuShotFlight=()=>flight({x:0,y:1.5,z:4.5},{x:0,y:5.2,z:-6.4});

test('judge accepts the window, rates the centre higher, rejects outside', () => {
 const w=WINDOWS.easy;
 assert.equal(judge(0,w).verdict,'great');
 assert.equal(judge(-w.early*.8,w).verdict,'good');
 assert.equal(judge(w.late*.9,w).ok,true);
 assert.equal(judge(-w.early-.01,w).verdict,'early');
 assert.equal(judge(w.late+.01,w).verdict,'late');
 assert.ok(judge(-.1,w).direction<0&&judge(.1,w).direction>0);
 assert.ok(judge(0,w).quality>judge(.15,w).quality);
});
test('windows narrow with difficulty', () => {
 assert.ok(WINDOWS.easy.early>WINDOWS.normal.early&&WINDOWS.normal.early>WINDOWS.hard.early);
 assert.ok(WINDOWS.easy.late>WINDOWS.normal.late&&WINDOWS.normal.late>WINDOWS.hard.late);
});
test('intent time removes pipeline and network delay', () => {
 assert.equal(intentTime(10,150,20),10-.17);
 assert.equal(intentTime(10,undefined,-5),10);
 // A reported network delay is an estimate: it is credited only up to MAX_NET_MS.
 assert.equal(intentTime(10,0,2500),10-.25);
});
test('swing moment leads contact by expected lag, minimum lead and display lag', () => {
 assert.ok(Math.abs(swingMoment(5,.2)-(5-.2-FAMILY.minLead-DISPLAY_LAG-FAMILY.cueLead))<1e-9);
 const lag=updateLag(.17,300,20);assert.ok(lag>.17&&lag<.32);
});
test('ballAt interpolates and returns null outside the flight', () => {
 const s=cpuShotFlight(),mid=s[50];
 assert.deepEqual(ballAt(s,mid.at).x,mid.x);
 assert.equal(ballAt(s,-1),null);
 assert.equal(ballAt(s,s[s.length-1].at+99),null);
});
test('plan picks a ground stroke at hitting height that the player can reach in time', () => {
 const s=cpuShotFlight(),plan=planContact(s,{now:0,pos:{x:0,z:-7},sign:1,strokes,mustBounce:true});
 assert.ok(plan,'a plan exists');
 const sample=ballAt(s,plan.at);assert.ok(sample.bounces===1,'after the bounce');
 assert.ok(Math.abs(sample.y-strokes[plan.kind].off.y)<=FAMILY.heightTolerance);
 const dist=Math.hypot(plan.target.x,plan.target.z+7);
 assert.ok(dist<=FAMILY.moveSpeed*(plan.at-strokes[plan.kind].time-FAMILY.setBuffer-FAMILY.reaction)+.25,'reachable');
 assert.ok(plan.swingAt<plan.at&&plan.swingAt>=FAMILY.minCue,'cue leaves time to react');
 assert.equal(plan.stretch,false);
});
test('plan is stable: replanning from the same state gives the same contact', () => {
 const s=cpuShotFlight(),o={now:0,pos:{x:.5,z:-7},sign:1,strokes,mustBounce:true};
 assert.deepEqual(planContact(s,o),planContact(s,o));
});
test('far side player plans in its own half', () => {
 const s=flight({x:0,y:1.5,z:-4.5},{x:0,y:5.2,z:6.4}),plan=planContact(s,{now:0,pos:{x:0,z:7},sign:-1,strokes:{forehand:{...strokes.forehand,off:{x:1.87,y:1.04,z:-1.77}},backhand:{...strokes.backhand,off:{x:-1.05,y:1.56,z:-2}}},mustBounce:true});
 assert.ok(plan&&plan.target.z>1.6);
});
test('stroke timing: early swings slow the animation, late swings speed it up, contact lands on time', () => {
 const c=1/3;
 for(const wait of [.9,.5,.4,c,.2,.08]){
  const t=strokeTiming(0,wait,c);
  assert.ok(t.scale>=FAMILY.minStretch-1e-9&&t.scale<=FAMILY.maxStretch+1e-9);
  // Animation reaches its contact frame exactly at the contact moment.
  assert.ok(Math.abs(t.delay+(c-t.skip)/t.scale-wait)<1e-9,'wait '+wait);
 }
 assert.equal(strokeTiming(0,c,c).scale,1);
});
test('family returns always land in the opposite court and timing steers direction', () => {
 for(const q of [0,.5,1])for(const d of [-1,0,1])for(const kind of ['forehand','backhand'])for(const sign of [1,-1]){
  const s=familyShot({quality:q,direction:d},.3+q*.7,kind,sign);
  assert.ok(Math.abs(s.x)<=4.0&&s.z*sign>2&&s.z*sign<7.8&&s.time>.9);
 }
 assert.ok(familyShot({quality:.5,direction:-1},.6,'forehand',1).x>0);
 assert.ok(familyShot({quality:.5,direction:1},.6,'forehand',1).x<0);
});
test('CPU mistakes are rare early in a rally, grow later, and rise after a great shot', () => {
 assert.ok(mistakeChance('easy',1)<.05);
 assert.ok(mistakeChance('easy',12)>mistakeChance('easy',5));
 assert.ok(mistakeChance('easy',5,true)>mistakeChance('easy',5));
 assert.ok(mistakeChance('hard',10)<mistakeChance('easy',10));
 const r=rng(3);let n=0;for(let i=0;i<4000;i++)if(cpuMistake(r,'easy',1))n++;
 assert.ok(n/4000<.05);
});
test('CPU shots stay in unless a mistake is chosen, and mistakes go out or into the net', () => {
 const r=rng(9);
 for(let i=0;i<200;i++){const s=cpuShot(r,'easy',1,.6,-1);assert.ok(Math.abs(s.x)<=4.365&&s.z<0&&s.z>-7.8&&s.clearNet)}
 assert.ok(cpuShot(r,'easy',0,.6,-1,'long').z<-7.8);
 assert.ok(Math.abs(cpuShot(r,'easy',0,.6,-1,'wide').x)>4.365);
 assert.equal(cpuShot(r,'easy',0,.6,-1,'net').clearNet,false);
});
test('rng is reproducible', () => {const a=rng(5),b=rng(5);for(let i=0;i<10;i++)assert.equal(a(),b())});
test('approach is smooth: bounded acceleration, arrives, no snapping', () => {
 const dt=1/120;
 for(const [tx,tz,vx,vz] of [[3,-6,0,0],[-2,-8.5,2,0],[0.3,-7,-3,1],[0,-7,1.5,-1.5]]){
  let pos={x:0,z:-7},vel={x:vx,z:vz},maxDv=0;
  for(let i=0;i<600;i++){const r=approach(pos,vel,{x:tx,z:tz},dt);maxDv=Math.max(maxDv,Math.hypot(r.vx-vel.x,r.vz-vel.z));pos={x:r.x,z:r.z};vel={x:r.vx,z:r.vz};
   assert.ok(Math.hypot(vel.x,vel.z)<=FAMILY.moveSpeed+1e-6)}
  assert.ok(maxDv<=FAMILY.accel*dt+1e-9,'acceleration bounded');
  assert.ok(Math.hypot(pos.x-tx,pos.z-tz)<.002,'arrived');
 }
});
test('reachableAfter finds the next in-range moment and stops at the second bounce', () => {
 const s=cpuShotFlight(),plan=planContact(s,{now:0,pos:{x:0,z:-7},sign:1,strokes,mustBounce:true});
 const b=reachableAfter(s,plan.at,.2,strokes[plan.kind].off.y,FAMILY.heightTolerance);
 assert.ok(b&&b.at>=plan.at);
 assert.equal(reachableAfter(s,s[s.length-1].at+.01,.2,1,.5),null);
});
