// Smash Tennis with two people: a phone (touch) Player 2 in the controller packets (`p2`), and the
// Player 2 view a TV shows (view=p2) fed by the computer's match snapshots (`mirror`). Drives the real
// game pages in headless Chromium: one plays the match (as on the computer), the other renders it from
// Player 2's end (as on the TV); this page stands in for the host and the network between them.
// Simulation only, not a device observation.
//
//   npm i --no-save playwright-core        (or set PLAYWRIGHT_CORE to an installed playwright-core directory)
//   node tools/tennis_versus_test.mjs [--chrome <path to chrome.exe>]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath,pathToFileURL} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','assets','display');
const arg=(name,fallback)=>{const i=process.argv.indexOf('--'+name);return i>0?process.argv[i+1]:fallback};
async function loadPlaywright(){
 if(process.env.PLAYWRIGHT_CORE)return import(pathToFileURL(path.join(process.env.PLAYWRIGHT_CORE,'index.mjs')).href);
 try{return await import('playwright-core')}catch{return import('playwright')}
}
const types={'.js':'text/javascript','.html':'text/html','.css':'text/css','.json':'application/json','.glb':'model/gltf-binary','.jpg':'image/jpeg','.png':'image/png','.ttf':'font/ttf'};
// The host: the match page, the Player 2 view, and a relay of the match's snapshots between them.
const HOST=`<!doctype html><body style="margin:0">
<iframe id="game" style="width:640px;height:360px" src="/games/tennis/index.html?test=1&seed=3"></iframe>
<iframe id="tv" style="width:640px;height:360px" src="/games/tennis/index.html?test=1&view=p2"></iframe>
<script>
const game=document.getElementById('game'),tv=document.getElementById('tv');
window.snaps=0;window.relay=true;
addEventListener('message',e=>{
 if(e.source!==game.contentWindow||e.data?.type!=='mirror'||!window.relay)return;
 window.snaps++;tv.contentWindow.postMessage({channel:'motion-games',packet:{type:'mirror',game:'tennis',revision:1,data:e.data.data}},location.origin);
});
// Synchronous delivery, as the desktop host does.
window.deliver=(frame,packet)=>frame.contentWindow.dispatchEvent(new MessageEvent('message',{data:{channel:'motion-games',packet},origin:location.origin,source:window}));
</script></body>`;
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://x');
 if(url.pathname==='/__host.html'){res.writeHead(200,{'Content-Type':'text/html'});res.end(HOST);return}
 const file=path.join(root,decodeURIComponent(url.pathname));
 if(!file.startsWith(root)||!fs.existsSync(file)||fs.statSync(file).isDirectory()){res.writeHead(404);res.end();return}
 res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});fs.createReadStream(file).pipe(res);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;

