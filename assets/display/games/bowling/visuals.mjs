import * as T from '../../vendor/three/build/three.module.js';
const v=(x,y,z)=>new T.Vector3(x,y,z);
const standard=(color,roughness=.5,metalness=0)=>new T.MeshStandardMaterial({color,roughness,metalness});
function mesh(parent,geo,mat){const m=new T.Mesh(geo,mat);m.castShadow=true;m.receiveShadow=true;parent.add(m);return m;}
function oval(parent,mat,sx,sy,sz){const m=mesh(parent,new T.SphereGeometry(1,24,16),mat);m.scale.set(sx,sy,sz);return m;}
function place(m,p){m.position.copy(p);return m;}
function limb(parent,mat,r1,r2){return mesh(parent,new T.CapsuleGeometry(1,1,5,12),mat);}
function segment(m,a,b,r1,r2=r1){m.position.copy(a).lerp(b,.5);let d=b.clone().sub(a);m.quaternion.setFromUnitVectors(v(0,1,0),d.clone().normalize());m.scale.set(r1,d.length()/3+r1*.15,r2);}
export function createBowler(scene){
 const root=new T.Group();root.name='Bowler';scene.add(root);
 const skin=standard(0x955c3d,.64),shirt=standard(0xe96c32,.56),trim=standard(0xffd7a2,.58),pants=standard(0x243c51,.65),shoe=standard(0xeee2c6,.55),sole=standard(0x18303a,.7),hair=standard(0x20191b,.85);
 const pelvis=oval(root,pants,.157,.133,.119);
 const torso=mesh(root,new T.LatheGeometry([[0,-.25],[.152,-.25],[.169,-.19],[.18,-.04],[.21,.13],[.195,.21],[.10,.24],[0,.24]].map(q=>new T.Vector2(...q)),32),shirt);torso.scale.z=.66;
 const badgeCanvas=document.createElement('canvas');badgeCanvas.width=128;badgeCanvas.height=128;const bc=badgeCanvas.getContext('2d');bc.fillStyle='#fff0ce';bc.font='bold 65px sans-serif';bc.textAlign='center';bc.fillText('01',64,87);bc.fillRect(24,18,80,5);const bt=new T.CanvasTexture(badgeCanvas);bt.colorSpace=T.SRGBColorSpace;const jerseyNumber=new T.Mesh(new T.PlaneGeometry(.23,.23),new T.MeshBasicMaterial({map:bt,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-3}));jerseyNumber.position.set(0,.06,.211);torso.add(jerseyNumber);
 const collar=oval(root,trim,.099,.041,.075),neck=oval(root,skin,.066,.10,.064);
 const head=new T.Group();root.add(head);
 place(oval(head,skin,.119,.15,.113),v(0,0,0));place(oval(head,hair,.123,.096,.116),v(0,.081,.011));
 for(const s of [-1,1]){place(oval(head,skin,.025,.043,.033),v(s*.113,-.005,0));place(oval(head,standard(0x231819),.014,.012,.007),v(s*.039,.015,-.105));}
 place(oval(head,skin,.027,.031,.027),v(0,-.02,-.108));
 const stripe=mesh(root,new T.TorusGeometry(.146,.011,8,32),trim);stripe.rotation.x=Math.PI/2;stripe.scale.y=.68;
 const arms=[-1,1].map(()=>({upper:limb(root,shirt),fore:limb(root,skin),joint:oval(root,skin,.052,.052,.052),hand:oval(root,skin,.048,.063,.037)}));
 pants.side=T.DoubleSide;function trouser(){let g=new T.BufferGeometry(),idx=[],n=16,rings=9;g.setAttribute('position',new T.BufferAttribute(new Float32Array(rings*n*3),3).setUsage(T.DynamicDrawUsage));for(let j=0;j<rings-1;j++)for(let i=0;i<n;i++){let a=j*n+i,b=j*n+(i+1)%n,c=b+n,d=a+n;idx.push(a,b,c,a,c,d);}g.setIndex(idx);let m=mesh(root,g,pants);m.frustumCulled=false;return m;}
 function fitTrouser(m,h,k,a){let pos=m.geometry.attributes.position;const centers=[h.clone().lerp(k,-.08),h.clone().lerp(k,.14),h.clone().lerp(k,.43),h.clone().lerp(k,.75),k,k.clone().lerp(a,.28),k.clone().lerp(a,.58),k.clone().lerp(a,.90),a.clone().lerp(k,-.03)],r=[.078,.091,.087,.078,.075,.075,.068,.055,.051];for(let j=0;j<centers.length;j++){let d=centers[Math.min(8,j+1)].clone().sub(centers[Math.max(0,j-1)]).normalize(),u=v(1,0,0).addScaledVector(d,-d.x).normalize(),w=d.clone().cross(u).normalize();for(let i=0;i<16;i++){let ang=i*Math.PI/8,q=centers[j].clone().addScaledVector(u,r[j]*Math.cos(ang)).addScaledVector(w,r[j]*.91*Math.sin(ang));pos.setXYZ(j*16+i,q.x,q.y,q.z);}}pos.needsUpdate=true;m.geometry.computeVertexNormals();}
 const legs=[-1,1].map(()=>({trouser:trouser(),shoe:oval(root,shoe,.079,.066,.143),sole:oval(root,sole,.082,.027,.147)}));
 // A deliberately exaggerated arcade athlete, articulated at real joint locations.
 // Coordinates are relative to the shot; -Z points toward the pins.
 const poses=[
 {t:0,hip:[-.32,.88,1.40],lean:[0,.43,-.015],feet:[[-.43,.065,1.40],[-.17,.065,1.52]],hand:[0,.93,1.12],elbow:[.005,1.05,1.46],off:[-.62,.91,1.34]},
 {t:.25,hip:[-.32,.86,1.16],lean:[0,.43,-.05],feet:[[-.43,.065,.95],[-.18,.065,1.48]],hand:[.025,.83,1.67],elbow:[.005,1.02,1.45],off:[-.62,.94,.93]},
 {t:.49,hip:[-.31,.78,.82],lean:[.018,.42,-.12],feet:[[-.43,.065,.67],[-.17,.065,1.37]],hand:[.015,.54,1.42],elbow:[.003,.90,1.19],off:[-.67,.95,.7]},
 {t:.75,hip:[-.31,.62,.43],lean:[.03,.40,-.22],feet:[[-.42,.065,.15],[-.12,.08,1.13]],hand:[0,.108,-.22],elbow:[-.015,.47,.02],off:[-.72,.88,.57]},
 {t:1,hip:[-.32,.71,.42],lean:[.03,.43,-.13],feet:[[-.42,.065,.15],[-.10,.08,1.05]],hand:[.04,1.47,-.12],elbow:[.025,1.03,.15],off:[-.66,.84,.63]},
 {t:1.42,hip:[-.32,.88,.63],lean:[0,.43,-.015],feet:[[-.43,.065,.30],[-.16,.065,.83]],hand:[.015,.88,.50],elbow:[.015,1.08,.68],off:[-.61,.91,.6]}
 ];
 // use a separate pose evaluator so the arm and leg joints never share mutable state
 let lastPose='',lastHand;function animate(x,time,player=0){let poseKey=[x,time,player].join(':');if(poseKey===lastPose)return lastHand;lastPose=poseKey;
  root.position.set(x,0,0);shirt.color.setHex([0xe96c32,0x238d9a,0x845fc5,0xdda82d][player%4]);
  let a=poses[0],b=poses[0];for(let j=1;j<poses.length;j++){b=poses[j];if(time<=b.t)break;a=b;}let f=a===b?0:T.MathUtils.smoothstep(time,a.t,b.t);
  const get=(key)=>new T.Vector3(...a[key]).lerp(new T.Vector3(...b[key]),f);
  let hip=get('hip'),chest=hip.clone().add(get('lean')),dir=chest.clone().sub(hip).normalize();
  place(pelvis,hip.clone().add(v(0,-.038,0)));place(torso,hip.clone().lerp(chest,.53));torso.quaternion.setFromUnitVectors(v(0,1,0),dir);
  place(stripe,hip.clone().addScaledVector(dir,.085));place(neck,chest.clone().addScaledVector(dir,.045));place(collar,chest.clone().addScaledVector(dir,-.025));head.position.copy(chest).addScaledVector(dir,.19);head.rotation.x=-.08;
  for(let j=0;j<2;j++){let s=j?1:-1,sh=chest.clone().add(v(s*.183,-.07,0)),hand=j?get('hand'):get('off'),el=j?get('elbow'):sh.clone().lerp(hand,.55).add(v(-.055,-.08,.045)),arm=arms[j];segment(arm.upper,sh,el,.075,.071);segment(arm.fore,el,hand,.047,.046);place(arm.joint,el);place(arm.hand,j?hand.clone().add(v(-.035,.035,.065)):hand);
   let l=legs[j],h=hip.clone().add(v(s*.10,-.06,0)),foot=new T.Vector3(...a.feet[j]).lerp(new T.Vector3(...b.feet[j]),f),ankle=foot.clone().add(v(0,.07,.035)),knee=h.clone().lerp(ankle,.50).add(v(0,0,-.11-Math.max(0,.88-hip.y)*.36));fitTrouser(l.trouser,h,knee,ankle);place(l.shoe,foot.clone().add(v(0,.012,-.045)));place(l.sole,foot.clone().add(v(0,-.032,-.045)));
  }
  lastHand=get('hand').add(v(x,0,0));return lastHand;
 }
 animate(0,0);return{root,animate};
}
export function woodMaterial(){const c=document.createElement('canvas');c.width=512;c.height=2048;let g=c.getContext('2d'),seed=43;const rand=()=>((seed=Math.imul(1664525,seed)+1013904223|0)>>>0)/4294967296;for(let i=0;i<39;i++){let x=i*512/39,w=512/39,base=rand()*18;g.fillStyle='rgb('+Math.round(195+base)+','+Math.round(161+base)+','+Math.round(116+base)+')';g.fillRect(x,0,w+1,2048);g.fillStyle='rgba(75,39,17,.13)';g.fillRect(x,0,1,2048);for(let k=0;k<12;k++){g.strokeStyle='rgba(85,47,19,'+(.02+rand()*.11)+')';g.beginPath();let q=x+rand()*w;g.moveTo(q,0);g.bezierCurveTo(q+rand()*3,650,q-rand()*3,1360,q,2048);g.stroke();}for(let y=rand()*300;y<2048;y+=250+rand()*250){g.fillStyle='rgba(83,45,22,.17)';g.fillRect(x,y,w,1);}}let t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=8;const lacquer=new T.MeshPhysicalMaterial({map:t,color:0xf4e8d6,roughness:.27,metalness:0,clearcoat:.78,clearcoatRoughness:.16,ior:1.48,envMapIntensity:.72});
 // Low-cost, position-aware approximation of the actual overhead fixtures in the lacquer.
 // The real environment map handles broad highlights; this adds soft local reflected light.
 lacquer.onBeforeCompile=shader=>{
 shader.vertexShader='varying vec3 vLacquerWorld;\n'+shader.vertexShader;
 shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\nvLacquerWorld=(modelMatrix*vec4(transformed,1.0)).xyz;');
 shader.fragmentShader='varying vec3 vLacquerWorld;\n'+shader.fragmentShader;
 shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
 if(abs(vLacquerWorld.y)<.008){
  vec3 viewDir=normalize(cameraPosition-vLacquerWorld);
  vec3 reflected=reflect(-viewDir,vec3(0.,1.,0.));
  float travel=(4.055-vLacquerWorld.y)/max(reflected.y,.025);
  vec3 hit=vLacquerWorld+reflected*travel;
  float blur=.16+travel*.027;
  float dx=abs(abs(hit.x)-2.05);
  float dz=abs(mod(hit.z-3.0+1.9,3.8)-1.9);
  float fixtures=(1.-smoothstep(.91,.91+blur,dx))*(1.-smoothstep(.12,.12+blur,dz));
  float bounds=(1.-smoothstep(3.8,4.3,abs(hit.x)))*smoothstep(-20.0,-18.2,hit.z)*(1.-smoothstep(3.3,4.2,hit.z));
  float fresnel=.10+.35*pow(1.-clamp(viewDir.y,0.,1.),3.);
  outgoingLight+=vec3(1.,.83,.58)*fixtures*bounds*fresnel*.64;
 }
 #include <opaque_fragment>`);
 };
 lacquer.customProgramCacheKey=()=> 'maple-lacquer-v10';return lacquer;}
