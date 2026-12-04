import assert from 'node:assert/strict';
import {GolfMotion,golfPower} from '../assets/display/golf-motion.mjs';
const rad=d=>d*Math.PI/180;
function mul(a,b){return [a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1],a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0],a[3]*b[2]+a[0]*b[1]-a[1]*b[0]+a[2]*b[3],a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2]]}
function sample(t,pitch,yaw){const x=rad(-90+pitch)/2,z=rad(yaw)/2;const q=mul([0,0,Math.sin(z),Math.cos(z)],[Math.sin(x),0,0,Math.cos(x)]);return {sensor:'orientation',timestampNs:Math.round(t*1e9).toString(),x:q[0],y:q[1],z:q[2],w:q[3]}}
function trial(back,yaw=0){const m=new GolfMotion(),events=[];let t=1;const push=(p,y)=>{t+=.01;const e=m.sample(sample(t,p,y));if(e)events.push(e)};
for(let i=0;i<50;i++)push(0,0);
for(let i=0;i<=30;i++)push(0,yaw*i/30);
for(let i=0;i<=30;i++)push(-back*i/30,yaw);
for(let i=0;i<=40;i++)push(-back+(back+10)*i/40,yaw);
for(let i=0;i<50;i++)push(0,yaw);
return {m,events}}
for(const b of [4,8,15,30,50]){const {events}=trial(b,-20);const shots=events.filter(e=>e.type==='putt');assert.equal(shots.length,1,'back '+b);assert.ok(Math.abs(shots[0].power-golfPower(rad(b)))<.001);assert.ok(Math.abs(shots[0].angle-rad(20))<.001)}
const m=new GolfMotion();let shots=0;for(let i=0;i<250;i++){const e=m.sample(sample(1+i*.01,0,i<50?0:60*Math.sin(i/30)));if(e?.type==='putt')shots++}assert.equal(shots,0);
const gap=new GolfMotion();for(let i=0;i<50;i++)gap.sample(sample(1+i*.01,0,0));for(let i=0;i<25;i++)gap.sample(sample(1.5+i*.01,-20*i/25,0));assert.equal(gap.phase,'back');assert.equal(gap.sample(sample(3,0,0)),null);assert.equal(gap.phase,'settling');
console.log('Golf recognizer: five power levels, yaw direction, no duplicate shots, aim-only and sample gap passed.');

import {readFileSync} from 'node:fs';
const production=readFileSync(new URL('../assets/display/golf-motion.mjs',import.meta.url),'utf8').replaceAll('export function','function').replaceAll('export class','class').replaceAll('\r\n','\n');
const lab=readFileSync(new URL('../assets/motion_lab/golf.html',import.meta.url),'utf8').replaceAll('\r\n','\n');
assert.ok(lab.includes(production),'offline lab must embed the production recognizer unchanged');
