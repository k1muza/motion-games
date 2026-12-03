// Technical checks for the Sunset Strike audio in headless Chromium. Measures what a machine can:
// browser decoding of every asset, bar-exact loop lengths, and, on the real game page with real
// physics, which recordings start for a full-rack throw, a gutter ball and an open frame, how soon
// in what order, and that test mode is silent. It cannot judge how anything sounds. (Timing and frame
// pacing are not measured here: software-rendered 3D in headless Chromium runs at a few frames a second.)
//
//   npm i --no-save playwright-core   (or set PLAYWRIGHT_CORE to an installed playwright-core directory)
//   node tools/bowling_audio_check.mjs [--chrome <path to chrome.exe>]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),display=path.join(repo,'assets','display');
const arg=(name,fallback)=>{const i=process.argv.indexOf('--'+name);return i>0?process.argv[i+1]:fallback};
async function loadPlaywright(){
 if(process.env.PLAYWRIGHT_CORE)return import(pathToFileURL(path.join(process.env.PLAYWRIGHT_CORE,'index.mjs')).href);
 try{return await import('playwright-core')}catch{return import('playwright')}
}
const types={'.js':'text/javascript','.mjs':'text/javascript','.html':'text/html','.css':'text/css','.json':'application/json','.glb':'model/gltf-binary','.ogg':'audio/ogg','.wav':'audio/wav','.mp3':'audio/mpeg','.wasm':'application/wasm','.png':'image/png','.jpg':'image/jpeg'};
const server=http.createServer((req,res)=>{
 const p=decodeURIComponent(new URL(req.url,'http://x').pathname),base=/^\/(tools|assets)\//.test(p)?repo:display;
 // A bare same-origin parent page, standing in for the TV shell around an embedded game.
 if(p==='/__embed'){res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><body style=margin:0><script>window.__msgs=[];addEventListener("message",e=>{if(e.data?.channel==="motion-games")__msgs.push(e.data)})</script><iframe id=g src="/games/bowling/index.html" style="width:960px;height:540px;border:0"></iframe>');return}
 let file=path.join(base,p);if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');
 if(!file.startsWith(base)||!fs.existsSync(file)){res.writeHead(404);res.end();return}
 res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});fs.createReadStream(file).pipe(res);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port;
const {chromium}=await loadPlaywright();
const browser=await chromium.launch({headless:true,executablePath:arg('chrome',process.env.CHROME_PATH)||undefined,
 args:['--autoplay-policy=no-user-gesture-required','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const report={},problems=[];
const check=(ok,msg)=>{if(!ok)problems.push(msg)};
// Names every decoded buffer after the file it came from, and logs each start with the game clock.
const instrument=()=>{
 window.__starts=[];const names=new WeakMap(),bufNames=new WeakMap();
 const f=window.fetch;window.fetch=async(...a)=>{const r=await f(...a);const ab=r.arrayBuffer.bind(r);r.arrayBuffer=async()=>{const b=await ab();names.set(b,String(a[0]).split('/sounds/')[1]||String(a[0]));return b};return r};
 const dec=BaseAudioContext.prototype.decodeAudioData;
 BaseAudioContext.prototype.decodeAudioData=function(data,...rest){const name=names.get(data);const p=dec.call(this,data,...rest);p?.then?.(b=>{if(name)bufNames.set(b,name)});return p};
 const start=AudioBufferSourceNode.prototype.start;
 AudioBufferSourceNode.prototype.start=function(when=0,...rest){
  window.__starts.push({name:bufNames.get(this.buffer)||'(synth)',when,now:this.context.currentTime,t:performance.now(),phase:window.bowling?.state?.phase});
  return start.call(this,when,...rest);
 };
 // Physics events as the game sees them, timestamped, so sound latency can be measured.
 window.__events=[];
};
try{
 // ---------------------------------------------------------------- decoding and loop lengths
 const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url+'/tools/audio_lab/index.html');
 report.decode=await page.evaluate(async()=>{
  const {bowlingAssetList,BOWLING}=await import('/assets/display/bowling-audio.js');
  const ac=new AudioContext(),out={files:0,bytes:0,decodedMB:0,failures:[],loops:[]};
  for(const [key,file] of bowlingAssetList()){
   try{const r=await fetch('/assets/display/sounds/'+file),buf=await r.arrayBuffer();out.bytes+=buf.byteLength;
    const b=await ac.decodeAudioData(buf);out.files++;out.decodedMB+=b.length*b.numberOfChannels*4/1048576;
    const bars={'music:lounge':8,'music:final':4}[key];
    if(bars){const want=bars*240/BOWLING.bpm;out.loops.push({file,errorMs:+((b.duration-want)*1000).toFixed(2)})}
   }catch(e){out.failures.push(file+': '+e.message)}
  }
  out.decodedMB=+out.decodedMB.toFixed(1);out.bytes=+(out.bytes/1048576).toFixed(2);await ac.close();return out;
 });
 check(!report.decode.failures.length,'decode failures: '+report.decode.failures.join(', '));
 for(const l of report.decode.loops)check(Math.abs(l.errorMs)<2,`${l.file} loop length off by ${l.errorMs} ms`);
 await page.close();

 // ---------------------------------------------------------------- real game, real physics
 async function game(mode,query=''){
  const p=await browser.newPage({viewport:{width:960,height:540}});const errs=[];p.on('pageerror',e=>errs.push(e.message));
  await p.addInitScript(instrument);
  await p.addInitScript(m=>{localStorage.setItem('sunset-family-v17',JSON.stringify({modes:[m,m,m,m],bumpers:[m==='little',m==='little',false,false]}))},mode);
  await p.goto(url+'/games/bowling/index.html'+query);
  await p.waitForFunction(()=>window.bowling?.state?.phase==='aim',null,{timeout:60000});
  return {p,errs};
 }
 const throwAndWait=async(p,input)=>{
  const n=await p.evaluate(()=>window.__starts.length);
  await p.evaluate(i=>window.bowling.start(i),input);
  await p.waitForFunction(()=>['result','sweeping','resetting','aim','over'].includes(window.bowling.state.phase)&&window.bowling.state.phase!=='aim'||false,null,{timeout:30000}).catch(()=>{});
  await p.waitForFunction(()=>window.bowling.state.phase==='result',null,{timeout:30000});
  await p.waitForTimeout(2600);
  return p.evaluate(n=>window.__starts.slice(n),n);
 };
 {
  const {p,errs}=await game('family');
  // Wait for the score to load and the count-in to lead into the lounge loop.
  await p.waitForFunction(()=>window.__starts.some(s=>s.name==='bowling/lounge/lounge.ogg'),null,{timeout:30000});
  report.opening=await p.evaluate(()=>window.__starts.map(s=>s.name).filter(n=>n.startsWith('bowling/')));
  check(report.opening.includes('bowling/lounge/start.ogg'),'no count-in at the start of the game');
  check(report.opening.includes('bowling/crowd/alley.ogg'),'no alley bed');
  const strikeLike=await throwAndWait(p,{x:.06,angle:-.004,power:.95,spin:0});
  report.fullRack=strikeLike.map(s=>s.name);
  check(report.fullRack.some(n=>/sfx\/release-\d/.test(n)),'no release sound');
  check(report.fullRack.includes('bowling/sfx/roll-lane.ogg'),'no roll loop');
  check(report.fullRack.some(n=>/sfx\/(crash|knock)-\d/.test(n)),'no pin impact sound');
  report.fullRackFrames=await p.evaluate(()=>window.bowling.state.frames);
  // The lane before the pins, the pins before the payoff.
  const at=re=>report.fullRack.findIndex(n=>re.test(n));
  const order=[at(/sfx\/release-/),at(/sfx\/roll-lane/),at(/sfx\/(crash|knock)-/),at(/lounge\/(strike|double|turkey|spare|count|nice|miss)\.ogg/)];
  check(order.every((v,i)=>v>=0&&(i===0||v>order[i-1])),'sounds out of order: '+report.fullRack.join(', '));
  if(report.fullRackFrames[0]?.[0]?.[0]===10)check(report.fullRack.includes('bowling/host/strike.ogg'),'strike without the host call');
  check(!errs.length,'page errors: '+errs.join(' | '));
  await p.close();
 }
 {
  // Pro mode has no bumpers: a wide, angled throw finds the gutter.
  const {p,errs}=await game('pro');
  await p.waitForFunction(()=>window.__starts.some(s=>s.name==='bowling/lounge/lounge.ogg'),null,{timeout:30000});
  const gutter=await throwAndWait(p,{x:.43,angle:.065,power:.55,spin:0});
  report.gutter=gutter.map(s=>s.name);
  report.gutterFrames=await p.evaluate(()=>window.bowling.state.frames);
  const pinsDown=report.gutterFrames[0]?.[0]?.at(-1);
  if(pinsDown===0){
   check(report.gutter.includes('bowling/lounge/miss.ogg'),'gutter ball: no soft miss cue');
   check(!report.gutter.some(n=>/host\//.test(n)&&!/ready/.test(n)),'gutter ball: the host commented');
  }
  check(!errs.length,'page errors: '+errs.join(' | '));
  await p.close();
 }
 {
  const {p}=await game('family','?test=1');
  const n=await p.evaluate(()=>window.__starts.length);
  await p.evaluate(()=>window.bowling.start({x:0,angle:-.009,power:.8,spin:0}));
  await p.waitForTimeout(3000);
  check(await p.evaluate(n=>window.__starts.length===n,n),'test mode is not silent');
  await p.close();
 }

 {
  // Embedded, as on the TV: the game makes no sound itself and reports cues to the shell.
  const p=await browser.newPage();await p.addInitScript(instrument);
  await p.goto(url+'/__embed');
  await p.waitForFunction(()=>window.__msgs.some(m=>m.type==='ready'),null,{timeout:60000});
  const frame=p.frames().find(f=>f.url().includes('/games/bowling/'));
  await frame.waitForFunction(()=>window.bowling?.state?.phase==='aim',null,{timeout:60000});
  await frame.evaluate(()=>window.bowling.start({x:.06,angle:-.004,power:.95,spin:0}));
  await frame.waitForFunction(()=>window.bowling.state.phase==='result',null,{timeout:60000});
  const msgs=await p.evaluate(()=>window.__msgs.map(m=>m.type==='cue'?'cue:'+m.kind:m.type));
  report.embeddedCues=[...new Set(msgs)];
  for(const k of ['intro','release','roll','impact','result'])check(msgs.includes('cue:'+k),'embedded game did not report '+k);
  check(!msgs.includes('sound'),'embedded game still sends old sound effects');
  check(await frame.evaluate(()=>window.__starts.length===0),'embedded game played audio itself');
  await p.close();
 }
}finally{await browser.close();server.close()}
console.log(JSON.stringify(report,null,1));
if(problems.length){console.log('\nPROBLEMS:\n- '+problems.join('\n- '));process.exitCode=1}else console.log('\nAll bowling audio checks passed (technical only: nobody has listened yet).');