const {chromium}=await loadPlaywright();
const browser=await chromium.launch({executablePath:arg('chrome',process.env.CHROME_PATH)||undefined,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
let failed=false;
const check=(name,fn)=>{try{fn();console.log('ok   '+name)}catch(e){failed=true;console.log('FAIL '+name+'\n     '+e.message.split('\n').join('\n     '))}};
try{
 const page=await browser.newPage();
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/__host.html');
 await page.waitForFunction(()=>['game','tv'].every(id=>document.getElementById(id).contentWindow.tennis?.players?.length===2),null,{timeout:60000});

 // Both players present: P1 and P2 on phones. With mirror on, the match posts snapshots for the TV.
 const setup=(mirror)=>page.evaluate(m=>{
  const g=document.getElementById('game');
  deliver(g,{type:'options',options:{style:'family',level:'easy',mirror:m}});
  deliver(g,{type:'motion',tracked:true,calibrated:true,x:0,pad:true,p2:{tracked:true,calibrated:true,x:0,pad:true}});
 },mirror);
 await setup(true);
 const s0=await page.evaluate(()=>{const w=document.getElementById('game').contentWindow;return {mode:w.tennis.state.mode,p2:w.document.getElementById('p2name').textContent,styles:w.tennis.players.map(p=>p.style),msg:w.document.getElementById('message').textContent}});
 check('a p2 in the packets makes a two-person match',()=>{assert.equal(s0.mode,'versus');assert.equal(s0.p2,'PLAYER 2');assert.deepEqual(s0.styles,['family','family'])});
 check('a phone server is told to tap',()=>assert.match(s0.msg,/Tap SWING on your phone to serve/));

 // Play: each player taps when their own cue says SWING (the moment the ring closes), from the host page.
 const play=(seconds,sample,idle=-1)=>page.evaluate(async([seconds,sample,idle])=>{
  const g=document.getElementById('game'),tv=document.getElementById('tv'),t=g.contentWindow.tennis,mt=tv.contentWindow.tennis;
  window.shotId??=0;let lastServe=-1;const hits=[0,0],history=[],cues={tvP2:0,gameP2:0,tvP1Ring:0};
  const tap=i=>{const shot={id:++window.shotId,stroke:'auto',power:.7,age:0,net:0},p={type:'motion',tracked:true,calibrated:true,x:0,pad:true,p2:{tracked:true,calibrated:true,x:0,pad:true}};
   if(i===0)p.shot=shot;else p.p2.shot=shot;deliver(g,p)};
  const steps=Math.round(seconds*120);
  for(let k=0;k<steps;k++){
   const st=t.state;
   for(const i of [0,1]){const p=t.players[i],plan=p.auto;if(i===idle)continue;
    if(st.phase==='ready'&&st.server===i&&!p.strike&&st.clock-lastServe>.6){lastServe=st.clock;tap(i)}
    else if(plan&&!plan.swung&&st.clock>=plan.swingAt)tap(i)}
   const before=st.hits;t.step(1/120);
   if(t.state.hits>before){const e=[...t.state.events].reverse().find(e=>e.type==='hit');hits[e.player]++}
   history.push([t.state.clock,...t.ball.position.toArray()]);if(history.length>400)history.shift();
   if(k%4===3){await new Promise(r=>setTimeout(r,8));
    if(sample){const d=tv.contentWindow.document;
     if(!d.getElementById('shotcue').hidden)cues.tvP2++;
     if(g.contentWindow.document.querySelector('.shotcue.top:not([hidden])'))cues.gameP2++;}}
  }
  return {hits,history,cues,scores:[...t.state.scores],phase:t.state.phase,points:t.state.events.filter(e=>['point','miss','assist-miss','swing-input','family-plan'].includes(e.type)).slice(-12)};
 },[seconds,sample,idle]);

 const run=await play(40,true);
 check('both players return the ball in a phone versus match',()=>{assert.ok(run.hits[0]>=4&&run.hits[1]>=4,'hits '+run.hits)});
 // Player 2 stops tapping: Player 1 wins points (no swing, no return).
 const idle2=await play(15,false,1);
 check('a player who does not swing loses the point',()=>assert.ok(idle2.scores[0]>run.scores[0],'scores '+run.scores+' then '+idle2.scores+' '+JSON.stringify(idle2.points)));
 await page.waitForTimeout(150);
 const snaps=await page.evaluate(()=>window.snaps);
 check('snapshots flow to the Player 2 view',()=>assert.ok(snaps>40,'snapshots '+snaps));
 check('the TV shows Player 2\'s cue; the computer does not repeat it',()=>{assert.ok(run.cues.tvP2>5,'tv cue frames '+run.cues.tvP2);assert.equal(run.cues.gameP2,0)});

 // Mid-rally, the TV's ball is where the match's ball was at the TV's (delayed) clock.
 const sync=await page.evaluate(async()=>{
  const g=document.getElementById('game'),tv=document.getElementById('tv'),t=g.contentWindow.tennis,mt=tv.contentWindow.tennis;
  const hist=[];
  const tap=i=>{const shot={id:++window.shotId,stroke:'auto',power:.7,age:0,net:0},p={type:'motion',tracked:true,calibrated:true,x:0,pad:true,p2:{tracked:true,calibrated:true,x:0,pad:true}};if(i===0)p.shot=shot;else p.p2.shot=shot;deliver(g,p)};
  // Play on at real time until the ball is in flight, then let the TV catch up.
  // Real-time pacing, as on the computer: the match advances by the time each frame took.
  let last=performance.now(),acc=0;
  for(let k=0;k<4000&&!(k>240&&t.state.phase==='live'&&t.state.rally>=2&&t.ball.position.y>1);k++){
   if(acc<1/120){await new Promise(r=>requestAnimationFrame(r));const now=performance.now();acc+=Math.min(.075,(now-last)/1000);last=now;k--;continue}
   acc-=1/120;
   for(const i of [0,1]){const p=t.players[i],plan=p.auto;if(t.state.phase==='ready'&&t.state.server===i&&!p.strike&&k%60===0)tap(i);else if(plan&&!plan.swung&&t.state.clock>=plan.swingAt)tap(i)}
   t.step(1/120);hist.push([t.state.clock,...t.ball.position.toArray(),...t.players.map(p=>[p.group.position.x,p.group.position.z]).flat()]);
  }
  await new Promise(r=>requestAnimationFrame(r));
  const c=mt.state.clock,near=hist.reduce((a,b)=>Math.abs(b[0]-c)<Math.abs(a[0]-c)?b:a);
  return {tvClock:c,gameClock:t.state.clock,ball:mt.ball.position.toArray(),want:near.slice(1,4),players:mt.players.map(p=>[p.group.position.x,p.group.position.z]),wantPlayers:[near.slice(4,6),near.slice(6,8)],camZ:mt.camera.position.z,tvPhase:mt.state.phase};
 });
 fs.mkdirSync(path.resolve(root,'..','..','build','screenshots'),{recursive:true});
 await page.screenshot({path:path.resolve(root,'..','..','build','screenshots','tennis-versus-computer-and-tv.png')});
 console.log('     TV lag '+((sync.gameClock-sync.tvClock)*1000).toFixed(0)+' ms of match time');
 const dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
 check('the TV view trails the match by about the snapshot delay',()=>{const lag=sync.gameClock-sync.tvClock;assert.ok(lag>.015&&lag<.12,'lag '+lag.toFixed(3))});
 check('the TV ball matches the match ball at the TV clock',()=>assert.ok(dist(sync.ball,sync.want)<.35,'off by '+dist(sync.ball,sync.want).toFixed(2)+' m'));
 check('the TV players match the match players',()=>{for(let i=0;i<2;i++)assert.ok(dist(sync.players[i],sync.wantPlayers[i])<.2,'player '+(i+1)+' off by '+dist(sync.players[i],sync.wantPlayers[i]).toFixed(2))});
 check('the TV looks from Player 2\'s end',()=>assert.ok(sync.camZ>10,'camera z '+sync.camZ));

 // Sharing one screen (no TV): Player 2's cue shows at the top of the computer's screen.
 await setup(false);
 const shared=await play(12,true);
 check('without a TV, Player 2\'s cue shows on the shared screen',()=>assert.ok(shared.cues.gameP2>5,'frames '+shared.cues.gameP2));

 // Player 2's phone leaves: the match pauses after the grace period, then resumes when it returns.
 const leave=await page.evaluate(async()=>{
  const g=document.getElementById('game'),w=g.contentWindow;
  deliver(g,{type:'motion',tracked:true,calibrated:true,x:0,pad:true,p2:{tracked:false,calibrated:false,x:0,pad:true}});
  await new Promise(r=>setTimeout(r,1300));
  const paused={live:w.document.getElementById('nativeStatus').textContent,msg:w.document.getElementById('message').textContent,clock:w.tennis.state.clock};
  w.tennis.step(1);const frozen=w.tennis.state.clock===paused.clock;
  deliver(g,{type:'motion',tracked:true,calibrated:true,x:0,pad:true,p2:{tracked:true,calibrated:true,x:0,pad:true}});
  return {...paused,frozen,back:w.document.getElementById('nativeStatus').textContent};
 });
 check('a missing Player 2 phone pauses the match',()=>{assert.equal(leave.live,'Waiting for Player 2 phone');assert.match(leave.msg,/waiting for Player 2 phone/);assert.ok(leave.frozen)});
 check('it resumes when the phone returns',()=>assert.equal(leave.back,'LIVE · Two players'));

 // No p2: back to solo against the CPU.
 const solo=await page.evaluate(()=>{const g=document.getElementById('game');deliver(g,{type:'motion',tracked:true,calibrated:true,x:0});return {mode:g.contentWindow.tennis.state.mode,p2:g.contentWindow.document.getElementById('p2name').textContent}});
 check('without p2 the CPU plays again',()=>{assert.equal(solo.mode,'solo');assert.equal(solo.p2,'CPU')});
 check('no page errors',()=>assert.deepEqual(errors,[]));
}finally{await browser.close();server.close()}
process.exitCode=failed?1:0;
