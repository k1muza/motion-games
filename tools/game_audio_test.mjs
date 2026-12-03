import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {renderEffect,effectNames,musicStep,createGameAudio,recordings,tracks,prepareRecording}=await import(new URL('../assets/display/audio.js',import.meta.url));
const {tennisAssetList,TENNIS_DIRECTIONS}=await import(new URL('../assets/display/tennis-audio.js',import.meta.url));
test('all sounds contain bounded nonzero PCM and clean start/end',()=>{
 for(const name of effectNames){
  const pcm=renderEffect(name);
  assert.ok(pcm.length>1000,name);
  assert.ok(Math.abs(pcm[0])<1e-9,name);
  assert.ok(Math.abs(pcm.at(-1))<.01,name);
  let sum=0,peak=0;
  for(const v of pcm){assert.ok(Number.isFinite(v),name);sum+=v*v;peak=Math.max(peak,Math.abs(v))}
  assert.ok(peak>.025&&peak<=.921,name);
  assert.ok(Math.sqrt(sum/pcm.length)>.005,name);
 }
 assert.equal(renderEffect('unknown'),null);
});
test('contact and shield effects differ; variants are reproducible',()=>{
 const a=renderEffect('fight.hit'),b=renderEffect('fight.block');
 assert.notDeepEqual(a,b);
 assert.deepEqual(a,renderEffect('fight.hit'));
 assert.notDeepEqual(a,renderEffect('fight.hit',24000,1));
 assert.notDeepEqual(renderEffect('tennis.hit'),renderEffect('tennis.bounce'));
});
test('themes have distinct tempos, melodies and stable repeating phrases',()=>{
 for(const name of ['home','tennis','fight']){
  const seq=Array.from({length:64},(_,i)=>musicStep(name,i));
  assert.ok(seq.every(s=>s.beat>0&&s.chord.length===3&&s.root>0));
  assert.deepEqual(musicStep(name,0),musicStep(name,64));
 }
 assert.notEqual(musicStep('tennis',0).beat,musicStep('fight',0).beat);
 assert.notEqual(musicStep('tennis',0).note,musicStep('fight',0).note);
});
test('test mode and unsupported browsers are silent without throwing',async()=>{
 class Forbidden { constructor(){throw new Error('must not instantiate')} }
 const a=createGameAudio({enabled:false,AudioContextClass:Forbidden});
 assert.equal(await a.unlock(),false);a.effect('tennis','hit');a.setTheme('fight');a.dispose();
 const b=createGameAudio({AudioContextClass:null});
 assert.equal(b.status().state,'unsupported');
 assert.equal(await b.unlock(),false);b.effect('fight','hit');b.dispose();
});

