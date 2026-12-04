import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from '../assets/display/vendor/three/build/three.module.js';

// Exercise the exact world-query/update pattern used by rigged-characters.mjs.
function solve(eager){
 const root=new T.Group(),hip=new T.Bone(),leg=new T.Bone(),foot=new T.Bone(),arm=new T.Bone(),hand=new T.Bone();
 root.add(hip);hip.add(leg,arm);leg.add(foot);arm.add(hand);
 root.position.set(.31,0,.72);root.rotation.y=.38;
 hip.position.set(0,.92,0);leg.position.set(.12,-.08,0);foot.position.set(0,-.8,.03);arm.position.set(.24,.38,0);hand.position.set(.3,-.28,.04);
 root.updateMatrixWorld(true);
 const Q=()=>new T.Quaternion(),V=()=>new T.Vector3();
 const loc=b=>root.worldToLocal(b.getWorldPosition(V()));
 const setQ=(b,q)=>{let p=b.parent.getWorldQuaternion(Q());b.quaternion.copy(p.invert().multiply(root.getWorldQuaternion(Q()).multiply(q)));if(eager)b.updateMatrixWorld(true);};
 const setP=(b,p)=>{b.position.copy(b.parent.worldToLocal(root.localToWorld(p.clone())));if(eager)b.updateMatrixWorld(true);};
 const rotation=(x,y,z)=>Q().setFromEuler(new T.Euler(x,y,z));
 setP(hip,new T.Vector3(.03,.86,.1));setQ(hip,rotation(.22,.08,.13));
 const footBefore=loc(foot);
 setQ(leg,rotation(.51,.15,-.12));setQ(foot,rotation(.04,.02,0));
 setQ(arm,rotation(-.41,.27,.4));
 const handBefore=loc(hand);setQ(hand,rotation(.3,-.4,.1));
 root.scale.x=-1;root.updateMatrixWorld(true);
 return [...footBefore.toArray(),...handBefore.toArray(),...foot.matrixWorld.elements,...hand.matrixWorld.elements];
}
test('lazy IK ancestor queries and final root update preserve eager world transforms',()=>{
 const a=solve(true),b=solve(false);
 assert.equal(a.length,b.length);
 a.forEach((value,i)=>assert.ok(Math.abs(value-b[i])<1e-8,`component ${i}: ${value} != ${b[i]}`));
});
