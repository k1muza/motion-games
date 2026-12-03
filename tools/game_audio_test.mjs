import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {renderEffect,effectNames,musicStep,createGameAudio,recordings,tracks,prepareRecording}=await import(new URL('../assets/display/audio.js',import.meta.url));
const {tennisAssetList,TENNIS_DIRECTIONS}=await import(new URL('../assets/display/tennis-audio.js',import.meta.url));
const {bowlingAssetList,BOWLING,COUNT_STEPS}=await import(new URL('../assets/display/bowling-audio.js',import.meta.url));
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
  createBiquadFilter(){const n=node();n.Q=param();return n}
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

test('bowling director: intro waits for unlock, then count-in, lounge loop, alley bed and the host',async()=>{
 const f=fakeAudio(),requested=[];
 const a=createGameAudio({AudioContextClass:f.FakeContext,load:async file=>{requested.push(file);return {file}},tennisTimer:f.timer});
 try{
  a.setTheme('bowling');a.cue('bowling','intro',{players:1});
  assert.equal(f.played.length,0,'nothing plays while the context is locked');
  await a.unlock();await settle();
  assert.ok(f.names().includes('bowling/lounge/start.ogg'),'count-in stinger');
  assert.ok(f.names().includes('bowling/crowd/alley.ogg'),'alley bed');
  f.flush();
  const lounge=f.played.find(p=>p.name==='bowling/lounge/lounge.ogg');
  assert.ok(lounge?.loop,'lounge loop follows the count-in');
  assert.ok(Math.abs(lounge.loopEnd-8*240/112)<1e-9,'loop end is exactly eight bars at 112 BPM');
  assert.ok(f.names().includes('bowling/host/ready.ogg'));
  assert.ok(requested.every(x=>!x.startsWith('tennis/')),'tennis assets are not loaded for bowling');
  assert.equal(new Set(requested.filter(x=>x.startsWith('bowling/'))).size,bowlingAssetList().length);
  assert.equal(a.status().bowling.loop,'lounge');assert.equal(a.status().tennis,null);
 }finally{a.dispose()}
});

test('bowling director: the lane and pins follow the physics',async()=>{
 const f=fakeAudio();
 const a=createGameAudio({AudioContextClass:f.FakeContext,load:async file=>({file}),tennisTimer:f.timer});
 try{
  a.setTheme('bowling');await a.unlock();await settle();a.cue('bowling','intro');f.flush();
  const since=k=>f.names().slice(k);
  let n=f.played.length;a.cue('bowling','release',{power:.8});
  assert.ok(since(n).some(x=>/sfx\/release-\d\.ogg/.test(x)),'the ball meets the lane');
  assert.ok(since(n).includes('bowling/sfx/roll-lane.ogg')&&since(n).includes('bowling/sfx/roll-body.ogg'),'roll loops start');
  assert.equal(a.status().bowling.rolling,true);
  a.cue('bowling','gutter');assert.equal(a.status().bowling.gutter,true,'the roll goes hollow in the gutter');
  a.cue('bowling','aim');a.cue('bowling','release',{power:.9});
  n=f.played.length;a.cue('bowling','impact',{strength:.9,ball:true,standing:10});
  assert.equal(since(n).filter(x=>/sfx\/crash-\d\.ogg/.test(x)).length,1,'a hard hit on a full rack is a real crash');
  // A big scatter is a clatter, not a machine gun: secondary contacts are rate-limited.
  const ctx=f.FakeContext.instance;n=f.played.length;
  for(let i=0;i<40;i++){ctx.currentTime+=.01;a.cue('bowling','impact',{strength:.5,ball:false,standing:10})}
  const contacts=since(n).filter(x=>/sfx\/(knock|topple)-\d\.ogg/.test(x)).length;
  assert.ok(contacts>=5&&contacts<=14,'secondary contacts: '+contacts);
  // A spare attempt at two pins is a knock, not a full crash.
  a.cue('bowling','aim');a.cue('bowling','release',{power:.6});n=f.played.length;
  a.cue('bowling','impact',{strength:.7,ball:true,standing:2});f.flush();
  assert.ok(!since(n).some(x=>/crash/.test(x))&&since(n).some(x=>/knock-\d/.test(x)));
  a.cue('bowling','roll',{speed:0});assert.equal(a.status().bowling.rolling,false,'roll stops when the ball does');
 }finally{a.dispose()}
});

