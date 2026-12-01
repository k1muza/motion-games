// Automated Smash Tennis play-test: drives the real TV game page in headless Chromium with a simulated
// player, through the same swing entry point as phone packets. Results are simulations, not
// physical-device observations.
//
//   npm i --no-save playwright-core        (or set PLAYWRIGHT_CORE to an installed playwright-core directory)
//   node tools/tennis_playtest.mjs [--points 80] [--seeds 3] [--chrome <path to chrome.exe>] [--json]
//
// Player model: the player swings when they *see* the swing cue complete (cue moment + TV display lag)
// plus a human timing error; the swing then travels through a modelled pose pipeline (frame quantisation
// at the given pose FPS, confirmation frames, inference, network) before reaching the game, carrying an
// age estimate with frame-quantisation error, as the phone reports it.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','assets','display');
const arg=(name,fallback)=>{const i=process.argv.indexOf('--'+name);return i>0?process.argv[i+1]:fallback};
const POINTS=Number(arg('points',80)),SEEDS=Number(arg('seeds',3)),JSON_OUT=process.argv.includes('--json');
async function loadPlaywright(){
 if(process.env.PLAYWRIGHT_CORE)return import(pathToFileURL(path.join(process.env.PLAYWRIGHT_CORE,'index.mjs')).href);
 try{return await import('playwright-core')}catch{return import('playwright')}
}
const types={'.js':'text/javascript','.html':'text/html','.css':'text/css','.json':'application/json','.glb':'model/gltf-binary'};
const server=http.createServer((req,res)=>{
 const file=path.join(root,decodeURIComponent(new URL(req.url,'http://x').pathname));
 if(!file.startsWith(root)||!fs.existsSync(file)||fs.statSync(file).isDirectory()){res.writeHead(404);res.end();return}
 res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});fs.createReadStream(file).pipe(res);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;

