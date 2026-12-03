// The browser phone controller (assets/display/pad.html) in a phone-sized headless Chromium, with the
// computer's /pad-stream socket mocked: layouts per game and player, held buttons, taps, release on
// hide, swing feedback and a takeover by another phone. Screenshots go to build/screenshots/pad-*.png.
//
//   npm i --no-save playwright-core        (or set PLAYWRIGHT_CORE to an installed playwright-core directory)
//   node tools/pad_test.mjs [--chrome <path to chrome.exe>]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath,pathToFileURL} from 'node:url';

const here=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(here,'..','assets','display'),shots=path.resolve(here,'..','build','screenshots');
const arg=(name,fallback)=>{const i=process.argv.indexOf('--'+name);return i>0?process.argv[i+1]:fallback};
async function loadPlaywright(){
 if(process.env.PLAYWRIGHT_CORE)return import(pathToFileURL(path.join(process.env.PLAYWRIGHT_CORE,'index.mjs')).href);
 try{return await import('playwright-core')}catch{return import('playwright')}
}
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://x'),file=path.join(root,url.pathname==='/pad'?'pad.html':decodeURIComponent(url.pathname));
 if(!file.startsWith(root)||!fs.existsSync(file)){res.writeHead(404);res.end();return}
 // Module scripts only run with a JavaScript type.
 res.writeHead(200,{'Content-Type':file.endsWith('.html')?'text/html':/\.m?js$/.test(file)?'text/javascript':'application/octet-stream'});fs.createReadStream(file).pipe(res);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
fs.mkdirSync(shots,{recursive:true});

const {chromium}=await loadPlaywright();
const browser=await chromium.launch({executablePath:arg('chrome',process.env.CHROME_PATH)||undefined});
let failed=false;
const check=async(name,fn)=>{try{await fn();console.log('ok   '+name)}catch(e){failed=true;console.log('FAIL '+name+'\n     '+e.message.split('\n').join('\n     '))}};

// One phone: a page with the socket answered by this test.
async function phone(player,state,{landscape=false}={}){
 const ctx=await browser.newContext({viewport:landscape?{width:844,height:390}:{width:390,height:844},hasTouch:true,isMobile:true});
 const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const got=[];let socket=null,url='';
 await page.routeWebSocket(/\/pad-stream/,ws=>{socket=ws;url=ws.url();ws.onMessage(m=>got.push(JSON.parse(m)));ws.send(JSON.stringify({type:'state',player,...state}))});
 await page.goto(base+'/pad?k=TOKEN'+player);
 await page.waitForFunction(()=>document.getElementById('dot').classList.contains('on'));
 const send=m=>socket.send(JSON.stringify(m));
 const last=type=>[...got].reverse().find(m=>m.type===type);
 return {page,ctx,got,send,last,errors,url:()=>url};
}
const press=async(page,text)=>{const b=page.locator('button.key',{hasText:text}).first();const box=await b.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();return async()=>page.mouse.up()};
const until=(fn)=>new Promise((res,rej)=>{const t0=Date.now();const loop=()=>{try{if(fn())return res()}catch{}if(Date.now()-t0>2000)return rej(Error('timed out'));setTimeout(loop,10)};loop()});

