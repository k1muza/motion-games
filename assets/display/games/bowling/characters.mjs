import * as T from '../../vendor/three/build/three.module.js';
export const CHARACTERS={muku:{name:'Muku',height:1.70,scale:1.70/1.735,skin:0x784a33,hair:0x211b19,shirt:'#cb6239',accent:'#f1d4a6',pants:0x34434a,shoulder:.200,hip:.153,waist:.149,head:1.045,shoe:1},jemima:{name:'Jemima',height:1.58,scale:1.58/1.735,skin:0x986145,hair:0x29201e,shirt:'#397f78',accent:'#f2d9ae',pants:0x343b4c,shoulder:.176,hip:.160,waist:.140,head:1.055,shoe:.92}};
const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const mat=(c,r=.6)=>new T.MeshStandardMaterial({color:c,roughness:r});
const sphere=new T.SphereGeometry(1,24,16);
function mesh(root,g,m){const o=new T.Mesh(g,m);root.add(o);o.castShadow=true;o.receiveShadow=true;return o;}
function oval(root,m,p,s){const o=mesh(root,sphere,m);o.position.set(...p);o.scale.set(...s);return o;}
function ringGeo(rings,n=40){let pos=[],uv=[],idx=[];for(let j=0;j<rings.length;j++){let [y,rx,rz,cz=0]=rings[j];for(let i=0;i<=n;i++){let a=(i/n-.5)*Math.PI*2;pos.push(Math.sin(a)*rx,y,Math.cos(a)*rz+cz);uv.push(i/n,j/(rings.length-1));}}for(let j=0;j<rings.length-1;j++)for(let i=0;i<n;i++){let a=j*(n+1)+i,b=a+1,c=b+n+1,d=a+n+1;idx.push(a,b,d,b,c,d);}let g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();return g;}
function jerseyTexture(c){let cv=document.createElement('canvas');cv.width=512;cv.height=512;let g=cv.getContext('2d');g.fillStyle=c.shirt;g.fillRect(0,0,512,512);let grad=g.createLinearGradient(0,0,0,512);grad.addColorStop(0,'#ffffff18');grad.addColorStop(1,'#00000014');g.fillStyle=grad;g.fillRect(0,0,512,512);g.fillStyle=c.accent;g.fillRect(0,88,512,9);g.fillRect(0,101,512,3);g.textAlign='center';g.font='bold 36px sans-serif';g.fillText(c.name.toUpperCase(),256,151);g.font='bold 101px sans-serif';g.fillText(c.name==='Muku'?'07':'12',256,253);g.font='bold 15px sans-serif';g.fillText('SUNSET STRIKE',256,287);g.fillStyle='#ffffff18';for(let x=0;x<512;x+=6)g.fillRect(x,0,1,512);let t=new T.CanvasTexture(cv);t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;return t;}
function tubeMesh(root,material,rings=11,n=16){let g=new T.BufferGeometry(),idx=[];g.setAttribute('position',new T.BufferAttribute(new Float32Array(rings*(n+1)*3),3).setUsage(T.DynamicDrawUsage));for(let j=0;j<rings-1;j++)for(let i=0;i<n;i++){let a=j*(n+1)+i,b=a+1,c=b+n+1,d=a+n+1;idx.push(a,d,b,b,d,c);}g.setIndex(idx);let o=mesh(root,g,material);o.frustumCulled=false;return o;}
function fitTube(o,centers,radii,depth=1,n=16){let a=o.geometry.attributes.position;for(let j=0;j<centers.length;j++){let p=centers[j],d=centers[Math.min(centers.length-1,j+1)].clone().sub(centers[Math.max(0,j-1)]).normalize();let u=V(1,0,0).addScaledVector(d,-d.x);if(u.lengthSq()<.01)u=V(0,0,1).addScaledVector(d,-d.z);u.normalize();let w=d.clone().cross(u).normalize();for(let i=0;i<=n;i++){let t=i/n*Math.PI*2,q=p.clone().addScaledVector(u,Math.cos(t)*radii[j]).addScaledVector(w,Math.sin(t)*radii[j]*depth);a.setXYZ(j*(n+1)+i,q.x,q.y,q.z);}}a.needsUpdate=true;o.geometry.computeVertexNormals();}
function chain(a,b,c){return [a.clone().lerp(b,-.03),a.clone().lerp(b,.14),a.clone().lerp(b,.36),a.clone().lerp(b,.60),a.clone().lerp(b,.82),b,b.clone().lerp(c,.22),b.clone().lerp(c,.44),b.clone().lerp(c,.66),b.clone().lerp(c,.86),c];}
function bend(a,b,hint,l1,l2){let dir=b.clone().sub(a),d=Math.max(.001,dir.length());dir.divideScalar(d);let along=Math.min(d*.68,Math.max(d*.28,(l1*l1-l2*l2+d*d)/(2*d)));let off=Math.sqrt(Math.max(.0004,l1*l1-along*along));let p=hint.clone().addScaledVector(dir,-hint.dot(dir));if(p.lengthSq()<.0001)p=V(0,0,1);return a.clone().addScaledVector(dir,along).addScaledVector(p.normalize(),off);}
function curve(root,points,r,m){let o=mesh(root,new T.TubeGeometry(new T.CatmullRomCurve3(points.map(p=>V(...p))),12,r,8,false),m);return o;}
function headModel(root,c,skin,hair){
 const head=new T.Group();root.add(head);head.scale.setScalar(c.head);
 // jaw, cheeks, brow and cranium built as one continuous sculpted surface
 const face=mesh(head,ringGeo([[-.119,.025,.038,.012],[-.108,.061,.058,.001],[-.085,.083,.075,-.002],[-.045,.105,.091,-.003],[0,.111,.097,.003],[.045,.110,.099,.009],[.092,.102,.096,.014],[.127,.073,.069,.015],[.147,.024,.027,.012],[.151,.001,.001,.012]]),skin);
 const eyeWhite=mat(0xf4e9d7,.46),iris=mat(0x38241b,.3),brow=mat(0x2c211e),lip=mat(c.name==='Muku'?0x754539:0x9b5149,.68),mouthDark=mat(0x432221,.8),teeth=mat(0xf1e9d8,.48),eyes=[],brows=[];
 for(let s of [-1,1]){
  let ear=oval(head,skin,[s*.105,-.007,.008],[.020,.035,.026]);ear.rotation.z=s*.17;
  oval(head,mat(c.name==='Muku'?0x613b2c:0x804c38),[s*.119,-.007,.003],[.007,.019,.014]);
  let eye=new T.Group();head.add(eye);eye.position.set(s*.041,.013,-.089);eye.rotation.y=-s*.12;
  oval(eye,eyeWhite,[0,0,0],[.026,.014,.009]);let pupil=oval(eye,iris,[0,.000,-.010],[.011,.011,.0045]);
  oval(eye,mat(0xfff5dc,.25),[-.003,.004,-.014],[.003,.003,.0015]);
  curve(eye,[[-.024,.002,-.002],[0,.014,-.009],[.024,.002,-.002]],.0034,brow);
  eyes.push({eye,pupil});let browGroup=new T.Group();head.add(browGroup);browGroup.position.set(s*.041,.040,-.091);curve(browGroup,[[-.022,0,0],[0,.006,-.004],[.022,-.002,0]],.0045,brow);brows.push(browGroup);

 }
 oval(head,skin,[0,-.013,-.096],[.019,.037,.022]);oval(head,skin,[0,-.035,-.110],[.024,.014,.019]);
 let mouth=new T.Group();head.add(mouth);mouth.position.set(0,-.065,-.084);
 const smile=curve(mouth,[[-.034,.006,.006],[-.018,-.005,-.007],[0,-.008,-.011],[.018,-.005,-.007],[.034,.006,.006]],.0048,lip);
 let open=oval(mouth,mouthDark,[0,-.002,-.008],[.029,.013,.008]);let tooth=oval(mouth,teeth,[0,.003,-.015],[.024,.005,.003]);open.visible=tooth.visible=false;
 let lowerLip=oval(mouth,lip,[0,-.010,-.010],[.018,.003,.004]);
 head.userData.expression=(clock,mood=0,focus=0)=>{
  let blink=Math.pow(Math.max(0,Math.cos((clock+(c.name==='Muku'?.4:1.9))*Math.PI*2/3.7)),140);
  for(let j=0;j<eyes.length;j++){let e=eyes[j];e.eye.scale.y=Math.max(.075,1-.94*blink-.12*focus);e.pupil.position.x=.003*Math.sin(clock*.8);brows[j].position.y=.040+.008*mood-.004*focus;brows[j].rotation.z=(j===0?1:-1)*(.045+.08*focus);}
  mouth.scale.set(1+.14*mood,1+.35*mood,1);smile.visible=mood<.65;open.visible=tooth.visible=mood>=.65;lowerLip.visible=mood<.65;
 };
 if(c.name==='Muku'){
  // A close-cropped hairline and understated chin stubble.
  curve(head,[[-.031,-.084,-.069],[0,-.100,-.071],[.031,-.084,-.069]],.0032,mat(0x50372c,.95));
 }
 // continuous fitted hair cap with a shaped hairline (lower at the nape)
 let pos=[],idx=[],n=48,k=14;for(let j=0;j<=k;j++)for(let i=0;i<=n;i++){let a=(i/n-.5)*Math.PI*2;let back=(Math.cos(a)+1)/2;let max=1.35+back*.72;let th=.012+(max-.012)*j/k;pos.push(.118*Math.sin(th)*Math.sin(a),.037+.137*Math.cos(th),.013+.109*Math.sin(th)*Math.cos(a));}for(let j=0;j<k;j++)for(let i=0;i<n;i++){let a=j*(n+1)+i,b=a+1,c=b+n+1,d=a+n+1;idx.push(a,d,b,b,d,c);}let hg=new T.BufferGeometry();hg.setAttribute('position',new T.Float32BufferAttribute(pos,3));hg.setIndex(idx);hg.computeVertexNormals();hair.side=T.DoubleSide;mesh(head,hg,hair);
 if(c.name==='Jemima'){
  // Swept-back hair with a compact braided bun, clearly distinct silhouette.
  oval(head,hair,[0,.080,.116],[.075,.081,.075]);let hm=mat(0x3d3029,.88);
  for(let i=0;i<7;i++){let a=i*Math.PI*2/7;let o=oval(head,hm,[.046*Math.cos(a),.065+.054*Math.sin(a),.169],[.034,.025,.021]);o.rotation.z=a;}
  let tie=oval(head,mat(0xa87143),[0,.075,.151],[.067,.069,.014]);tie.rotation.x=.18;curve(head,[[-.092,.070,-.050],[-.050,.119,-.060],[.012,.133,-.043],[.066,.112,-.027],[.093,.077,.009]],.008,hm);
  for(let s of [-1,1])oval(head,mat(0xb79a68,.38),[s*.114,-.033,.008],[.007,.008,.007]);
 }else{
  let hm=mat(0x2b2420,.9);for(let j=0;j<4;j++)for(let i=0;i<12;i++){let a=i*Math.PI/6+j*.15,th=.27+j*.25;let x=.113*Math.sin(th)*Math.sin(a),y=.037+.134*Math.cos(th),z=.012+.105*Math.sin(th)*Math.cos(a);oval(head,hm,[x,y,z],[.015,.011,.015]);}
 }
 return head;
}
const keys=[
 {t:0,hip:[-.32,.94,1.51],ch:[0,.46,-.035],feet:[[-.43,.055,1.44],[-.17,.055,1.59]],ball:[0,1.00,1.17],off:[-.56,1.02,1.12]},
 {t:.18,hip:[-.32,.90,1.29],ch:[.012,.45,-.055],feet:[[-.43,.055,1.44],[-.15,.13,.97]],ball:[.025,.92,1.57],off:[-.61,1.04,1.02]},
 {t:.36,hip:[-.31,.81,.91],ch:[.018,.43,-.11],feet:[[-.43,.10,.53],[-.15,.055,.97]],ball:[.04,.94,1.39],off:[-.66,.99,.66]},
 {t:.54,hip:[-.30,.67,.53],ch:[.015,.39,-.20],feet:[[-.42,.055,.16],[-.11,.08,.99]],ball:[.01,.55,.88],off:[-.69,.90,.40]},
 {t:.75,hip:[-.30,.50,.25],ch:[.025,.31,-.27],feet:[[-.40,.055,.12],[-.10,.095,.98]],ball:[0,.108,-.22],off:[-.67,.80,.37]},
 {t:1.02,hip:[-.30,.63,.30],ch:[.02,.38,-.20],feet:[[-.40,.055,.12],[-.10,.09,.98]],ball:[.055,1.05,-.49],off:[-.63,.91,.43]},
 {t:1.42,hip:[-.32,.91,.46],ch:[0,.46,-.03],feet:[[-.42,.055,.23],[-.15,.055,.67]],ball:[.04,.89,.32],off:[-.55,.98,.42]}
];
// Left-handed bowlers are the same rig mirrored across the bowler's own origin, which stays on the
// ball's line, so the ball, release point and physics are unchanged.
export const handedness={left:false};
export function releasePath(time,height,input={}){
 const start=.54,end=.75,u=T.MathUtils.clamp((time-start)/(end-start),0,1),h=end-start;
 const speed=4+5*T.MathUtils.clamp(input.power??.65,0,1),angle=input.angle??0;
 const p0=V(.01,.55,.88).multiplyScalar(height),p1=V(0,.109,-.22);
 const v0=V(0,0,0),v1=V(Math.sin(angle)*speed,0,-Math.cos(angle)*speed);
 return p0.multiplyScalar(2*u**3-3*u*u+1).addScaledVector(v0,h*(u**3-2*u*u+u)).addScaledVector(p1,-2*u**3+3*u*u).addScaledVector(v1,h*(u**3-u*u));
}
function createAthlete(scene,id){
 const c=CHARACTERS[id],root=new T.Group();root.name=c.name;scene.add(root);
 const skin=mat(c.skin,.62),hair=mat(c.hair,.86),shirt=new T.MeshStandardMaterial({map:jerseyTexture(c),roughness:.72,side:T.DoubleSide}),solid=mat(c.shirt,.73),trim=mat(c.accent,.62),pants=mat(c.pants,.79),shoe=mat(0xe4d8c0,.53),sole=mat(0x293238,.88),inset=mat(c.name==='Muku'?0x8d4c35:0x45665f,.65);
 for(let m of [skin,solid,pants])m.side=T.DoubleSide;
 const torso=new T.Group();root.add(torso);
 mesh(torso,ringGeo([[0,.12,.087],[.025,c.hip,.105],[.075,c.hip,.106],[.17,c.waist,.091],[.29,c.waist+.020,.106],[.37,c.shoulder,.117],[.425,c.shoulder*.88,.099],[.46,.083,.071],[.47,.060,.056],[.47,.001,.001]]),shirt);
 // fitted collar, front placket and visible seams
 for(let s of [-1,1]){let g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute([s*.060,.466,-.061,s*.098,.422,-.092,s*.025,.395,-.115],3));g.computeVertexNormals();let o=mesh(torso,g,trim);o.material.side=T.DoubleSide;}
 oval(torso,solid,[0,.383,-.116],[.012,.047,.006]);for(let y of [.36,.39])oval(torso,trim,[0,y,-.122],[.004,.004,.003]);
 // Tailored side panels, seams and small chest crest give the polo a sportswear identity.
 for(let side of [-1,1]){curve(torso,[[side*.142,.045,.03],[side*.146,.17,.04],[side*.158,.28,.045],[side*.177,.36,.055]],.0035,inset);}
 curve(torso,[[-.115,.31,-.104],[-.095,.335,-.110],[-.075,.36,-.107]],.0035,trim);oval(torso,trim,[-.071,.335,-.104],[.022,.017,.005]);oval(torso,solid,[-.071,.335,-.108],[.014,.010,.003]);
 const pelvis=mesh(root,ringGeo([[-.13,.065,.075],[-.095,c.hip*.87,.104],[-.04,c.hip,.113],[.025,c.hip,.104],[.065,c.waist,.092],[.066,.001,.001]]),pants);
 const neck=oval(root,skin,[0,0,0],[.061,.072,.062]);const head=headModel(root,c,skin,hair);
 const arms=[-1,1].map(()=>({shoulder:oval(root,solid,[0,0,0],[.078,.083,.075]),arm:tubeMesh(root,skin),sleeve:tubeMesh(root,solid,5),cuff:tubeMesh(root,trim,3),hand:new T.Group()}));
 for(let a of arms){root.add(a.hand);oval(a.hand,skin,[0,0,0],[.037,.051,.024]);for(let i=0;i<4;i++)oval(a.hand,skin,[-.025+i*.016,-.039,.001],[.010,.027,.012]);let thumb=oval(a.hand,skin,[.035,-.005,-.013],[.014,.026,.013]);thumb.rotation.z=.55;}
 const legs=[-1,1].map(()=>{let foot=new T.Group();root.add(foot);oval(foot,sole,[0,-.024,-.035],[.077*c.shoe,.023,.135*c.shoe]);oval(foot,shoe,[0,.007,-.038],[.073*c.shoe,.043,.126*c.shoe]);oval(foot,inset,[0,.032,.012],[.061*c.shoe,.04,.077*c.shoe]);oval(foot,shoe,[0,.039,-.042],[.047*c.shoe,.020,.071*c.shoe]);for(let i=0;i<4;i++)curve(foot,[[-.031,.055,-.071+i*.021],[0,.060,-.075+i*.021],[.031,.055,-.071+i*.021]],.004,trim);return{leg:tubeMesh(root,pants),foot};});
 let height=c.scale,last='',lastBall,pose;
 function animate(x,time,player=0,mode='pose',clock=0,mood=0,input={}){
  const animated=mode!=='pose'&&mode!=='delivery';let t=clock;
  let key=[x,time,mode,t,mood,handedness.left].join(':');if(key===last)return lastBall;last=key;
  let a=keys[0],b=a;for(let j=1;j<keys.length;j++){b=keys[j];if(time<=b.t)break;a=b;}let u=a===b?0:T.MathUtils.smoothstep(time,a.t,b.t);
  const get=k=>V(...a[k]).lerp(V(...b[k]),u);
  root.position.set(x,0,0);root.scale.set(handedness.left?-height:height,height,height);
  let hip=get('hip'),ch=get('ch'),off=get('off'),ballPose=get('ball'),feet=[V(...a.feet[0]).lerp(V(...b.feet[0]),u),V(...a.feet[1]).lerp(V(...b.feet[1]),u)];
  let breathe=Math.sin(t*2.3),sway=Math.sin(t*1.45+(id==='jemima'?1:0)),turn=0,smile=.25,focus=0;
  if(mode==='idle'||mode==='preview'){
   hip.x+=.022*sway;hip.y+=.009*breathe;ch.y+=.007*breathe;ch.x+=.017*sway;ch.z+=.012*Math.sin(t*1.9);
   ballPose.x+=.014*sway;ballPose.y+=.020*breathe;ballPose.z+=.014*Math.cos(t*1.6);
   // The free hand supports the ball rather than hanging in mid-air.
   off.lerp(ballPose.clone().add(V(-.10,-.018,.01)),.83);smile=mode==='preview'?.48:.32;focus=mode==='idle'?.45:0;
   if(id==='jemima'){hip.x-=.018;feet[0].x-=.035;feet[1].z-=.045;ch.x+=.018;ballPose.y+=.045;off.y+=.034;}else{feet[0].x-=.025;feet[1].x+=.016;ch.x-=.012;}
   if(mode==='preview'){turn=.12*Math.sin(t*.7);ch.x+=.015; }
  }else if(mode==='watch'){
   hip.x+=.021*sway;hip.y+=.012*breathe;ch.z-=.021;ch.x+=.022*sway;ballPose=hip.clone().add(V(.28,-.08,-.12));off=hip.clone().add(V(-.26,-.05,.02));focus=.8;smile=.06;
  }else if(mode==='reaction'){
   // Reactions blend from the follow-through; score determines the emotional response.
   let blend=T.MathUtils.smoothstep(t,0,.48),beat=Math.sin(t*8.0),excited=mood>=.8,miss=mood<.15;ballPose=hip.clone().add(V(.28,-.08,-.12));off=hip.clone().add(V(-.26,-.05,.02));
   let rest=V(-.30,.94,.70);hip.lerp(rest,blend);ch.lerp(V(0,.46,-.02),blend);turn=Math.PI*T.MathUtils.smoothstep(t,.12,.72);
   feet[0].lerp(V(-.44,.055,.63),blend);feet[1].lerp(V(-.15,.055,.80),blend);
   if(excited){
    // Four deliberately angular robot poses, with short eased transitions and held beats.
    const jem=id==='jemima',energy=mood>.95?1:.78,enter=T.MathUtils.smoothstep(t,.15,.65),exit=1-T.MathUtils.smoothstep(t,3.25,3.85),weight=enter*exit*energy;
    const poses=[[-.34,.61,-.18,.34,.22,-.04,-.06,.02],[-.36,.27,-.04,.32,.65,-.18,.06,.02],[-.30,.61,-.20,.30,.61,-.20,0,-.025],[-.40,.35,-.04,.40,.35,-.04,0,.045]];
    let beat=Math.max(0,(t-.55)/.40)+(jem?1:0),j=Math.floor(beat)%4,next=(j+1)%4,u=T.MathUtils.smoothstep(beat%1,0,.26),v=poses[j].map((x,k)=>T.MathUtils.lerp(x,poses[next][k],u));
    hip.x+=v[6]*weight;hip.y+=v[7]*weight;ch.x+=v[6]*.8*weight;ch.z+=.026*weight;
    turn+=v[6]*2.1*weight;
    let r=hip.clone().add(V(v[3],v[4],v[5])),l=hip.clone().add(V(v[0],v[1],v[2]));
    ballPose.lerp(hip.clone().add(V(.27,-.05,-.08)).lerp(r,weight),blend);off.lerp(hip.clone().add(V(-.27,-.05,-.08)).lerp(l,weight),blend);
    feet[0].x-=.055*weight;feet[1].x+=.055*weight;feet[0].y+=Math.max(0,-v[6])*.55*weight;feet[1].y+=Math.max(0,v[6])*.55*weight;smile=.55+.4*weight;
   }else if(miss){
    ch.y-=.035*blend;ch.z-=.050*blend;ballPose.lerp(hip.clone().add(V(.37,.30,-.16)),blend);off.lerp(hip.clone().add(V(-.36,.29,-.16)),blend);smile=.12;focus=.2;
   }else{
    ballPose.lerp(hip.clone().add(V(.31,.37+.07*Math.sin(t*5),-.16)),blend);off.lerp(hip.clone().add(V(-.25,.13,-.14)),blend);ch.x+=.020*sway;smile=.85;
   }
  }else if(mode==='delivery'){focus=.8;smile=.12;}
  root.rotation.y=turn;
  if(mode==='reaction'||mode==='preview'){let pivot=V(hip.x,0,hip.z).multiplyScalar(height);let correction=pivot.clone().sub(pivot.clone().applyAxisAngle(V(0,1,0),turn));root.position.add(correction);}
  let dir=ch.clone().normalize(),top=hip.clone().add(ch);
  torso.position.copy(hip);torso.quaternion.setFromUnitVectors(V(0,1,0),dir);torso.scale.y=ch.length()/.46;
  pelvis.position.copy(hip);pelvis.position.y-=.012;pelvis.quaternion.copy(torso.quaternion);
  neck.position.copy(top).addScaledVector(dir,.035);neck.quaternion.copy(torso.quaternion);
  head.position.copy(top).addScaledVector(dir,.158);head.rotation.set(-.035-.10*focus+.045*breathe*(animated?1:0),mode==='preview'?-.36+.10*Math.sin(t*.75):mode==='reaction'?.13*sway:.035*sway*(animated?1:0),.035*sway*(animated?1:0));
  head.userData.expression?.(clock,smile,focus);
  // Both athletes reach the exact same world-space release point, despite different stature.
  let target=ballPose.clone().multiplyScalar(height);let w=(mode==='delivery'||mode==='pose')&&time>.75?1-T.MathUtils.smoothstep(time,.75,1.02):0;if(time>.75&&time<1.02&&(mode==='delivery'||mode==='pose')){let end=V(...keys[5].ball).multiplyScalar(height);target.copy(V(0,.109,-.22).lerp(end,1-w));}if(mode==='delivery'&&time>=.54&&time<=.75)target.copy(releasePath(time,height,input));let localBall=target.clone().divideScalar(height);
  if(input.poseOnly){pose={hip:hip.clone(),ch:ch.clone(),feet:feet.map(f=>f.clone()),target:target.clone(),off:off.clone(),height};lastBall=target.clone().setX(handedness.left?-target.x:target.x).applyAxisAngle(V(0,1,0),turn).add(root.position);return lastBall;}
  for(let j=0;j<2;j++){let side=j?1:-1,sh=top.clone().add(V(side*c.shoulder*.91,-.068,0)),hand=j?localBall.clone().add(sh.clone().sub(localBall).normalize().multiplyScalar((mode==='reaction'||mode==='watch')?.012:.102/height)):off,el=bend(sh,hand,V(side,0,.12),.29,.275),arm=arms[j],pts=chain(sh,el,hand);
   arm.shoulder.position.copy(sh.clone().lerp(el,.055));arm.shoulder.quaternion.setFromUnitVectors(V(0,1,0),el.clone().sub(sh).normalize());fitTube(arm.arm,pts,[.052,.061,.060,.052,.047,.045,.048,.045,.040,.034,.028],.94);
   let sleevePts=[sh.clone().lerp(el,-.08),sh.clone().lerp(el,.03),sh.clone().lerp(el,.20),sh.clone().lerp(el,.38),sh.clone().lerp(el,.48)];
   fitTube(arm.sleeve,sleevePts,[.064,.080,.076,.071,.063],.96);fitTube(arm.cuff,[sh.clone().lerp(el,.42),sh.clone().lerp(el,.47),sh.clone().lerp(el,.51)],[.064,.065,.063]);
   arm.hand.position.copy(hand);arm.hand.quaternion.setFromUnitVectors(V(0,-1,0),hand.clone().sub(el).normalize());
   let f=feet[j],ank=f.clone().add(V(0,.072,.022)),h=hip.clone().add(V(side*c.hip*.59,-.072,0)),legLength=(mode==='idle'||mode==='preview'||mode==='pose'||mode==='watch')?.378:mode==='reaction'?T.MathUtils.lerp(.405,.378,T.MathUtils.smoothstep(t,0,.48)):.405,k=bend(h,ank,V(0,0,-1),legLength,legLength);
   fitTube(legs[j].leg,chain(h,k,ank),[.089,.095,.091,.083,.075,.068,.066,.061,.054,.046,.044],.92);
   legs[j].foot.position.copy(f);legs[j].foot.rotation.y=side*.09;
  }
  pose={hip:hip.clone(),ch:ch.clone(),feet:feet.map(f=>f.clone()),target:target.clone(),off:off.clone(),height};lastBall=target.clone().setX(handedness.left?-target.x:target.x).applyAxisAngle(V(0,1,0),turn).add(root.position);return lastBall;
 }
 animate(0,0);root.updateMatrixWorld(true);let bounds=new T.Box3().setFromObject(root,true);height*=c.height/(bounds.max.y-bounds.min.y);last='';animate(0,0);return{root,animate,id,height:c.height,get pose(){return pose;},measuredHeight(){root.updateMatrixWorld(true);let b=new T.Box3().setFromObject(root,true);return b.max.y-b.min.y;}};
}
export function createBowler(scene){const roster=Object.fromEntries(Object.keys(CHARACTERS).map(id=>[id,createAthlete(scene,id)]));let current='muku';roster.jemima.root.visible=false;return{get root(){return roster[current].root},get id(){return current},get height(){return roster[current].height},select(id){if(!roster[id]||id===current)return;roster[current].root.visible=false;current=id;roster[current].root.visible=true;},animate(x,t,player,mode,clock,mood,input){return roster[current].animate(x,t,player,mode,clock,mood,input);},roster};}
