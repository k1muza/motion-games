// Same-camera duel for Little Knights and KayKit Brawl: drives each real game page in headless
// Chromium with simulated phone packets that carry a second player (`p2`). The game runs inside an
// iframe, as under the TV shell, because Brawl only accepts phone packets when embedded.
// Simulation only, not a device observation.
//
//   npm i --no-save playwright-core        (or set PLAYWRIGHT_CORE to an installed playwright-core directory)
//   node tools/duel_test.mjs [--chrome <path to chrome.exe>] [--game fight|brawl]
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
const types={'.js':'text/javascript','.html':'text/html','.css':'text/css','.json':'application/json','.glb':'model/gltf-binary','.jpg':'image/jpeg','.ogg':'audio/ogg','.wav':'audio/wav'};
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://x');
 // Minimal stand-in for the TV shell: one same-origin iframe holding the game.
 if(url.pathname==='/__host.html'){res.writeHead(200,{'Content-Type':'text/html'});res.end(`<!doctype html><iframe id="game" style="width:960px;height:540px" src="${url.searchParams.get('src')}"></iframe>`);return}
 const file=path.join(root,decodeURIComponent(url.pathname));
 if(!file.startsWith(root)||!fs.existsSync(file)||fs.statSync(file).isDirectory()){res.writeHead(404);res.end();return}
 res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});fs.createReadStream(file).pipe(res);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;

// Per-game access to the page's test controller and its names for states.
const games={
 fight:{path:'/games/fight/index.html?test=1',api:'fightController',countdown:3.1,guard:'guard',attacks:['attack'],shieldText:'Shield raised',soloText:/^LIVE · Camera controls$/},
 brawl:{path:'/games/brawl/index.html?test=1',api:'brawl',countdown:2.1,guard:'guard',attacks:['punchA','punchB','kick'],shieldText:'Guard',soloText:/^LIVE · Camera controls$/},
};

const {chromium}=await loadPlaywright();
const browser=await chromium.launch({executablePath:arg('chrome',undefined),args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required']});
const only=arg('game',null);
try{
 for(const [name,g] of Object.entries(games)){
  if(only&&only!==name)continue;
  const errors=[];
  const page=await browser.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/__host.html?src='+encodeURIComponent(g.path));
  const inGame=(fn,a)=>page.evaluate(([src,api,a])=>{const w=document.getElementById('game').contentWindow;return new Function('w','api','a','return ('+src+')(w,w[api],a)')(w,api,a)},[fn.toString(),g.api,a]);
  const waitGame=fn=>page.waitForFunction(([src,api])=>{const w=document.getElementById('game').contentWindow;try{return new Function('w','api','return ('+src+')(w,w[api])')(w,api)}catch{return false}},[fn.toString(),g.api],{timeout:30000});
  await waitGame((w,c)=>c?.state().ready);
  const send=p=>inGame((w,c,p)=>{w.postMessage({channel:'motion-games',packet:{type:'motion',...p}},location.origin)},p);
  const state=()=>inGame((w,c)=>c.state());
  const advance=s=>inGame((w,c,s)=>c.advance(s),s);
  const status=()=>inGame(w=>w.document.getElementById('motionStatus').textContent);
  const opponentHidden=()=>inGame(w=>w.document.getElementById('opponent').hidden);
  const settle=()=>inGame(()=>new Promise(r=>setTimeout(r,30)));
  const live={tracked:true,calibrated:true,x:0};
  const x=(s,i)=>s.players[i].x;

  // Solo: no p2, so the CPU keeps player 2.
  await send(live);await waitGame((w,c)=>c.state().cameraLive);
  assert.equal((await state()).duel,false,name+': solo');

  // Duel with player 2 not yet in frame: CPU off, match held.
  await send({...live,p2:{tracked:false,calibrated:false,x:0}});
  await waitGame((w,c)=>c.state().duel);
  const held=(await state()).remaining;
  assert.equal((await advance(1)).remaining,held,name+': duel waits for both players');
  assert.equal(await opponentHidden(),true,name+': opponent toggle hidden');
  assert.match(await status(),/Duel paused/);

  // Both live: countdown, then player 2 steps toward player 1 under camera control.
  await send({...live,p2:{...live}});await waitGame((w,c)=>c.state().p2Live);
  assert.match(await status(),/^DUEL/);
  await advance(g.countdown);
  const start=await state();
  await send({...live,p2:{...live,x:-.25}});await settle();
  const moved=await advance(1);
  assert.ok(x(moved,1)<x(start,1)-.2,`${name}: player 2 moves left (${x(start,1)} → ${x(moved,1)})`);
  assert.ok(Math.abs(x(moved,0)-x(start,0))<.05,name+': player 1 stays put');

  // Player 2 guards, then both attack; the two players' swing ids are separate.
  await send({...live,p2:{...live,x:-.25,guard:true}});
  await waitGame(new Function('w','c',`return w.document.getElementById('motionStatus').textContent.includes('P2 ${g.shieldText}')`));
  assert.equal((await advance(.1)).players[1].state,g.guard,name+': player 2 guards');
  await send({...live,shot:{id:5,power:.8},p2:{...live,x:-.25,shot:{id:6,power:.8}}});
  await waitGame(new Function('w','c',`return !w.document.getElementById('motionStatus').textContent.includes('${g.shieldText}')`));
  const both=await advance(.05);
  assert.ok(g.attacks.includes(both.players[0].state),`${name}: player 1 attacks (${both.players[0].state})`);
  assert.ok(g.attacks.includes(both.players[1].state),`${name}: player 2 attacks (${both.players[1].state})`);
  // A repeated swing id is ignored once the attack is over.
  await advance(1.5);
  await send({...live,p2:{...live,x:-.25,shot:{id:6,power:.8}}});await settle();
  assert.ok(!g.attacks.includes((await advance(.05)).players[1].state),name+': stale swing not replayed');

  // Player 2 leaving the frame pauses the duel.
  await send({...live,p2:{tracked:false,calibrated:true,x:0}});
  await waitGame((w,c)=>!c.state().p2Live);
  const paused=(await state()).remaining;
  assert.equal((await advance(1)).remaining,paused,name+': duel pauses when player 2 is lost');

  // Back to one player: the CPU returns.
  await send(live);await waitGame((w,c)=>!c.state().duel);
  assert.equal(await opponentHidden(),false,name+': opponent toggle back');
  assert.match(await status(),g.soloText);
  assert.deepEqual(errors,[],name+': page errors');
  await page.close();
  console.log(name+' duel: all checks passed');
 }
}finally{await browser.close();server.close()}
