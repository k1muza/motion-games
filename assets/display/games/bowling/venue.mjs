import * as T from '../../vendor/three/build/three.module.js';
const V=(x,y,z)=>new T.Vector3(x,y,z);
function material(c,r=.6,m=0){return new T.MeshStandardMaterial({color:c,roughness:r,metalness:m});}
function texture(kind){let c=document.createElement('canvas');c.width=c.height=256;let g=c.getContext('2d'),s=47;const rnd=()=>((s=Math.imul(s,1664525)+1013904223|0)>>>0)/4294967296;let im=g.createImageData(256,256);for(let y=0;y<256;y++)for(let x=0;x<256;x++){let n=(rnd()-.5)*11,base=kind==='walnut'? [118+7*Math.sin(x*.12+Math.sin(y*.018)*1.3)+3*Math.sin(x*.78),86+4*Math.sin(x*.12),61+2*Math.sin(x*.12)]:kind==='fabric'?[119+3*(x%3===0),118+3*(y%3===0),110]:kind==='carpet'?[76+8*Math.sin(x*.15)*Math.sin(y*.15),72,65]:[186,178,161];let i=(y*256+x)*4;for(let j=0;j<3;j++)im.data[i+j]=base[j]+n;im.data[i+3]=255;}g.putImageData(im,0,0);let t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=4;return t;}
const roundedCache=new Map();
function roundShape(w,h,r){r=Math.min(r,w*.5-.0001,h*.5-.0001);let a=-w/2,b=-h/2,s=new T.Shape();s.moveTo(a+r,b);s.lineTo(a+w-r,b);s.quadraticCurveTo(a+w,b,a+w,b+r);s.lineTo(a+w,b+h-r);s.quadraticCurveTo(a+w,b+h,a+w-r,b+h);s.lineTo(a+r,b+h);s.quadraticCurveTo(a,b+h,a,b+h-r);s.lineTo(a,b+r);s.quadraticCurveTo(a,b,a+r,b);return s;}
function rounded(w,h,d,r){let k=[w,h,d,r].join(':');if(roundedCache.has(k))return roundedCache.get(k);let b=Math.min(.035,d*.18,r*.28),g=new T.ExtrudeGeometry(roundShape(w-2*b,h-2*b,r-b),{depth:d-2*b,bevelEnabled:true,bevelSize:b,bevelThickness:b,bevelSegments:3,curveSegments:7,steps:1});g.translate(0,0,-(d-2*b)/2);g.computeVertexNormals();roundedCache.set(k,g);return g;}
function archShape(w,h){let s=new T.Shape(),r=w/2; s.moveTo(-r,0);s.lineTo(r,0);s.lineTo(r,h-r);s.absarc(0,h-r,r,0,Math.PI,false);s.lineTo(-r,0);return s;}
function archGeo(w,h,d){let g=new T.ExtrudeGeometry(archShape(w,h),{depth:d,bevelEnabled:false,curveSegments:24});g.translate(0,-h/2,-d/2);return g;}
function archFrame(w,h,d,t){let s=archShape(w,h),r=w/2-t,cy=h-w/2,inner=new T.Path();inner.moveTo(-r,t);inner.lineTo(-r,cy);inner.absarc(0,cy,r,Math.PI,0,true);inner.lineTo(r,t);inner.lineTo(-r,t);s.holes.push(inner);let g=new T.ExtrudeGeometry(s,{depth:d,bevelEnabled:true,bevelSize:.012,bevelThickness:.012,bevelSegments:2,curveSegments:24});g.translate(0,-h/2,-d/2);return g;}
// Batch only immutable meshes with identical geometry, material and shadow flags.
// Spatial buckets keep culling reasonably granular; no transforms or detail are changed.
export function batchStaticMeshes(root){
 const buckets=new Map();
 for(const o of root.children){
  if(!o.isMesh||o.isInstancedMesh||o.isSkinnedMesh||!o.visible||Array.isArray(o.material)||o.material.transparent||o.children.length)continue;
  const key=[o.geometry.uuid,o.material.uuid,o.castShadow,o.receiveShadow,o.renderOrder,o.layers.mask,Math.sign(o.position.x),Math.floor(o.position.z/8)].join(':');
  if(!buckets.has(key))buckets.set(key,[]);
  buckets.get(key).push(o);
 }
 let removed=0;
 for(const group of buckets.values()){
  if(group.length<2)continue;
  const first=group[0],batch=new T.InstancedMesh(first.geometry,first.material,group.length);
  batch.name='Static '+(first.material.name||first.geometry.type)+' ('+group.length+')';
  batch.castShadow=first.castShadow;batch.receiveShadow=first.receiveShadow;
  batch.renderOrder=first.renderOrder;batch.layers.mask=first.layers.mask;
  group.forEach((o,i)=>{o.updateMatrix();batch.setMatrixAt(i,o.matrix);root.remove(o);});
  batch.instanceMatrix.needsUpdate=true;batch.computeBoundingBox();batch.computeBoundingSphere();root.add(batch);
  removed+=group.length-1;
 }
 return removed;
}
export function buildVenue(scene,{lane,ballMesh,ballMats,sign}){
 const root=new T.Group();root.name='Sunset lounge architecture';scene.add(root);
 const plaster=new T.MeshStandardMaterial({color:0xe6d8bd,map:texture('plaster'),roughness:.87}),walnut=new T.MeshStandardMaterial({color:0xd3bfa9,map:texture('walnut'),roughness:.52}),fabric=new T.MeshStandardMaterial({color:0xc1c9b6,map:texture('fabric'),roughness:.95}),carpet=new T.MeshStandardMaterial({map:texture('carpet'),roughness:1});
 const ceiling=material(0x716b62,.88),charcoal=material(0x39383b,.77),bronze=material(0x97734f,.38,.53),moss=material(0x49665a,.65),leather=material(0x987052,.55),cream=material(0xd9c9af,.64),dark=material(0x292727,.58),black=material(0x24282a,.57),light=new T.MeshStandardMaterial({color:0xffe9c6,emissive:0xffc37b,emissiveIntensity:1.0,roughness:.4});
 function add(g,m,x,y,z,ry=0,shadow=false){let o=new T.Mesh(g,m);o.position.set(x,y,-z);o.rotation.y=ry;o.castShadow=shadow;o.receiveShadow=true;root.add(o);return o;}
 const geometryCache=new Map();
 function cached(key,create){if(!geometryCache.has(key))geometryCache.set(key,create());return geometryCache.get(key);}
 function box(w,h,d,m,x,y,z,ry=0,shadow=false){return add(cached('box:'+ [w,h,d].join(':'),()=>new T.BoxGeometry(w,h,d)),m,x,y,z,ry,shadow);}
 function panel(w,h,d,r,m,x,y,z,ry=0,shadow=false){return add(rounded(w,h,d,r),m,x,y,z,ry,shadow);}
 function tube(points,r,m,shadow=false){let curve=new T.CatmullRomCurve3(points.map(a=>V(a[0],a[1],-a[2])));return add(new T.TubeGeometry(curve,Math.max(12,points.length*6),r,8,false),m,0,0,0,0,shadow);}
 function cylinder(r,h,m,x,y,z,shadow=false){return add(cached('cylinder:'+r+':'+h,()=>new T.CylinderGeometry(r,r,h,20)),m,x,y,z,0,shadow);}
 // Side walls: cream plaster upper wall, warm timber dado, acoustic arch bays.
 for(let side of [-1,1]){
  let ry=-side*Math.PI/2;
  box(.25,4.7,27,plaster,side*4.35,2.35,7.5);
  box(.16,.96,27,walnut,side*4.17,.48,7.5);
  box(.12,.09,27,bronze,side*4.075,.98,7.5);
  box(.10,.12,27,charcoal,side*4.075,.065,7.5);
  for(let z=-3;z<20;z+=3.8){
   // Broad arch with genuine recessed layered surround and woven acoustic backing.
   add(cached('fabric-arch',()=>archGeo(2.88,2.72,.075)),fabric,side*4.13,2.42,z,ry);
   add(cached('wood-arch',()=>archFrame(3.02,2.86,.125,.105)),walnut,side*4.055,2.43,z,ry);
   add(cached('bronze-arch',()=>archFrame(2.79,2.63,.05,.026)),bronze,side*3.985,2.43,z,ry);
   for(let j=-5;j<=5;j++){let q=j*.207,top=1.13+Math.sqrt(Math.max(0,1.25**2-q*q));let ht=top-.38;panel(.041,ht,.04,.015,walnut,side*4.015,1.30+ht/2,z+q,ry);}
   // Fluted pilaster and rounded brass sconce in the intervening bay.
   let zz=z+1.87;
   panel(.38,3.90,.19,.15,walnut,side*4.07,2.02,zz,ry);
   panel(.14,.91,.11,.068,bronze,side*3.92,2.6,zz,ry);
   panel(.078,.70,.065,.038,light,side*3.84,2.6,zz,ry);
  }
  // Lower lounge upholstered bench, distinct cushions, legs and seams.
  for(let z of [-3.6,-1.65]){
   let xx=side*2.96;
   panel(1.55,.21,.70,.10,walnut,xx,.28,z,0,true);
   for(let j=-1;j<=1;j++){
    panel(.49,.18,.66,.085,leather,xx+j*.49,.48,z,0,true);
    let back=panel(.49,.57,.19,.085,moss,xx+j*.49,.79,z-.27,0,true);back.rotation.x=-.13;
   }
   for(let a of [-1,1])for(let b of [-1,1])cylinder(.036,.25,bronze,xx+a*.60,.145,z+b*.24,true);
   panel(.14,.16,.58,.068,walnut,xx-.79,.68,z,0,true);panel(.14,.16,.58,.068,walnut,xx+.79,.68,z,0,true);
  }
  // Realistic return pod: flowing shell and twin tubular rails instead of solid rectangular cabinet.
  let x=side*1.48,z=-2.25;
  let shell=panel(.48,.59,1.24,.22,moss,x,.325,z,0,true);
  panel(.43,.14,1.18,.07,black,x,.66,z,0,true);panel(.37,.045,.055,.02,bronze,x,.40,z-.63);
  for(let a of [-1,1])tube([[x+a*.155,.72,z-.57],[x+a*.155,.75,z-.35],[x+a*.155,.75,z+.35],[x+a*.155,.72,z+.57]],.027,bronze,true);
  panel(.46,.20,.16,.09,walnut,x,.53,z-.63,0,true);
  for(let j=0;j<(side===1?0:4);j++){let o=ballMesh(ballMats[j]);o.position.set(x,.83,-(z-.405+j*.265));root.add(o);}
 }
 // Recessed ceiling and curved ribs; repeated pendant lights with real diffuser housings.
 box(8.65,.17,27,ceiling,0,4.65,7.5);
 for(let z=-3;z<20;z+=3.8){
  let pts=[];for(let i=0;i<=16;i++){let x=-4.22+8.44*i/16;pts.push([x,4.05+.48*Math.sqrt(Math.max(0,1-(x/4.22)**2)),z]);}tube(pts,.085,walnut);
  for(let side of [-1,1]){
   panel(.30,.23,.27,.065,walnut,side*4.11,4.04,z,0);let x=side*2.05;for(let a of [-1,1])cylinder(.013,.31,bronze,x+a*.87,4.36,z);
   panel(2.03,.13,.33,.064,charcoal,x,4.15,z);
   panel(1.91,.075,.25,.036,light,x,4.055,z);
  }
 }
 // Pinsetter furniture with curved fascia, dark pin pockets and engraved lane badges.
 box(8.6,4.65,.30,plaster,0,2.32,20.85);
 panel(7.94,1.17,.20,.30,walnut,0,2.93,20.15);
 panel(7.64,.88,.11,.22,charcoal,0,2.93,20.00);
 sign('SUNSET STRIKE',0,2.93,19.925,6.8,.60);
 for(let li=-2;li<=2;li++){
  let x=li*1.524;
  box(1.45,.92,.66,charcoal,x,1.11,19.83);
  panel(1.43,.76,.23,.17,moss,x,1.09,19.46,0,true);
  box(1.51,.12,lane.pitEnd-lane.deckEnd,black,x,lane.pitFloor-.06,(lane.deckEnd+lane.pitEnd)/2);panel(1.51,.70,.15,.055,dark,x,.05,lane.cushionFront+.075);
  panel(1.32,.05,.09,.023,bronze,x,.70,19.32);
  panel(.48,.24,.045,.065,walnut,x,1.13,19.30);
  sign(String(li+3).padStart(2,'0'),x,1.13,19.267,.34,.14);
 }
 box(8.35,.025,1.30,carpet,0,-.014,-5.45);
 root.userData.drawCallsSaved=batchStaticMeshes(root);
 // Venue transforms never change after construction; themes only edit material colours.
 // Avoid recomposing these matrices on every WebGL render, without changing any geometry.
 root.updateMatrixWorld(true);
 root.traverse(o=>{o.matrixAutoUpdate=false;o.matrixWorldAutoUpdate=false;});
 root.userData.applyTheme=name=>{let palettes={Sunset:[0xe6d8bd,0xc1c9b6,0x49665a,0x987052],Cosmic:[0xb9b5cc,0x9993bc,0x51456c,0x766a8a],Resort:[0xf0e5cf,0xc5cbb3,0x58765b,0xa18460]};let colors=palettes[name]||palettes.Sunset;[plaster,fabric,moss,leather].forEach((m,i)=>m.color.setHex(colors[i]));};return root;
}