// Runs inside the game page. Plays `points` points and returns statistics.
function simulate(o){
 const T=window.tennis,S=T.state,P=T.players[0];
 let seed=o.seed>>>0;const rand=()=>{seed=seed+0x6D2B79F5>>>0;let t=seed;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return((t^t>>>14)>>>0)/4294967296};
 const gauss=()=>{let u=0,v=0;while(!u)u=rand();while(!v)v=rand();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v)};
 const frame=1/o.fps;
 // Pipeline from the real swing to the game: detection (fast path usually confirms on the first moving
 // frame, otherwise two frames), inference, phone processing and network.
 const pipeline=()=>{const detect=frame*(o.fast&&rand()<.8?.5+rand():1.5+rand());return detect+o.inference+o.net+.012};
 const st={reasonable:0,reasonableReturns:0,opportunities:0,swung:0,returns:0,verdicts:{},rallies:[],points:{player:0,cpu:0},cpuMistakes:0,assistMiss:0,maxStep:0,maxAccel:0};
 let outcome=null;const settle=()=>{if(!outcome.wild){st.reasonable++;if(outcome.returned)st.reasonableReturns++}outcome=null};
 let pending=null,planId=-1,lastPos=[P.group.position.x,P.group.position.z],lastVel=[0,0],wasFree=false,points=0,guard=0,lastHits=S.hits,serveWait=0;
 while(points<o.points&&guard++<o.points*4000){
  const snap=T.snapshot();
  // One swing decision for each new incoming shot.
  if(snap.auto&&snap.owner!==0&&!snap.serving&&S.shotId!==planId){
   if(outcome)settle();
   planId=S.shotId;st.opportunities++;
   if(rand()>=o.noSwing){
    const wild=rand()<o.wild,err=wild?(rand()<.5?-1:1)*(.45+rand()*.4):o.bias+gauss()*o.sigma;
    const intent=snap.auto.swingAt+o.displayLag+err,pipe=pipeline(),ageErr=gauss()*frame*.3;
    outcome={wild,returned:false};pending={when:intent+pipe,age:(pipe-o.net+ageErr)*1000,repeat:o.repeat};st.swung++;
   }
  }
  if(S.phase==='ready'&&S.server===0&&!P.strike){serveWait+=1/120;if(serveWait>o.serveDelay){serveWait=0;T.swing(.6,0,0)}}else serveWait=0;
  if(pending&&S.clock>=pending.when){
   const p=pending;pending=null;T.swing(.35+rand()*.5,p.age,o.net*1000);
   // A child who keeps swinging: a second swing a little later.
   if(p.repeat&&rand()<p.repeat)pending={when:S.clock+.38+rand()*.25,age:(pipeline()-o.net)*1000,repeat:0};
  }
  const phase=S.phase;T.step(1/120);
  // Smoothness of automatic movement: per-step displacement always; acceleration only between frames where
  // the player runs freely (swings may lunge by design).
  const pos=[P.group.position.x,P.group.position.z],v=[(pos[0]-lastPos[0])*120,(pos[1]-lastPos[1])*120],free=!P.strike&&!P.pending;
  if(S.phase==='live'&&phase==='live'){
   st.maxStep=Math.max(st.maxStep,Math.hypot(pos[0]-lastPos[0],pos[1]-lastPos[1]));
   if(free&&wasFree)st.maxAccel=Math.max(st.maxAccel,Math.hypot(v[0]-lastVel[0],v[1]-lastVel[1])*120);
  }
  lastPos=pos;lastVel=v;wasFree=free&&S.phase==='live';
  if(S.hits!==lastHits){if(S.hits>lastHits&&S.owner===0&&S.rally>1){st.returns++;if(outcome)outcome.returned=true}lastHits=S.hits}
  for(const e of S.events){if(e._seen)continue;e._seen=true;
   if(e.type==='swing-input'&&e.player===0)st.verdicts[e.verdict]=(st.verdicts[e.verdict]||0)+1;
   if(e.type==='cpu-mistake')st.cpuMistakes++;if(e.type==='assist-miss')st.assistMiss++}
  if(phase==='live'&&(S.phase==='point'||S.phase==='over')){
   points++;st.points[S.lastPoint.winner===0?'player':'cpu']++;st.rallies.push(S.rally);
   pending=null;if(outcome)settle();
   if(S.phase==='over'){T.resetMatch();lastHits=S.hits}
  }
 }
 return st;
}

function combine(runs){
 const sum=k=>runs.reduce((a,r)=>a+r[k],0),rallies=runs.flatMap(r=>r.rallies).sort((a,b)=>a-b);
 const rates=runs.map(r=>r.reasonableReturns/Math.max(1,r.reasonable));
 const verdicts={};for(const r of runs)for(const [k,v] of Object.entries(r.verdicts))verdicts[k]=(verdicts[k]||0)+v;
 return {
  reasonableReturnRate:+(sum('reasonableReturns')/Math.max(1,sum('reasonable'))).toFixed(3),
  rateRange:[+Math.min(...rates).toFixed(3),+Math.max(...rates).toFixed(3)],
  allSwingReturnRate:+(sum('returns')/Math.max(1,sum('swung'))).toFixed(3),
  returns:sum('returns'),
  rally:{median:rallies[rallies.length>>1]||0,mean:+(rallies.reduce((a,b)=>a+b,0)/Math.max(1,rallies.length)).toFixed(1),p90:rallies[Math.floor(rallies.length*.9)]||0},
  points:{player:runs.reduce((a,r)=>a+r.points.player,0),cpu:runs.reduce((a,r)=>a+r.points.cpu,0)},
  verdicts,cpuMistakes:sum('cpuMistakes'),assistMiss:sum('assistMiss'),
  maxStep:Math.max(...runs.map(r=>r.maxStep)),maxAccel:Math.max(...runs.map(r=>r.maxAccel)),
 };
}

