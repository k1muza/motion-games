import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../assets/display/audio.js',import.meta.url),'utf8');
const {renderEffect,effectNames,musicStep,createGameAudio,recordings,tracks,prepareRecording}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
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

test('tennis host and crowd cues respect game, cooldown and effects setting',async()=>{
 const played=[];const param=()=>({value:0,cancelScheduledValues(){},setTargetAtTime(v){this.value=v},setValueAtTime(v){this.value=v},exponentialRampToValueAtTime(v){this.value=v}});
 const node=()=>({frequency:param(),gain:param(),playbackRate:param(),connect(){},disconnect(){},start(){if(this.buffer?.name)played.push(this.buffer.name)},stop(){this.onended?.()}});
 class FakeContext{
  constructor(){this.state='running';this.currentTime=5;this.destination={};FakeContext.instance=this}
  createGain(){return node()}createOscillator(){return node()}createBufferSource(){return node()}
  createDynamicsCompressor(){return {...node(),threshold:param(),knee:param(),ratio:param(),attack:param(),release:param()}}
  createBuffer(){return {copyToChannel(){}}}
  decodeAudioData(data){return Promise.resolve({name:data.file,sampleRate:1000,getChannelData:()=>{const a=new Float32Array(300);a.fill(.15,20,240);return a}})}
  addEventListener(){}async close(){}
 }
 const a=createGameAudio({AudioContextClass:FakeContext,load:async file=>({file})});
 try{
  a.setTheme('tennis');a.cue('tennis','intro');
  await a.unlock();await new Promise(r=>setTimeout(r,10));
  assert.equal(played.filter(s=>s==='tennis-host-ready.ogg').length,1,'locked introduction plays after unlock and preload');
  a.cue('fight','intro');assert.equal(played.filter(s=>s==='tennis-host-ready.ogg').length,1);
  a.cue('tennis','intro');a.cue('tennis','intro');
  assert.equal(played.filter(s=>s==='tennis-host-ready.ogg').length,1);
  FakeContext.instance.currentTime=7;a.cue('tennis','victory');
  assert.ok(played.includes('tennis-crowd-applause.ogg'));
  assert.ok(played.includes('tennis-host-congratulations.ogg'));
  a.setEffects(false);const before=played.length;a.cue('tennis','greatPoint');assert.equal(played.length,before);
 }finally{a.dispose()}
});