test('one context, event playback, independent mixing and lifecycle',async()=>{
 let starts=0,stops=0,bufferStarts=0,contexts=0;
 const param=()=>({value:0,cancelScheduledValues(){},setTargetAtTime(v){this.value=v},setValueAtTime(v){this.value=v},exponentialRampToValueAtTime(v){this.value=v}});
 function node(type){return {frequency:param(),gain:param(),playbackRate:param(),connect(){},disconnect(){},start(){starts++;if(type==='buffer')bufferStarts++},stop(){stops++;this.onended?.()}}}
 class FakeContext{
  constructor(){contexts++;this.state='running';this.currentTime=0;this.destination={}}
  createGain(){return node('gain')}
  createDynamicsCompressor(){return {...node('limiter'),threshold:param(),knee:param(),ratio:param(),attack:param(),release:param()}}
  createOscillator(){return node('osc')}
  createBufferSource(){return node('buffer')}
  createBuffer(){return {copyToChannel(){}}}
  addEventListener(){}
  async close(){this.state='closed'}
 }
 const a=createGameAudio({AudioContextClass:FakeContext});
 try{
  await a.unlock();assert.equal(contexts,1);assert.ok(starts>0);
  let before=bufferStarts;a.effect('tennis','hit');assert.equal(bufferStarts,before+1);
  a.setMuted(true);before=bufferStarts;a.effect('fight','hit');assert.equal(bufferStarts,before);
  assert.ok(stops>0);a.setMuted(false);
  a.setEffects(false);before=bufferStarts;a.effect('fight','block');assert.equal(bufferStarts,before);
  a.setTheme('fight');assert.equal(a.status().theme,'fight');assert.equal(contexts,1);
  a.setMusic(false);a.setEffects(true);before=bufferStarts;a.effect('fight','block');assert.equal(bufferStarts,before+1);
  a.setActive(false);before=bufferStarts;a.effect('fight','hit');assert.equal(bufferStarts,before);
 }finally{a.dispose()}
});
test('sword swing peaks early so it is heard with the blade, not after it',()=>{
 for(const variant of [0,1,2]){
  const pcm=renderEffect('fight.swing',24000,variant);let peak=0,at=0;
  pcm.forEach((v,i)=>{if(Math.abs(v)>peak){peak=Math.abs(v);at=i}});
  assert.ok(at/pcm.length<.4,'swing peak at '+(at/pcm.length).toFixed(2));
 }
 assert.notDeepEqual(renderEffect('music.hat'),renderEffect('fight.swing').subarray(0,renderEffect('music.hat').length));
});
test('every recording maps to a real event and a bundled file',async()=>{
 const {existsSync}=await import('node:fs');
 for(const [name,{files,gain}] of Object.entries(recordings)){
  assert.ok(effectNames.includes(name),name);assert.ok(files.length>0&&gain>0&&gain<=1.2,name);
  for(const f of files)assert.ok(existsSync(new URL('../assets/display/sounds/'+f,import.meta.url)),f);
 }
 for(const f of Object.values(tracks))assert.ok(existsSync(new URL('../assets/display/sounds/'+f,import.meta.url)),f);
});
test('recordings skip leading silence and are levelled',()=>{
 const rate=1000,pcm=new Float32Array(500);for(let i=200;i<300;i++)pcm[i]=.5*Math.sin(i);
 const fx=prepareRecording(pcm,rate);
 assert.ok(fx.offset>.18&&fx.offset<=.2,'starts just before the sound: '+fx.offset);
 assert.ok(Math.abs(fx.norm*.5-.9)<.05,'peak levelled to .9');
 const song=prepareRecording(pcm,rate,{loop:true});
 assert.ok(song.offset>=.2&&song.end<=.3,'loop trimmed to the audible part');
 assert.equal(prepareRecording(new Float32Array(100),rate),null);
});
test('recorded effects and loops replace procedural ones once decoded, with fallback before',async()=>{
 const played=[];const param=()=>({value:0,cancelScheduledValues(){},setTargetAtTime(v){this.value=v},setValueAtTime(v){this.value=v},exponentialRampToValueAtTime(v){this.value=v}});
 function node(){return {frequency:param(),gain:param(),playbackRate:param(),connect(){},disconnect(){},start(at,offset){played.push({buffer:this.buffer,offset,loop:this.loop})},stop(){this.onended?.()}}}
 const decoded=name=>({name,sampleRate:1000,getChannelData:()=>{const a=new Float32Array(400);for(let i=100;i<300;i++)a[i]=.4*Math.sin(i);return a}});
 class FakeContext{
  constructor(){this.state='running';this.currentTime=0;this.destination={}}
  createGain(){return node()}createOscillator(){return node()}createBufferSource(){return node()}
  createDynamicsCompressor(){return {...node(),threshold:param(),knee:param(),ratio:param(),attack:param(),release:param()}}
  createBuffer(){return {procedural:true,copyToChannel(){}}}
  decodeAudioData(data){return Promise.resolve(decoded(data.file))}
  addEventListener(){}async close(){}
 }
 let release;const gate=new Promise(r=>release=r);
 const a=createGameAudio({AudioContextClass:FakeContext,load:async file=>{await gate;return {file}}});
 try{
  await a.unlock();a.setTheme('fight');
  played.length=0;a.effect('fight','block');
  assert.equal(played.at(-1).buffer.procedural,true,'procedural fallback while loading');
  release();await new Promise(r=>setTimeout(r,10));
  assert.ok(a.status().recorded>=Object.keys(recordings).length-1);
  assert.ok(played.some(p=>p.loop&&p.buffer.name===tracks.fight),'battle loop started');
  played.length=0;a.effect('fight','block');a.effect('fight','block');
  assert.ok(played.every(p=>/fight-block-\d\.ogg/.test(p.buffer.name)&&p.offset>.09),'recorded clash variants, trimmed');
  assert.notEqual(played[0].buffer.name,played[1].buffer.name,'variants rotate');
  played.length=0;a.effect('fight','count');assert.equal(played.at(-1).buffer.procedural,true,'countdown stays procedural');
 }finally{a.dispose()}
});