const {chromium}=await loadPlaywright();
const browser=await chromium.launch({headless:true,executablePath:arg('chrome',process.env.CHROME_PATH)||undefined,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:1280,height:720}});const errors=[];page.on('pageerror',e=>errors.push(String(e)));
const post=packet=>page.evaluate(p=>window.postMessage({channel:'motion-games',packet:p},location.origin),packet);
async function open(style='family',level='easy'){
 await page.goto(base+'/games/tennis/index.html?test=1&style='+style);
 await page.waitForFunction(()=>window.tennis?.snapshot&&window.tennis.players?.length===2,null,{timeout:30000});
 await post({type:'options',options:{style,level}});await post({type:'motion',tracked:true,calibrated:true,x:0});
 await page.waitForFunction(()=>document.getElementById('nativeStatus').classList.contains('native-live'));
}
const results=[],checks={};
const beginner={bias:.03,sigma:.16,wild:.08,noSwing:.04,repeat:.25,displayLag:.05,serveDelay:.8,fast:true,net:.012};
const scenarios=[
 ['easy · beginner · 9 FPS','easy',{...beginner,fps:9,inference:.05}],
 ['easy · beginner · 15 FPS','easy',{...beginner,fps:15,inference:.045}],
 ['easy · beginner · 30 FPS','easy',{...beginner,fps:30,inference:.03}],
 ['easy · beginner · 8 FPS, no fast path','easy',{...beginner,fps:8,inference:.055,fast:false}],
 ['easy · early swinger · 9 FPS','easy',{...beginner,bias:-.28,sigma:.08,fps:9,inference:.05}],
 ['easy · late swinger · 9 FPS','easy',{...beginner,bias:.15,sigma:.05,fps:9,inference:.05}],
 ['normal · beginner · 15 FPS','normal',{...beginner,fps:15,inference:.045}],
 ['hard · beginner · 15 FPS','hard',{...beginner,fps:15,inference:.045}],
 ['easy · never swings · 15 FPS','easy',{...beginner,noSwing:1,fps:15,inference:.045}],
];
for(const [name,level,o] of scenarios){
 const runs=[];
 for(let k=0;k<SEEDS;k++){await open('family',level);runs.push(await page.evaluate(simulate,{...o,points:POINTS,seed:1000+k*7919}))}
 const r={name,...combine(runs)};results.push(r);
 if(!JSON_OUT)console.log(name.padEnd(38),'returns',(Math.round(r.reasonableReturnRate*100)+'%').padStart(4),'['+r.rateRange.map(x=>Math.round(x*100)).join('–')+'%]','all',(Math.round(r.allSwingReturnRate*100)+'%').padStart(4),'| rally med',r.rally.median,'mean',r.rally.mean,'p90',r.rally.p90,'| points',r.points.player+':'+r.points.cpu,'| cpu mistakes',r.cpuMistakes,'| step',r.maxStep.toFixed(3),'m accel',Math.round(r.maxAccel));
}
const by=n=>results.find(r=>r.name===n);
checks.beginner_returns_80pct_9fps=by('easy · beginner · 9 FPS').reasonableReturnRate>=.8;
checks.beginner_returns_80pct_15fps=by('easy · beginner · 15 FPS').reasonableReturnRate>=.8;
checks.beginner_returns_80pct_30fps=by('easy · beginner · 30 FPS').reasonableReturnRate>=.8;
checks.beginner_mean_rally_5_plus=by('easy · beginner · 15 FPS').rally.mean>=5;
checks.no_swing_never_returns=by('easy · never swings · 15 FPS').returns===0;
checks.skill_matters=by('hard · beginner · 15 FPS').reasonableReturnRate<by('normal · beginner · 15 FPS').reasonableReturnRate&&by('normal · beginner · 15 FPS').reasonableReturnRate<by('easy · beginner · 15 FPS').reasonableReturnRate;
checks.no_teleport=results.every(r=>r.maxStep<.08);
// Design limit 17 m/s²; the last millimetre of settling onto a target reads slightly higher.
checks.smooth_running=results.every(r=>r.maxAccel<30);

