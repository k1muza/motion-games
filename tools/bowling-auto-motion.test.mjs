import test from 'node:test';
import assert from 'node:assert/strict';
import {AutoBowlingMotionRecognizer} from '../assets/display/bowling-auto-motion.mjs';
import {bowlingCycleSamples} from './bowling-auto-motion-fixture.mjs';
function setup(){
 const r=new AutoBowlingMotionRecognizer();
 r.setGameContext({ready:true,epoch:1,mode:'family'});r.beginCalibration();
 for(let i=1;i<=120;i++){
  const timestampNs=i*10e6;
  for(const s of [{sensor:'orientation',x:0,y:0,z:0,w:1},{sensor:'accelerometer',x:0,y:0,z:9.80665},{sensor:'gyroscope',x:0,y:0,z:0},{sensor:'linearAcceleration',x:0,y:0,z:0}])
   r.addSample({...s,timestampNs},i*10);
 }
 assert.equal(r.finishCalibration(1200),true);
 return r;
}
function feed(r,samples){const actions=[];for(const s of samples){const a=r.addSample(s,s.timestampNs/1e6);if(a)actions.push(a);}return actions;}
test('auto aim, acceleration lock, peak release and duplicate suppression across turns',()=>{
 const r=setup(), aim=bowlingCycleSamples(1.2e9,{swing:false,roll:.25,yaw:-.2});
 assert.equal(feed(r,aim).length,0);assert.ok(r.aim().x>0);assert.ok(r.aim().angle>0);
 const first=feed(r,bowlingCycleSamples(2.4e9,{roll:.25,yaw:-.2}));
 assert.equal(first.length,1);assert.equal(r.lockCount,1);assert.ok(first[0].position>0);assert.ok(first[0].angle>0);assert.ok(first[0].recognitionLatencyMs<100);
 assert.equal(feed(r,bowlingCycleSamples(3.6e9)).length,0);
 r.setGameContext({ready:true,epoch:2,mode:'family'});
 assert.equal(feed(r,bowlingCycleSamples(4.8e9)).length,1);
});
test('inactive turn and interrupted swing cannot deliver',()=>{
 const r=setup();r.setGameContext({ready:false,epoch:1,mode:'family'});
 assert.equal(feed(r,bowlingCycleSamples(1.2e9)).length,0);
 r.setGameContext({ready:true,epoch:2,mode:'family'});
 const samples=bowlingCycleSamples(2.4e9);
 assert.equal(feed(r,samples.slice(0,200)).length,0);r.interrupt('dropped_samples');
 assert.equal(feed(r,samples.slice(200)).length,0);
});