try{
 const both=[true,true];
 await check('tennis: one big Swing button; a tap is a swing',async()=>{
  const p=await phone(2,{game:'tennis',title:'Smash Tennis',playing:true,inUse:both,screens:['computer','tv']});
  assert.match(p.url(),/k=TOKEN2/);
  assert.equal(await p.page.locator('button.key').count(),1);
  assert.equal(await p.page.locator('#status').textContent(),'Playing · watch the TV');
  const up=await press(p.page,'SWING');await up();
  await until(()=>p.last('action'));
  assert.equal(p.last('action').action,'swing');
  p.send({type:'feedback',verdict:'great'});
  await p.page.waitForFunction(()=>document.getElementById('feedback').classList.contains('show'));
  assert.equal(await p.page.locator('#feedback').textContent(),'GREAT!');
  await p.page.screenshot({path:path.join(shots,'pad-tennis.png')});
  assert.deepEqual(p.errors,[]);await p.ctx.close();
 });
 await check('Little Knights, Player 2: arrows match the screen, held buttons are held',async()=>{
  const p=await phone(2,{game:'fight',title:'Little Knights',playing:true,inUse:both,screens:['computer','computer']},{landscape:true});
  const labels=await p.page.locator('button.key').allTextContents();
  assert.deepEqual(labels.map(l=>l.replace(/hold$/,'').trim()),['◀ ADVANCE','BACK ▶','SHIELD','ATTACK']);
  const release=await press(p.page,'ADVANCE');
  await until(()=>p.last('input')?.move==='advance');
  await release();
  await until(()=>p.last('input')?.move==='neutral');
  const shield=await press(p.page,'SHIELD');await until(()=>p.last('input')?.guard===true);await shield();
  await until(()=>p.last('input')?.guard===false);
  const atk=await press(p.page,'ATTACK');await atk();await until(()=>p.last('action')?.action==='attack');
  await p.page.screenshot({path:path.join(shots,'pad-fight-p2.png')});
  await p.ctx.close();
 });
 await check('KayKit Brawl, Player 1: arrows flipped, every move has a button',async()=>{
  const p=await phone(1,{game:'brawl',title:'KayKit Brawl',playing:true,inUse:both,screens:['computer','computer']},{landscape:true});
  const labels=(await p.page.locator('button.key').allTextContents()).map(l=>l.replace(/hold$/,'').trim());
  assert.deepEqual(labels,['◀ BACK','ADVANCE ▶','PUNCH','UPPERCUT','KICK','GUARD','DODGE']);
  assert.equal(await p.page.locator('#badge').textContent(),'PLAYER 1');
  for(const [label,action] of [['UPPERCUT','punchB'],['KICK','kick'],['DODGE','dodge']]){const up=await press(p.page,label);await up();await until(()=>p.last('action')?.action===action)}
  await p.page.screenshot({path:path.join(shots,'pad-brawl-p1.png')});
  await p.ctx.close();
 });
 await check('hiding the page releases held buttons',async()=>{
  const p=await phone(2,{game:'fight',title:'Little Knights',playing:true,inUse:both},{landscape:true});
  await press(p.page,'ADVANCE');await until(()=>p.last('input')?.move==='advance');
  await p.page.evaluate(()=>{Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'))});
  await until(()=>p.last('input')?.move==='neutral');
  await p.ctx.close();
 });
 await check('a slot this game does not use shows why, without controls',async()=>{
  const p=await phone(1,{game:'tennis',title:'Smash Tennis',playing:false,inUse:[false,true]});
  assert.equal(await p.page.locator('button.key').count(),0);
  assert.match(await p.page.locator('#note').textContent(),/Player 1 uses the camera/);
  await p.ctx.close();
 });
 await check('waiting for Play, then playing',async()=>{
  const p=await phone(2,{game:'tennis',title:'Smash Tennis',playing:false,inUse:both});
  assert.match(await p.page.locator('#note').textContent(),/when Play is pressed/);
  p.send({type:'state',player:2,game:'tennis',title:'Smash Tennis',playing:true,inUse:both,screens:['computer','computer']});
  await p.page.waitForFunction(()=>document.getElementById('note').hidden);
  assert.equal(await p.page.locator('#status').textContent(),'Playing · watch the computer');
  await p.ctx.close();
 });
 await check('Sunset Strike in a browser: bowling sliders and BOWL, never the Little Knights buttons',async()=>{
  // Regression: without motion sensors, bowling fell through to ADVANCE / BACK / SHIELD / ATTACK.
  const p=await phone(1,{game:'bowling',title:'Sunset Strike',playing:true,inUse:[true,false],screens:['computer','computer'],bowlingControllerMode:'shared',bowlingControllerSlot:0,bowlingPlayer:0,bowlingMode:'little',bowlingPhase:'aim',bowlingReady:true});
  assert.equal(await p.page.locator('button.key').count(),1);
  assert.equal(await p.page.locator('button.key',{hasText:'ATTACK'}).count(),0);
  assert.equal(await p.page.locator('.bowl-slider').count(),4);
  await p.page.locator('input[data-bowling=x]').fill('-0.2');
  await p.page.locator('input[data-bowling=power]').fill('0.9');
  await until(()=>p.last('bowling')?.state.x===-.2&&p.last('bowling').state.power===.9);
  assert.equal(p.last('bowling').state.motion,0);
  assert.equal(await p.page.locator('.bowl-slider output').first().textContent(),'L 20 cm');
  const up=await press(p.page,'BOWL');await up();
  await until(()=>p.last('action'));
  assert.equal(p.last('action').action,'swing');
  assert.equal(p.last('action').power,.9);
  assert.equal(p.last('action').bowling.x,-.2);
  await p.page.screenshot({path:path.join(shots,'pad-bowling.png')});
  // Switching to another game rebuilds the controller.
  p.send({type:'state',player:1,game:'fight',title:'Little Knights',playing:false,inUse:[true,false],screens:['computer','computer']});
  await p.page.waitForFunction(()=>[...document.querySelectorAll('button.key')].some(b=>b.textContent.includes('ATTACK')));
  assert.equal(await p.page.locator('.bowl-slider').count(),0);
  assert.deepEqual(p.errors,[]);
  await p.ctx.close();
 });
 await check('bowling Pro result has a separate Continue action; inactive phone has no controls',async()=>{
  const p=await phone(1,{game:'bowling',title:'Sunset Strike',playing:true,inUse:[true,false],bowlingControllerMode:'shared',bowlingControllerSlot:0,bowlingPlayer:0,bowlingMode:'pro',bowlingPhase:'result',bowlingReady:false});
  assert.equal(await p.page.locator('button.key').count(),1);
  assert.match(await p.page.locator('button.key').first().textContent(),/CONTINUE/);
  const up=await press(p.page,'CONTINUE');await up();
  await until(()=>p.last('action')?.action==='bowlAdvance');
  await p.ctx.close();
  const inactive=await phone(2,{game:'bowling',title:'Sunset Strike',playing:true,inUse:[true,true],bowlingControllerMode:'separate',bowlingControllerSlot:-1,bowlingPlayer:0,bowlingMode:'family',bowlingPhase:'aim',bowlingReady:true});
  assert.equal(await inactive.page.locator('button.key').count(),0);
  assert.match(await inactive.page.locator('#note').textContent(),/active bowler/);
  await inactive.ctx.close();
 });
 await check('another phone taking over disables this one',async()=>{
  const p=await phone(2,{game:'tennis',title:'Smash Tennis',playing:true,inUse:both});
  p.send({type:'replaced'});
  await p.page.waitForFunction(()=>document.querySelector('button.key').disabled);
  assert.match(await p.page.locator('#note').textContent(),/another phone/);
  await p.ctx.close();
 });
}finally{await browser.close();server.close()}
process.exitCode=failed?1:0;