// Fake Web Audio graph that records which buffers start, when, and how gains move.
function fakeAudio(){
 const played=[],gains=[];
 const param=(v=0)=>({value:v,events:[],cancelScheduledValues(){},cancelAndHoldAtTime(){},setTargetAtTime(v,t){this.value=v;this.events.push(['target',v,t])},setValueAtTime(v,t){this.value=v;this.events.push(['set',v,t])},linearRampToValueAtTime(v,t){this.value=v;this.events.push(['linear',v,t])},exponentialRampToValueAtTime(v){this.value=v}});
 const node=()=>({frequency:param(),gain:param(1),playbackRate:param(1),connect(){return this},disconnect(){},start(at,offset){if(this.buffer?.name)played.push({name:this.buffer.name,at,loop:this.loop,loopEnd:this.loopEnd})},stop(){this.onended?.()}});
 class FakeContext{
  constructor(){this.state='running';this.currentTime=5;this.destination={};FakeContext.instance=this}
  createGain(){const g=node();gains.push(g);return g}createOscillator(){return node()}createBufferSource(){return node()}
  createDynamicsCompressor(){return {...node(),threshold:param(),knee:param(),ratio:param(),attack:param(),release:param()}}
  createBuffer(){return {copyToChannel(){}}}
  decodeAudioData(data){return Promise.resolve({name:data.file,duration:40,sampleRate:1000,getChannelData:()=>{const a=new Float32Array(300);a.fill(.15,20,240);return a}})}
  addEventListener(){}async close(){}
 }
 // Timers run when the test advances them, not in real time.
 const pending=new Map();let id=0;
 const timer={set:(f,ms)=>{pending.set(++id,{f,ms});return id},clear:i=>pending.delete(i)};
 const flush=()=>{while(pending.size){const list=[...pending.values()].sort((a,b)=>a.ms-b.ms);pending.clear();for(const t of list)t.f()}};
 return {played,gains,FakeContext,timer,flush,names:()=>played.map(p=>p.name)};
}
const settle=()=>new Promise(r=>setTimeout(r,20));

test('tennis director: intro waits for unlock, then the setup loop and crowd bed start',async()=>{
 const f=fakeAudio(),requested=[];
 const a=createGameAudio({AudioContextClass:f.FakeContext,load:async file=>{requested.push(file);return {file}},tennisDirection:'beach',tennisTimer:f.timer});
 try{
  a.setTheme('tennis');a.cue('tennis','intro',{rematch:false});
  assert.equal(f.played.length,0,'nothing plays while the context is locked');
  await a.unlock();await settle();
  const setup=f.played.find(p=>p.name==='tennis/beach/setup.ogg');
  assert.ok(setup,'setup loop starts after unlock');assert.equal(setup.loop,true);
  assert.ok(Math.abs(setup.loopEnd-8*240/124)<1e-9,'loop end is exactly eight bars at 124 BPM');
  assert.ok(f.names().includes('tennis/crowd/murmur.ogg'),'crowd bed under the setup music');
  assert.ok(!requested.includes('music-tennis.ogg'),'the older loop is not loaded while the score is available');
  assert.ok(requested.every(x=>!x.startsWith('tennis/broadcast/')),'only the selected direction loads');
  assert.equal(new Set(requested.filter(x=>x.startsWith('tennis/'))).size,tennisAssetList('beach').length);
  a.cue('fight','intro');a.cue('tennis','serve',{first:true});
  assert.ok(f.names().includes('tennis/beach/rally.ogg'),'serve moves the band to the rally loop');
  const rally=f.played.find(p=>p.name==='tennis/beach/rally.ogg'),bar=240/124,bars=(rally.at-setup.at)/bar;
  assert.ok(Math.abs(bars-Math.round(bars))<1e-6,'loop changes land on a bar line');
 }finally{a.dispose()}
});

