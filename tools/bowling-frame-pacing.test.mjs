import assert from 'node:assert/strict';
import test from 'node:test';
import {frameDelta,advanceDelivery,runFixedSteps} from '../assets/display/games/bowling/frame-pacing.mjs';
const DT=1/120;
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);

for(const hz of [60,30,20,15,10,4])test(`delivery uses elapsed time at ${hz} FPS`,()=>{
 let time=0,releases=0,frames=0;
 while(time<.75){
  const d=advanceDelivery(time,1/hz);time=d.time;releases+=Number(d.release);frames++;
  assert.ok(frames<=Math.ceil(.75*hz)+1);
 }
 assert.equal(releases,1);
});
test('release transfers only the post-release elapsed time into ball physics',()=>{
 const d=advanceDelivery(.70,.10);
 assert.equal(d.release,true);near(d.time,.80);near(d.rollingDt,.05);
 assert.equal(advanceDelivery(.80,.10).release,false);
});
for(const hz of [60,30,20,15])test(`maintains 120 Hz fixed steps at ${hz} FPS`,()=>{
 let acc=0,steps=0,dropped=0;
 for(let i=0;i<hz;i++){
  const r=runFixedSteps(acc,1/hz,DT,()=>steps++,()=>false);acc=r.acc;dropped+=r.droppedSeconds;
 }
 assert.equal(steps,120);near(dropped,0);
});
test('a 250 ms stall is limited to 8 steps and reports omitted whole steps',()=>{
 let steps=0;
 const r=runFixedSteps(.002,.25,DT,()=>steps++,()=>false);
 assert.equal(steps,8);near(r.droppedSeconds,22*DT);near(r.acc,.002);
});
test('stops immediately when the simulation finishes',()=>{
 let steps=0;
 const r=runFixedSteps(0,.25,DT,()=>steps++,()=>steps===3);
 assert.equal(steps,3);near(r.acc,0);near(r.droppedSeconds,0);
});
test('frame statistics retain actual stall duration separately from simulation time',()=>{
 const d=frameDelta(500,100);
 near(d.raw,.4);near(d.dt,.25);near(frameDelta(0,null).dt,0);
});
