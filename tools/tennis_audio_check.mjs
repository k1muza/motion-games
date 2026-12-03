// Technical checks for the Smash Tennis audio in headless Chromium. Measures what a machine can:
// browser decoding of every asset, bar-exact loop lengths, scheduling of the contact sound, bar-aligned
// music changes, the event sequence of a scripted match, repeated playback (voice counts, errors, heap),
// and frame pacing of the real game page with audio on vs. off. It cannot judge how anything sounds.
//
//   npm i --no-save playwright-core   (or set PLAYWRIGHT_CORE to an installed playwright-core directory)
//   node tools/tennis_audio_check.mjs [--chrome <path to chrome.exe>] [--quick]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),display=path.join(repo,'assets','display');
const arg=(name,fallback)=>{const i=process.argv.indexOf('--'+name);return i>0?process.argv[i+1]:fallback};
const QUICK=process.argv.includes('--quick');
async function loadPlaywright(){
 if(process.env.PLAYWRIGHT_CORE)return import(pathToFileURL(path.join(process.env.PLAYWRIGHT_CORE,'index.mjs')).href);
 try{return await import('playwright-core')}catch{return import('playwright')}
}
const types={'.js':'text/javascript','.mjs':'text/javascript','.html':'text/html','.css':'text/css','.json':'application/json','.glb':'model/gltf-binary','.ogg':'audio/ogg','.wav':'audio/wav','.mp3':'audio/mpeg'};
// /tools and /assets come from the repository; everything else from assets/display (as on the TV).
const server=http.createServer((req,res)=>{
 const p=decodeURIComponent(new URL(req.url,'http://x').pathname),base=/^\/(tools|assets)\//.test(p)?repo:display;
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
// Records every buffer source start with its scheduled time and the context clock at the call.
const instrument=()=>{
 window.__starts=[];window.__live=0;const start=AudioBufferSourceNode.prototype.start;
 AudioBufferSourceNode.prototype.start=function(when=0,...rest){
  window.__starts.push({dur:this.buffer?.duration,loop:this.loop,when,now:this.context.currentTime,t:performance.now()});
  window.__live++;this.addEventListener('ended',()=>window.__live--);return start.call(this,when,...rest);
 };
};
try{
 // ---------------------------------------------------------------- lab page: decoding and engine timing
 const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(instrument);
 await page.goto(url+'/tools/audio_lab/index.html');
 report.decode=await page.evaluate(async()=>{
  const {tennisAssetList,TENNIS_DIRECTIONS}=await import('/assets/display/tennis-audio.js');
  const ac=new AudioContext(),out={files:0,bytes:0,decodedMB:0,failures:[],loops:[]};
  for(const d of Object.keys(TENNIS_DIRECTIONS))for(const [key,file] of tennisAssetList(d)){
   try{const r=await fetch('/assets/display/sounds/'+file),buf=await r.arrayBuffer();out.bytes+=buf.byteLength;
    const b=await ac.decodeAudioData(buf);out.files++;out.decodedMB+=b.length*b.numberOfChannels*4/1048576;
    const bars={'music:setup':8,'music:rally':16,'music:matchpoint':4}[key];
    if(bars){const want=bars*240/TENNIS_DIRECTIONS[d].bpm;out.loops.push({file,decoded:+b.duration.toFixed(4),expected:+want.toFixed(4),errorMs:+((b.duration-want)*1000).toFixed(2),rate:b.sampleRate})}
   }catch(e){out.failures.push(file+': '+e.message)}
  }
  out.decodedMB=+(out.decodedMB/2).toFixed(1);out.bytes=+(out.bytes/1048576).toFixed(2);await ac.close();return out;
 });
 check(!report.decode.failures.length,'decode failures: '+report.decode.failures.join(', '));
 for(const l of report.decode.loops)check(Math.abs(l.errorMs)<1,`${l.file} decodes to ${l.decoded}s, expected ${l.expected}s`);

 await page.getByRole('button',{name:'Enable audio'}).click();
 await page.waitForFunction(()=>/(\d+)\/\1 files/.test(document.getElementById('status').textContent),null,{timeout:30000});
 report.engine=await page.evaluate(async()=>{
  const lab=window.tennisLab,a=lab.audio,wait=ms=>new Promise(r=>setTimeout(r,ms)),S=window.__starts;
  const ctx={baseLatencyMs:null,outputLatencyMs:null};
  // Contact: the recorded hit must be scheduled for "now", not queued behind anything.
  a.cue('tennis','intro',{});await wait(300);a.cue('tennis','serve',{});const n=S.length;a.effect('tennis','hit',.8);
  const hit=S.slice(n).find(s=>Math.abs(s.dur-.5)<.2);
  const contact={scheduledAheadMs:hit?+((Math.max(hit.when,hit.now)-hit.now)*1000).toFixed(2):null};
  await wait(2600);
  // Music loops only (whole bars long); the crowd murmur bed also loops but is deliberately off-grid.
  const bar=240/124,loops=S.filter(s=>s.loop&&s.dur>bar&&Math.abs(s.dur/bar-Math.round(s.dur/bar))<.001);
  const align=loops.length>=2?+(((loops[1].when-loops[0].when)/bar)%1).toFixed(6):null;
  const musicLoops=loops.map(s=>+(s.dur/bar).toFixed(2)+' bars');
  // Repeated playback: 300 contacts, 40 points, 6 results in quick succession.
  const before=performance.memory?.usedJSHeapSize||0,peakLive=[];
  for(let i=0;i<300;i++){a.effect('tennis','hit',.5+(i%5)/10);if(i%20===0)peakLive.push(window.__live);await wait(8)}
  for(let i=0;i<40;i++){a.cue('tennis','point',{winner:i%2,rally:(i*7)%12,cpu:i%2===1,mode:'solo',matchPoint:i%9===0?1:0});await wait(30)}
  for(let i=0;i<6;i++){a.cue('tennis','victory',{winner:i%2,cpu:i%2===1,mode:i%3?'solo':'local'});await wait(60)}
  a.cue('tennis','stop');await wait(14000);
  return {contact,barAlignmentRemainder:align,musicLoops,starts:S.length,peakLiveVoices:Math.max(...peakLive,window.__live),liveAfterStop:window.__live,
   heapGrowthMB:+(((performance.memory?.usedJSHeapSize||0)-before)/1048576).toFixed(1)};
 });
 check(report.engine.contact.scheduledAheadMs===0,'contact sound not scheduled immediately');
 const rem=report.engine.barAlignmentRemainder;
 check(rem!==null&&(Math.abs(rem)<1e-4||Math.abs(rem)>1-1e-4),'loop change not on a bar line: '+rem);
 check(report.engine.liveAfterStop<=2,'voices left playing after stop: '+report.engine.liveAfterStop);

 // Full scripted match: record the order of what started and when, relative to the cues.
 if(!QUICK){
  report.match=await page.evaluate(async()=>{
   const lab=window.tennisLab,wait=ms=>new Promise(r=>setTimeout(r,ms));const log=[];
   const a=lab.audio,cue=a.cue.bind(a);a.cue=(g,k,d)=>{log.push({t:performance.now(),cue:k,data:d});return cue(g,k,d)};
   const n=window.__starts.length;await lab.play('highlights');await wait(52000);a.cue=cue;
   const t0=log[0]?.t||0,starts=window.__starts.slice(n).map(s=>({t:+((s.t-t0)/1000).toFixed(2),at:+(s.when-s.now).toFixed(3),dur:+(s.dur||0).toFixed(2),loop:!!s.loop}));
   return {cues:log.map(c=>({t:+((c.t-t0)/1000).toFixed(2),cue:c.cue,rally:c.data?.rally,matchPoint:c.data?.matchPoint})),starts:starts.length,
    victorySilenceS:(()=>{const v=log.find(c=>c.cue==='victory');if(!v)return null;const after=window.__starts.slice(n).filter(s=>s.t>=v.t&&s.dur>5&&!s.loop);return after.length?+(after[0].when-after[0].now).toFixed(3):null})()};
  });
  check(report.match.cues.some(c=>c.cue==='victory'),'scripted match did not reach victory');
 }
 report.labErrors=errors;check(!errors.length,'lab page errors: '+errors.join('; '));
 await page.close();

 // ---------------------------------------------------------------- game page: rendering with audio on/off
 async function pacing(audioOn){
  const p=await browser.newPage({viewport:{width:1280,height:720}});const errs=[],requested=[];
  p.on('pageerror',e=>errs.push(e.message));p.on('request',r=>{if(r.url().includes('/sounds/tennis/'))requested.push(r.url())});
  await p.addInitScript(on=>{if(!on){delete window.AudioContext;delete window.webkitAudioContext}},audioOn);
  await p.goto(url+'/games/tennis/index.html');
  await p.waitForFunction(()=>typeof window.tennis?.snapshot==='function'&&!document.getElementById('message').textContent.startsWith('Loading'),null,{timeout:60000});
  await p.evaluate(()=>{const m=document.getElementById('mode');m.value='demo';m.dispatchEvent(new Event('change'))});
  await p.waitForTimeout(+arg('settle',8)*1000); // let asset decoding finish; this measures steady play, not loading
  const r=await p.evaluate(async seconds=>{
   const deltas=[];let long=0,last=performance.now();
   try{new PerformanceObserver(l=>{long+=l.getEntries().length}).observe({type:'longtask',buffered:false})}catch{}
   const total=()=>{const s=window.tennis.snapshot();return (s.score||[0,0]).reduce((a,b)=>a+b,0)},score0=total();
   await new Promise(done=>{const end=last+seconds*1000;const f=t=>{deltas.push(t-last);last=t;if(t<end)requestAnimationFrame(f);else done()};requestAnimationFrame(f)});
   deltas.sort((a,b)=>a-b);const q=x=>+deltas[Math.floor(x*(deltas.length-1))].toFixed(1);
   return {frames:deltas.length,p50:q(.5),p95:q(.95),max:q(1),longTasks:long,points:total()-score0};
  },QUICK?8:15);
  r.audioRequests=requested.length;r.errors=errs;await p.close();return r;
 }
 report.renderingAudioOff=await pacing(false);
 report.renderingAudioOn=await pacing(true);
 check(report.renderingAudioOn.audioRequests>0,'game page did not request the tennis score');
 check(!report.renderingAudioOn.errors.length,'game page errors: '+report.renderingAudioOn.errors.join('; '));
}finally{await browser.close();server.close()}
console.log(JSON.stringify(report,null,1));
if(problems.length){console.error('PROBLEMS:\n- '+problems.join('\n- '));process.exitCode=1}else console.log('All technical audio checks passed (no listening judgement implied).');
