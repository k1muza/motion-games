import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../assets/motion_lab/index.html',import.meta.url),'utf8');
const modelSource=html.split('// BEGIN POSITION AIM MODEL')[1].split('// END POSITION AIM MODEL')[0];
const create=vm.runInNewContext(modelSource+'\ncreatePositionAim');
const multiply=(a,b)=>[a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1],a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0],a[3]*b[2]+a[0]*b[1]-a[1]*b[0]+a[2]*b[3],a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2]];
const rot=(axis,degrees)=>{const t=degrees*Math.PI/360;return [...axis.map(x=>x*Math.sin(t)),Math.cos(t)]};
const neutral=rot([0,1,0],-90);
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`);
test('neutral, roll and yaw signs, separation, and combined rotations',()=>{
 const m=create();assert.ok(m.calibrate(neutral));
 let v=m.measure(neutral);near(v.position,0);near(v.aimDeg,0);
 for(const sign of [-1,1]){
  v=m.measure(multiply(neutral,rot([0,1,0],sign*25)));near(v.position,sign);near(v.yaw,0);
  v=m.measure(multiply(rot([0,0,1],-sign*25),neutral));near(v.aimDeg,sign*4);near(v.roll,0);
 }
 v=m.measure(multiply(rot([0,0,1],-20),multiply(neutral,rot([0,1,0],-18))));near(v.roll,-18);near(v.yaw,20);
});
test('pitch isolation, quaternion sign, neutral recalibration and invalid vertical pose',()=>{
 const m=create();m.calibrate(neutral);
 let v=m.measure(multiply(rot([1,0,0],35),neutral));near(v.roll,0);near(v.yaw,0);
 v=m.measure(neutral.map(x=>-x));near(v.position,0);
 assert.equal(m.measure(multiply(rot([1,0,0],90),neutral)),null);
 const q=multiply(rot([0,0,1],-15),neutral);assert.ok(m.calibrate(q));v=m.measure(q);near(v.yaw,0);near(v.position,0);
 m.reset();assert.equal(m.measure(q),null);
});
test('dead zones and saturation',()=>{
 const m=create();m.calibrate(neutral);near(m.measure(multiply(neutral,rot([0,1,0],2))).position,0);
 near(m.measure(multiply(neutral,rot([0,1,0],45))).position,1);
});
test('inline lab script parses',()=>new vm.Script(html.split('<script>')[1].split('</script>')[0]));
