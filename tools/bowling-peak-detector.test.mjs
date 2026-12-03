import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../assets/motion_lab/index.html',import.meta.url),'utf8');
const source=html.split('// BEGIN BOWLING PEAK DETECTOR')[1].split('// END BOWLING PEAK DETECTOR')[0];
const Detector=vm.runInNewContext(source+'\nBowlingPeakDetector');
function simulate(segments){
 const detector=new Detector(); detector.arm('0');let i=0,events=[];
 for(const [count,omega] of segments)for(let j=0;j<count;j++){
  const timestampNs=String(i++*8_000_000);
  detector.push({sensor:'orientation',timestampNs,x:0,y:0,z:0,w:1});
  const [x,y,z]=Array.isArray(omega)?omega:[omega,0,0];
  const event=detector.push({sensor:'gyroscope',timestampNs,x,y,z});if(event)events.push(event);
 }
 return events;
}
test('stillness, backswing only and short oscillations do not release',()=>{
 assert.equal(simulate([[300,0]]).length,0);
 assert.equal(simulate([[30,0],[60,-7],[180,0]]).length,0);
 assert.equal(simulate([[30,0],[8,-4],[8,4],[150,0]]).length,0);
});
test('one release per arm, with causal timestamps',()=>{
 const events=simulate([[30,0],[45,-7],[10,0],[45,9],[45,0],[45,-7],[10,0],[45,9],[45,0]]);
 assert.equal(events.length,1);
 assert.ok(BigInt(events[0].timestampNs)>BigInt(events[0].peakTimestampNs));
});
test('entire inline lab script parses',()=>new vm.Script(html.split('<script>')[1].split('</script>')[0]));

test('a stronger off-axis backswing supersedes a preliminary grip movement',()=>{
 const events=simulate([[30,0],[20,[0,3.6,0]],[12,0],[45,-8],[10,0],[45,9],[45,0]]);
 assert.equal(events.length,1);
 assert.ok(events[0].swingAxis[0]>.95);
 assert.ok(events[0].backswingPeakRadS>7);
});
test('off-axis preparation alone does not release and genuine same-axis reversal still works',()=>{
 assert.equal(simulate([[30,0],[20,[0,3.6,0]],[12,0],[45,-8],[150,0]]).length,0);
 const events=simulate([[30,0],[45,-4],[10,0],[45,10],[45,0]]);
 assert.equal(events.length,1);
 assert.ok(events[0].swingAxis[0]>.95);
});