test('bowling director: strikes climb, spares land, open frames are counted and misses are kind',async()=>{
 const f=fakeAudio();
 const a=createGameAudio({AudioContextClass:f.FakeContext,load:async file=>({file}),tennisTimer:f.timer});
 try{
  a.setTheme('bowling');await a.unlock();await settle();a.cue('bowling','intro');f.flush();
  const ctx=f.FakeContext.instance;
  const result=d=>{ctx.currentTime+=10;const n=f.played.length;a.cue('bowling','result',d);f.flush();return f.names().slice(n)};
  let r=result({pins:10,strike:true,streak:1,mode:'family'});
  assert.ok(r.includes('bowling/lounge/strike.ogg')&&r.includes('bowling/host/strike.ogg')&&r.some(x=>/crowd\/cheer-\d/.test(x)));
  assert.ok(result({pins:10,strike:true,streak:2}).includes('bowling/lounge/double.ogg'));
  assert.ok(result({pins:10,strike:true,streak:3}).includes('bowling/lounge/turkey.ogg'));
  assert.ok(result({pins:10,strike:true,streak:5}).includes('bowling/lounge/turkey.ogg'),'a long streak keeps the biggest fanfare');
  r=result({pins:4,spare:true,streak:0});
  assert.ok(r.includes('bowling/lounge/spare.ogg')&&r.includes('bowling/host/spare.ogg'));
  r=result({pins:7,mode:'family'});
  assert.equal(r.filter(x=>x==='bowling/lounge/count.ogg').length,7,'one counting note per pin');
  assert.ok(r.includes('bowling/lounge/nice.ogg'));
  assert.ok(result({pins:9}).some(x=>/crowd\/ooh-\d/.test(x)),'so close: the friends say ohh');
  r=result({pins:0,mode:'little'});
  assert.deepEqual(r,['bowling/lounge/miss.ogg'],'a miss gets a soft shrug: no host, no crowd');
  assert.ok(!f.names().some(x=>/gutter/.test(x)),'nothing ever calls out a gutter ball');
  assert.equal(COUNT_STEPS.length,10);
 }finally{a.dispose()}
});

test('bowling director: final frame, turns and the end of the game',async()=>{
 const f=fakeAudio();
 const a=createGameAudio({AudioContextClass:f.FakeContext,load:async file=>({file}),tennisTimer:f.timer});
 try{
  a.setTheme('bowling');await a.unlock();await settle();a.cue('bowling','intro');f.flush();
  a.cue('bowling','turn',{player:1});assert.ok(f.names().includes('bowling/lounge/turn.ogg'));
  a.cue('bowling','aim',{final:true});assert.ok(f.names().includes('bowling/lounge/final.ogg'));assert.equal(a.status().bowling.want,'final');
  const ctx=f.FakeContext.instance;ctx.currentTime+=10;
  let n=f.played.length;a.cue('bowling','victory',{players:1,score:120,highScore:true});f.flush();
  let r=f.names().slice(n);
  assert.ok(r.includes('bowling/lounge/victory.ogg')&&r.includes('bowling/crowd/victory.ogg')&&r.includes('bowling/host/new-high-score.ogg'));
  assert.ok(r.includes('bowling/lounge/lounge.ogg'),'the lounge drifts back under the results');
  a.cue('bowling','intro',{rematch:true});f.flush();
  ctx.currentTime+=20;
  n=f.played.length;a.cue('bowling','victory',{players:3,score:90,highScore:false});f.flush();
  assert.ok(f.names().slice(n).includes('bowling/host/congratulations.ogg'),'no winner-takes-all line in a family game');
  a.setTheme('home');n=f.played.length;a.cue('bowling','result',{pins:10,strike:true,streak:1});assert.equal(f.played.length,n,'cues ignored outside bowling');
 }finally{a.dispose()}
});

test('bowling director: missing files fall back to the older synthesised cues',async()=>{
 const f=fakeAudio();let procedural=0;
 f.FakeContext.prototype.createBuffer=function(){procedural++;return {copyToChannel(){}}};
 const a=createGameAudio({AudioContextClass:f.FakeContext,tennisTimer:f.timer,load:async file=>{if(file.startsWith('bowling/'))throw Error('404');return {file}}});
 try{
  a.setTheme('bowling');await a.unlock();await settle();await settle();
  a.cue('bowling','impact',{strength:.8,ball:true});a.cue('bowling','result',{pins:10,strike:true,streak:1});
  assert.ok(procedural>=2,'pin and strike effects still sound');
 }finally{a.dispose()}
});

test('every bowling asset exists',async()=>{
 const {existsSync}=await import('node:fs');
 for(const [,file] of bowlingAssetList())assert.ok(existsSync(new URL('../assets/display/sounds/'+file,import.meta.url)),file);
 assert.equal(BOWLING.bpm,112);
});