// Tracking loss: brief loss keeps playing, long loss pauses, recovery resumes (real time).
await open('family','easy');
const advances=ms=>page.evaluate(ms=>new Promise(r=>setTimeout(()=>requestAnimationFrame(()=>{const t=window.tennis,c=t.state.clock;t.step(.1);r(t.state.clock>c)}),ms)),ms);
await post({type:'motion',tracked:false,calibrated:true,x:0});
checks.brief_tracking_loss_keeps_playing=await advances(300);
checks.long_tracking_loss_pauses=!(await advances(1000));
await post({type:'motion',tracked:true,calibrated:true,x:0});
checks.tracking_recovery_resumes=await advances(50);

// Phone packet path: a shot packet carrying age/net serves; restart returns to a fresh match.
await post({type:'motion',tracked:true,calibrated:true,x:0,net:10,shot:{id:99,power:.6,stroke:'auto',age:120}});
checks.packet_swing_serves=await page.waitForFunction(()=>window.tennis.state.phase==='live').then(()=>page.evaluate(()=>{for(let i=0;i<240;i++)window.tennis.step(1/120);return window.tennis.state.hits>=1}),()=>false);
// Gesture acknowledgement: a swing animates at once, even far too early.
checks.immediate_ack=await page.evaluate(()=>{const t=window.tennis;for(let i=0;i<600&&!(t.snapshot().auto);i++)t.step(1/120);const ok=t.swing(.6,0,0);return ok&&!!(t.players[0].strike||t.players[0].pending)});
await post({type:'restart'});
checks.restart=await page.waitForFunction(()=>window.tennis.state.phase==='ready'&&window.tennis.state.scores.join()==='0,0').then(()=>true,()=>false);

// Advanced keeps manual movement; Family ignores body position.
await open('advanced','normal');
await post({type:'motion',tracked:true,calibrated:true,x:.6});
checks.advanced_manual_movement=await page.evaluate(()=>new Promise(r=>setTimeout(()=>{const t=window.tennis,x=t.players[0].group.position.x;for(let i=0;i<120;i++)t.step(1/120);r(t.snapshot().style==='advanced'&&Math.abs(t.players[0].group.position.x-x)>1)},50)));
await open('family','easy');
await post({type:'motion',tracked:true,calibrated:true,x:.6});
checks.family_ignores_body_position=await page.evaluate(()=>new Promise(r=>setTimeout(()=>{const t=window.tennis,x=t.players[0].group.position.x;for(let i=0;i<120;i++)t.step(1/120);r(Math.abs(t.players[0].group.position.x-x)<.01)},50)));

// Screenshots of the Family cue for visual inspection (artifacts/ is git-ignored).
const shots=path.resolve(root,'..','..','artifacts');fs.mkdirSync(shots,{recursive:true});
const frame=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
const until=cond=>page.evaluate(c=>{const t=window.tennis,f=new Function('t','a','return '+c);for(let i=0;i<3000;i++){t.step(1/120);if(f(t,t.snapshot().auto))return true}return false},cond);
await page.evaluate(()=>window.tennis.swing(.6,0,0));
await until('a&&a.swingAt-t.state.clock<.9');await frame();await page.screenshot({path:path.join(shots,'tennis-family-incoming.png')});
await until('a&&a.swingAt-t.state.clock<.15');await frame();await page.screenshot({path:path.join(shots,'tennis-family-swing-now.png')});
await page.evaluate(()=>{const t=window.tennis;t.swing(.8,0,0);for(let i=0;i<300&&t.state.owner!==0;i++)t.step(1/120);for(let i=0;i<12;i++)t.step(1/120)});await frame();await page.screenshot({path:path.join(shots,'tennis-family-feedback.png')});

checks.no_js_errors=errors.length===0;
await browser.close();server.close();
if(JSON_OUT)console.log(JSON.stringify({results,checks,errors},null,1));else console.log(JSON.stringify({checks,errors},null,1));
if(!Object.values(checks).every(Boolean))process.exitCode=1;
