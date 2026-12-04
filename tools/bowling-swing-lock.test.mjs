import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../assets/motion_lab/index.html',import.meta.url),'utf8');
const create=vm.runInNewContext(html.split('// BEGIN SWING LOCK MODEL')[1].split('// END SWING LOCK MODEL')[0]+'\ncreateSwingLock');
const a={roll:0,yaw:0,position:-.4,aimDeg:1}, b={roll:20,yaw:20,position:.9,aimDeg:3};
test('sustained acceleration freezes pre-onset aim, not current aim',()=>{
 const g=create();g.aim(0,a);g.aim(100,a);g.aim(180,b);
 assert.equal(g.step(200,2.6,1),null);assert.equal(g.step(220,3,1),null);
 const e=g.step(240,3,1);assert.equal(e.type,'lock');assert.equal(e.aim.position,-.4);assert.equal(e.aimTime,100);assert.equal(e.onset,200);
 g.aim(260,b);assert.equal(g.locked.aim.position,-.4);
});
test('brief pause and continued motion cannot unlock; stillness rearms',()=>{
 const g=create({confirmMs:0});g.aim(0,a);g.step(100,3,1);
 for(let t=120;t<1200;t+=20)assert.equal(g.step(t,0,0),null);
 for(let t=1200;t<2500;t+=20)assert.equal(g.step(t,3,1),null);
 for(let t=2500;t<3000;t+=20)assert.equal(g.step(t,.1,.1),null);
 assert.equal(g.step(3000,.1,.1).type,'unlock');assert.equal(g.locked,null);
});
test('slow movement, isolated spikes, data gaps and stale aim do not lock',()=>{
 const g=create();g.aim(100,a);
 for(let t=100;t<=200;t+=20)assert.equal(g.step(t,2.4,0),null);
 g.step(220,3,1);g.step(240,0,0);assert.equal(g.pending,false);
 g.aim(400,a);g.step(420,3,1);assert.equal(g.step(600,3,1),null);assert.equal(g.step(620,3,1),null);
 const stale=create();stale.aim(0,a);assert.equal(stale.step(1000,4,1),null);
});
test('missing gyro blocks unlock, no calibration history blocks lock',()=>{
 const g=create({confirmMs:0});assert.equal(g.step(100,3,1),null);g.aim(200,a);assert.equal(g.step(300,3,1).type,'lock');
 for(let t=320;t<4000;t+=20)assert.equal(g.step(t,0,NaN),null);
});
test('inline lab script parses',()=>new vm.Script(html.split('<script>')[1].split('</script>')[0]));