test('tennis director: point hierarchy, CPU points, match point and results are distinct',async()=>{
 const f=fakeAudio();
 const a=createGameAudio({AudioContextClass:f.FakeContext,load:async file=>({file}),tennisDirection:'beach',tennisTimer:f.timer});
 try{
  a.setTheme('tennis');await a.unlock();await settle();a.cue('tennis','intro');a.cue('tennis','serve');
  const since=n=>f.names().slice(n);
  let n=f.played.length;a.cue('tennis','point',{winner:0,rally:3,cpu:false,mode:'solo',matchPoint:0});
  assert.ok(since(n).includes('tennis/beach/point.ogg'));assert.ok(since(n).some(x=>/crowd\/point-\d\.ogg/.test(x)));
  n=f.played.length;a.cue('tennis','point',{winner:1,rally:3,cpu:true,mode:'solo',matchPoint:0});
  assert.ok(!since(n).includes('tennis/beach/point.ogg'),'no triumphant stinger for the CPU in solo');
  assert.ok(since(n).some(x=>/crowd\/point-\d\.ogg/.test(x)),'the crowd still applauds good tennis');
  n=f.played.length;a.cue('tennis','point',{winner:0,rally:9,cpu:false,mode:'solo',matchPoint:1});
  assert.ok(since(n).includes('tennis/beach/great.ogg'));assert.ok(since(n).some(x=>/crowd\/great-\d\.ogg/.test(x)));
  f.flush();assert.ok(f.names().includes('tennis/host/club/match-point.ogg'));assert.ok(f.names().includes('tennis/beach/matchpoint.ogg'));
  a.cue('tennis','point',{winner:1,rally:2,cpu:true,mode:'solo',matchPoint:1});f.flush();
  assert.equal(f.names().filter(x=>x.endsWith('match-point.ogg')).length,1,'match point is called once per player');
  n=f.played.length;a.cue('tennis','victory',{winner:0,cpu:false,mode:'solo'});f.flush();
  assert.deepEqual(since(n).filter(x=>!x.includes('/crowd/')),['tennis/beach/victory.ogg','tennis/host/club/you-win.ogg']);
  assert.ok(since(n).includes('tennis/crowd/victory.ogg'));
  n=f.played.length;a.cue('tennis','victory',{winner:1,cpu:true,mode:'solo'});f.flush();
  assert.ok(since(n).includes('tennis/beach/consolation.ogg')&&since(n).includes('tennis/host/club/try-again.ogg'));
  assert.ok(!since(n).includes('tennis/beach/victory.ogg'),'a child who lost hears consolation, not a fanfare');
  n=f.played.length;a.cue('tennis','victory',{winner:1,cpu:false,mode:'local'});f.flush();
  assert.ok(since(n).includes('tennis/host/club/congratulations.ogg'));
  n=f.played.length;a.cue('tennis','intro',{rematch:true});f.flush();
  assert.ok(since(n).includes('tennis/beach/rematch.ogg')&&since(n).includes('tennis/beach/setup.ogg'));
 }finally{a.dispose()}
});

test('tennis director: contact stays on the effect path and jingles give way to in-key tags',async()=>{
 const f=fakeAudio();
 const a=createGameAudio({AudioContextClass:f.FakeContext,load:async file=>({file}),tennisDirection:'broadcast',tennisTimer:f.timer});
 try{
  a.setTheme('tennis');await a.unlock();await settle();a.cue('tennis','intro');a.cue('tennis','serve');
  let n=f.played.length;a.effect('tennis','hit',.8);
  assert.deepEqual(f.names().slice(n),['tennis-hit.wav'],'the racket recording plays immediately and unchanged');
  n=f.played.length;a.effect('tennis','point');a.effect('tennis','win');assert.equal(f.played.length,n,'old jingles suppressed');
  a.effect('tennis','great');a.effect('tennis','miss');
  assert.deepEqual(f.names().slice(n).filter(x=>x.includes('/broadcast/')),['tennis/broadcast/nice.ogg','tennis/broadcast/miss.ogg']);
  a.cue('tennis','point',{winner:0,rally:1,mode:'local',matchPoint:2});f.flush();
  assert.ok(f.names().includes('tennis/host/arena/match-point.ogg'),'Center Court Live uses the PA host treatment');
  a.setTheme('home');const n2=f.played.length;a.cue('tennis','point',{winner:0,rally:3});assert.equal(f.played.length,n2,'cues ignored outside tennis');
 }finally{a.dispose()}
});

test('tennis director: legacy mode and missing files fall back to the previous loop and jingles',async()=>{
 for(const opts of [{tennisDirection:'legacy'},{tennisDirection:'beach',fail:true}]){
  const f=fakeAudio(),requested=[];
  const a=createGameAudio({AudioContextClass:f.FakeContext,tennisDirection:opts.tennisDirection,tennisTimer:f.timer,load:async file=>{requested.push(file);if(opts.fail&&file.startsWith('tennis/'))throw Error('404');return {file}}});
  try{
   a.setTheme('tennis');await a.unlock();await settle();await settle();
   assert.ok(requested.includes('music-tennis.ogg'),'previous loop loads');
   const n=f.played.length;a.effect('tennis','point');assert.ok(f.names().slice(n).includes('tennis-point.ogg'));
  }finally{a.dispose()}
 }
});

test('every tennis direction asset exists, and both directions are complete',async()=>{
 const {existsSync}=await import('node:fs');
 for(const d of Object.keys(TENNIS_DIRECTIONS))for(const [,file] of tennisAssetList(d))
  assert.ok(existsSync(new URL('../assets/display/sounds/'+file,import.meta.url)),file);
 assert.notEqual(TENNIS_DIRECTIONS.beach.bpm,TENNIS_DIRECTIONS.broadcast.bpm);
});