export function lighting(scene,renderer,{dynamicShadows=true}={}){const room=new T.Scene();room.background=new T.Color(0x70665c);for(let j=0;j<4;j++){let panel=new T.Mesh(new T.PlaneGeometry(2.3,.3),new T.MeshBasicMaterial({color:0xffe6c2}));panel.rotation.x=Math.PI/2;panel.position.set(j%2?1.5:-1.5,2.2,Math.floor(j/2)*3-1.5);room.add(panel);}let pmrem=new T.PMREMGenerator(renderer);scene.environment=pmrem.fromScene(room,.08).texture;scene.environmentIntensity=.43;pmrem.dispose();room.traverse(o=>{if(o.isMesh){o.geometry.dispose();o.material.dispose();}});renderer.shadowMap.enabled=dynamicShadows;renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=dynamicShadows;renderer.shadowMap.type=T.PCFSoftShadowMap;const key=new T.DirectionalLight(0xffe4c6,2.05);key.position.set(-3,8,1);key.target.position.set(0,0,-5);scene.add(key,key.target);key.castShadow=dynamicShadows;key.shadow.mapSize.set(1024,1024);Object.assign(key.shadow.camera,{left:-6,right:6,top:12,bottom:-12,near:.3,far:35});key.shadow.camera.updateProjectionMatrix();key.shadow.bias=-.00035;key.shadow.normalBias=.025;key.shadow.radius=3;
 const deck=new T.SpotLight(0xffe8cf,48,9,.73,.6,1.65);deck.position.set(-1.4,4.1,-17);deck.target.position.set(0,0,-18.8);scene.add(deck,deck.target);deck.castShadow=dynamicShadows;deck.shadow.mapSize.set(512,512);deck.shadow.bias=-.0004;deck.shadow.normalBias=.013;
 scene.add(new T.HemisphereLight(0xfff1df,0x77695c,1.2));const rim=new T.DirectionalLight(0xe1e7ec,.44);rim.position.set(4,3,-8);scene.add(rim);
}
let shadowTexture;export function contactShadow(scene,r=.14,opacity=.52){if(!shadowTexture){let c=document.createElement('canvas');c.width=c.height=64;let g=c.getContext('2d'),grad=g.createRadialGradient(32,32,1,32,32,31);grad.addColorStop(0,'rgba(0,0,0,0.85)');grad.addColorStop(.4,'rgba(0,0,0,0.5)');grad.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=grad;g.fillRect(0,0,64,64);shadowTexture=new T.CanvasTexture(c);}let m=new T.Mesh(new T.PlaneGeometry(r*2,r*2),new T.MeshBasicMaterial({map:shadowTexture,transparent:true,opacity,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2}));m.rotation.x=-Math.PI/2;m.position.y=.009;scene.add(m);return m;}
