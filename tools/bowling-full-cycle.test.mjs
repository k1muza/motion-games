import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../assets/motion_lab/index.html',import.meta.url),'utf8');
const block=name=>html.split('// BEGIN '+name)[1].split('// END '+name)[0];
const {createFullCycle,createSwingLock}=vm.runInNewContext(block('BOWLING PEAK DETECTOR')+block('SWING LOCK MODEL')+block('FULL BOWLING CYCLE')+'\n({createFullCycle,createSwingLock})');
function swing(c,start=0,lockAt=240){
 const events=[];let locked=false;
 for(let t=0;t<=1400;t+=8){
  const tt=t+start, ns=String(tt*1e6);
  const omega=t<200?0:t<480?-7:t<560?0:t<840?9:0;
  for(const s of [{sensor:"orientation",timestampNs:ns,x:0,y:0,z:0,w:1},{sensor:"gyroscope",timestampNs:ns,x:omega,y:0,z:0}]){
   const e=c.push(s);if(e)events.push(e);
  }
  if(!locked&&t>=lockAt){locked=true;const e=c.lock({t:tt,onset:tt-40});if(e)events.push(e);}
 }
 return events;
}
test('full cycle has one release even with late lock and repeats after reset',()=>{
 const c=createFullCycle();let e=swing(c);assert.equal(e.length,1);assert.equal(e[0].lockTime,240);assert.ok(c.canRecover(1000));
 assert.equal(c.push({sensor:'gyroscope',timestampNs:'1500000000',x:0,y:0,z:0}),null);
 c.reset();e=swing(c,2000,360);assert.equal(e.length,1);assert.equal(e[0].lockTime,2360);
});
test('no release on failed lock; recovery is delayed and does not force unlock in motion',()=>{
 const c=createFullCycle();c.lock({t:500,onset:460});assert.equal(c.release,null);assert.equal(c.canRecover(4499),false);assert.equal(c.canRecover(4500),true);
 const g=createSwingLock({confirmMs:0});g.aim(0,{position:.2,aimDeg:1});g.step(100,3,1);
 for(let t=120;t<3000;t+=20)assert.equal(g.step(t,0,0,false),null);
 assert.equal(g.step(3000,0,0,true).type,'unlock');
});
test('inline script parses',()=>new vm.Script(html.split('<script>')[1].split('</script>')[0]));
