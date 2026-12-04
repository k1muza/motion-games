import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from '../assets/display/vendor/three/build/three.module.js';
import {batchStaticMeshes} from '../assets/display/games/bowling/venue.mjs';

test('static venue batching preserves geometry, material, transforms and shadows',()=>{
 const root=new T.Group(),geometry=new T.BoxGeometry(1,2,3),material=new T.MeshStandardMaterial({color:0x876543});
 root.position.set(2,3,4);
 const a=new T.Mesh(geometry,material),b=new T.Mesh(geometry,material);
 for(const [i,o] of [a,b].entries()){
  o.position.set(2+i,.5,-2-i);o.rotation.set(.13*i,.47*i,-.12*i);o.castShadow=true;o.receiveShadow=true;
  root.add(o);o.updateMatrix();
 }
 const expected=[a.matrix.clone(),b.matrix.clone()];
 assert.equal(batchStaticMeshes(root),1);
 assert.equal(root.children.length,1);
 const batch=root.children[0];assert.ok(batch.isInstancedMesh);
 assert.equal(batch.count,2);assert.equal(batch.geometry,geometry);assert.equal(batch.material,material);
 assert.equal(batch.castShadow,true);assert.equal(batch.receiveShadow,true);
 assert.ok(batch.boundingBox);assert.ok(batch.boundingSphere);
 for(let i=0;i<2;i++){
  const actual=new T.Matrix4();batch.getMatrixAt(i,actual);
  actual.elements.forEach((n,j)=>assert.ok(Math.abs(n-expected[i].elements[j])<1e-6));
 }
 material.color.setHex(0x123456);assert.equal(batch.material.color.getHex(),0x123456);
 assert.equal(batchStaticMeshes(root),0);
});

test('static batching does not combine different materials, shadow flags, zones or transparent meshes',()=>{
 const root=new T.Group(),geo=new T.BoxGeometry(),mat=new T.MeshStandardMaterial();
 const make=(material=mat,z=-1,shadow=false)=>{const o=new T.Mesh(geo,material);o.position.set(2,0,z);o.castShadow=shadow;root.add(o);return o;};
 make();make();
 const untouched=[make(mat,-1,true),make(mat,-17),make(mat.clone()),make(new T.MeshStandardMaterial({transparent:true})),make(new T.MeshStandardMaterial({transparent:true}))];
 const child=make();child.add(new T.Group());untouched.push(child);
 const hidden=make();hidden.visible=false;untouched.push(hidden);
 assert.equal(batchStaticMeshes(root),1);
 for(const o of untouched)assert.equal(o.parent,root);
 assert.equal(root.children.filter(o=>o.isInstancedMesh).length,1);
});
