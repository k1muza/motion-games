// Original offline soundtrack and event-driven audio. One context per display.
import {createTennisDirector,TENNIS_DIRECTIONS} from './tennis-audio.js';
import {createBowlingDirector} from './bowling-audio.js';
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n)),hz=n=>440*2**((n-69)/12);
const durations={'tennis.hit':.14,'tennis.bounce':.12,'tennis.net':.18,'tennis.whoosh':.18,'tennis.miss':.23,'tennis.point':.48,'tennis.great':.4,'tennis.win':1.45,'fight.swing':.26,'fight.hit':.3,'fight.block':.55,'fight.dodge':.24,'fight.count':.15,'fight.go':.48,'fight.round':.85,'fight.win':1.6,'fight.draw':.55,'bowling.pin':.22,'bowling.gutter':.35,'bowling.strike':1.1,'bowling.spare':.7,'bowling.turkey':1.4,'bowling.normal':.32,'ui.select':.13,'music.hat':.06};
export const effectNames=Object.freeze(Object.keys(durations));
const tunes={'tennis.miss':[57,52],'tennis.point':[72,76,79],'tennis.great':[76,81,84],'tennis.win':[67,72,76,79,84,79,84],'fight.go':[55,67,74],'fight.round':[60,67,72,76],'fight.win':[55,60,64,67,72,76,79,84],'fight.draw':[62,65,60],'bowling.gutter':[48,43],'bowling.strike':[60,64,67,72,76],'bowling.spare':[64,67,72],'bowling.turkey':[60,64,67,72,76,79,84],'bowling.normal':[67,72],'ui.select':[76]};
// Layer short noise transients, damped resonances and pitched cues, not just beeps.
export function renderEffect(name,rate=24000,variant=0){
 const d=durations[name];if(!d||!effectNames.includes(name))return null;
 const a=new Float32Array(Math.ceil(d*rate));let seed=(0x9e3779b9^((variant+1)*2654435761))>>>0,low=0,prev=0,phase=0,bl=0,bb=0;
 const scale=[.96,1,1.045][variant%3];
 for(let i=0;i<a.length;i++){
  const t=i/rate,x=t/d;seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  const white=seed/2147483648-1;low+=.085*(white-low);const high=white-low,edge=white-prev;prev=white;
  const ring=(f,tau)=>Math.sin(2*Math.PI*f*scale*t)*Math.exp(-t/tau);
  // Resonant band-pass of the noise (state-variable filter) for blade air and armour crunch.
  const band=(fc,damp)=>{const f=2*Math.sin(Math.PI*Math.min(fc*scale,rate/6)/rate);bl+=f*bb;bb+=f*(white-bl-damp*bb);return bb};
  let v=0;
  switch(name){
   case 'tennis.hit':v=.48*high*Math.exp(-t/.019)+.37*ring(630,.024)+.23*ring(175,.043)+.10*ring(1160,.017);break;
   case 'tennis.bounce':v=.52*ring(134,.035)+.24*ring(265,.021)+.19*low*Math.exp(-t/.027);break;
   case 'tennis.net':v=.55*low*Math.exp(-t/.05)+.22*ring(96,.04)+.13*ring(360,.024);break;
   case 'fight.swing':case 'fight.dodge':{
    // Fast attack so the "swish" is heard with the blade, and the pitch of the air rises with its speed.
    const sword=name==='fight.swing',top=sword?.28:.38,env=x<top?(x/top)**1.6:Math.exp(-(x-top)/(sword?.2:.28));
    v=(sword?.82:.6)*Math.tanh((sword?.75:.6)*band((sword?380:260)+(sword?2300:1100)*env,.45)*env);break;}
   case 'tennis.whoosh':
    phase+=2*Math.PI*(850*(1-x)+120*x)/rate;
    v=(.52*high+.55*low+.09*Math.sin(phase))*Math.sin(Math.PI*x)**1.7;break;
   case 'bowling.pin':v=.45*ring(330,.035)+.25*ring(630,.04)+.5*edge*Math.exp(-t/.033);break;
   // Mid-range crunch and knock rather than sub-bass only, which TV speakers barely reproduce.
   case 'fight.hit':v=.30*ring(118,.07)+.24*ring(236,.045)+.16*ring(610,.03)+.30*band(1500-900*Math.min(1,t/.06),.6)*Math.exp(-t/.035)+.24*edge*Math.exp(-t/.008);break;
   case 'music.hat':v=.42*high*Math.exp(-t/.011);break;
   case 'fight.block':v=.32*edge*Math.exp(-t/.022)+.30*ring(927,.13)+.20*ring(1411,.10)+.17*ring(2049,.15)+.11*ring(373,.065);break;
   case 'fight.count':v=.43*ring(440,.045)+.13*ring(880,.025);break;
   default:{const notes=tunes[name]||[],step=d/(notes.length+1),hold=Math.min(.38,step*2.1);
    for(let j=0;j<notes.length;j++){const age=t-j*step;if(age<0||age>hold)continue;const f=hz(notes[j]);v+=.43*Math.min(1,age/.008)*Math.exp(-age/(hold*.42))*Math.min(1,(hold-age)/.025)*(Math.sin(2*Math.PI*f*age)+.28*Math.sin(4*Math.PI*f*age))}break;}
  }
  a[i]=clamp(v*Math.min(1,t/.0015)*Math.min(1,(d-t)/.012),-.92,.92);
 }return a;
}
// Original musical phrases, not adaptations of existing songs.
const songs={
 bowling:{bpm:116,roots:[48,53,45,55],chords:[[60,64,67],[60,65,69],[57,60,64],[59,62,67]],lead:[[72,0,76,79,0,76,74,0],[77,0,81,79,77,0,76,0],[69,72,0,76,79,76,0,72],[74,79,0,83,81,79,74,0]]},
 home:{bpm:104,roots:[48,45,41,43],chords:[[60,64,67],[57,60,64],[57,60,65],[59,62,67]],lead:[[72,76,79,76,74,76,79,0],[69,72,76,72,71,72,76,0],[69,72,77,76,72,69,72,0],[71,74,79,74,72,71,67,0]]},
 tennis:{bpm:118,roots:[48,50,45,43,48,50,41,43],chords:[[60,64,67],[62,65,69],[57,60,64],[59,62,67],[60,64,67],[62,65,69],[57,60,65],[59,62,67]],lead:[[76,79,81,0,79,76,74,76],[77,81,84,81,79,77,74,0],[76,72,69,72,76,79,76,0],[74,79,83,79,74,72,71,0],[76,79,84,83,81,79,76,0],[77,81,86,84,81,79,77,0],[77,76,72,69,72,76,77,0],[79,74,71,74,79,76,74,0]]},
 fight:{bpm:126,roots:[45,41,48,43,45,41,43,40],chords:[[57,60,64],[57,60,65],[60,64,67],[55,59,62],[57,60,64],[57,60,65],[55,59,62],[56,59,64]],lead:[[69,0,72,74,76,0,74,72],[69,72,77,0,76,74,72,0],[72,0,76,79,76,0,74,72],[71,74,79,0,77,74,71,0],[69,72,76,81,79,76,74,72],[77,0,76,74,72,0,69,72],[71,74,79,77,74,71,67,0],[68,71,76,0,74,71,68,0]]}
};
export function musicStep(theme,index){
 const s=songs[theme]||songs.home,b=Math.floor(index/8)%s.roots.length,k=index%8;
 return {beat:30/s.bpm,root:s.roots[b],chord:s.chords[b],note:s.lead[b][k],k,quest:theme==='fight'};
}
// Recorded CC0 sounds and loops (sources in sounds/CREDITS.md). Every effect keeps its procedural
// version above as the fallback while files load, or when a browser cannot decode them.
export const recordings=Object.freeze({
 'fight.swing':{files:['fight-swing-1.ogg','fight-swing-2.ogg','fight-swing-3.ogg','fight-swing-4.ogg'],gain:.8},
 'fight.hit':{files:['fight-hit-1.ogg','fight-hit-2.ogg','fight-hit-3.ogg'],gain:1},
 'fight.block':{files:['fight-block-1.ogg','fight-block-2.ogg','fight-block-3.ogg'],gain:.9},
 'fight.dodge':{files:['fight-dodge-1.ogg','fight-dodge-2.ogg','fight-dodge-3.ogg'],gain:.7},
 'fight.round':{files:['fight-round.ogg'],gain:.75},
 'fight.win':{files:['fight-win.ogg'],gain:.8},
 'fight.draw':{files:['fight-draw.ogg'],gain:.7},
 'tennis.hit':{files:['tennis-hit.wav'],gain:.9},
 'tennis.bounce':{files:['tennis-bounce-1.ogg','tennis-bounce-2.ogg','tennis-bounce-3.ogg'],gain:.6},
 'tennis.net':{files:['tennis-net-1.ogg','tennis-net-2.ogg'],gain:.7},
 'tennis.point':{files:['tennis-point.ogg'],gain:.7},
 'tennis.great':{files:['tennis-great.ogg'],gain:.75},
 'tennis.win':{files:['tennis-win.ogg'],gain:.8},
 'tennis.miss':{files:['tennis-miss.ogg'],gain:.6}
});
export const tracks=Object.freeze({fight:'music-fight.mp3',tennis:'music-tennis.ogg'});
// Smash Tennis can be heard in two complete audio directions (see tennis-audio.js). The TV's choice
// comes from ?tennisAudio=broadcast on the display page or is remembered in local storage.
export function readTennisDirection(){
 try{const v=new URLSearchParams(location.search).get('tennisAudio');if(TENNIS_DIRECTIONS[v])return v}catch{}
 try{const v=localStorage.getItem('motion-tennis-audio');if(TENNIS_DIRECTIONS[v])return v}catch{}
 return 'beach';
}
const soundBase=(()=>{try{return new URL('./sounds/',import.meta.url)}catch{return null}})();
const fetchSound=soundBase&&globalThis.fetch?file=>fetch(new URL(file,soundBase)).then(r=>r.ok?r.arrayBuffer():Promise.reject(new Error(r.status))):null;
// Skip a recording's leading silence (so it sounds at the event, not after it) and level its loudness.
export function prepareRecording(channel,rate,{loop=false}={}){
 let peak=0,sum=0;for(let i=0;i<channel.length;i++){const a=Math.abs(channel[i]);if(a>peak)peak=a;sum+=a*a}
 if(!peak)return null;
 const quiet=loop?.002:peak*.1;let first=0,last=channel.length-1;
 while(first<last&&Math.abs(channel[first])<quiet)first++;
 if(loop)while(last>first&&Math.abs(channel[last])<quiet)last--;
 const rms=Math.sqrt(sum/channel.length),start=loop?first:Math.max(0,first-Math.round(.004*rate));
 return {offset:start/rate,end:(last+1)/rate,norm:loop?clamp(.08/Math.max(rms,1e-4),.2,2):clamp(.9/peak,.25,4)};
}
export function createGameAudio({AudioContextClass=globalThis.AudioContext||globalThis.webkitAudioContext,onChange=()=>{},enabled=true,load=fetchSound,tennisDirection=readTennisDirection(),tennisTimer}={}){
 let ctx=null,master=null,musicBus=null,fxBus=null,crowdBus=null,voiceBus=null,theme='home',music=true,effects=true,muted=false,active=true,timer=null,next=0,step=0,sequence=0,loop=null,loading=null,director=null,pendingIntro=null;
 const failed=new Set(),levels={music:1,effects:1,crowd:1,voice:1};
 const buffers=new Map(),voices=new Set(),musicVoices=new Set(),recorded=new Map(),songsLoaded=new Map();
 const status=()=>({state:!enabled?'disabled':!AudioContextClass?'unsupported':ctx?.state==='running'?'running':'locked',music,effects,muted,theme,recorded:recorded.size,tennisDirection,tennis:director?.game==='tennis'?{loaded:director.loaded,total:director.total,...director.state}:null,bowling:director?.game==='bowling'?{loaded:director.loaded,total:director.total,...director.state}:null});
 const report=()=>onChange(status());
 function gain(node,v){if(node&&ctx){node.gain.cancelScheduledValues(ctx.currentTime);node.gain.setTargetAtTime(v,ctx.currentTime,.025)}}
 function track(source,g,bus){voices.add(source);if(bus===musicBus)musicVoices.add(source);source.onended=()=>{voices.delete(source);musicVoices.delete(source);source.disconnect();g.disconnect()}}
 function stopMusic(){if(timer!==null){clearInterval(timer);timer=null}loop=null;for(const v of musicVoices)try{v.stop()}catch{}}
 function decode(data){return new Promise((resolve,reject)=>{const p=ctx.decodeAudioData(data,resolve,reject);if(p?.then)p.then(resolve,reject)})}
 async function loadRecording(file,options){
  const owner=ctx,buffer=await decode(await load(file));if(ctx!==owner)return null;
  const info=prepareRecording(buffer.getChannelData(0),buffer.sampleRate,options);return info&&{buffer,...info};
 }
 function loadEffects(){
  if(!load||!ctx.decodeAudioData)return;
  for(const [name,{files,gain:level}] of Object.entries(recordings))
   Promise.all(files.map(f=>loadRecording(f).catch(()=>null))).then(list=>{list=list.filter(Boolean);if(list.length&&ctx)recorded.set(name,list.map(v=>({...v,level})))});
 }
 // Only the current theme's loop is kept decoded: a few MB each instead of all of them at once.
 function loadSong(v){
  if(!load||!ctx?.decodeAudioData||!tracks[v]||songsLoaded.has(v)||loading===v||failed.has(v))return;
  loading=v;loadRecording(tracks[v],{loop:true}).then(song=>{if(loading===v)loading=null;if(song&&v===theme){songsLoaded.clear();songsLoaded.set(v,song);refresh()}}).catch(()=>{if(loading===v)loading=null;failed.add(v)});
 }
 function startLoop(song){
  stopMusic();const s=ctx.createBufferSource(),g=ctx.createGain();s.buffer=song.buffer;s.loop=true;s.loopStart=song.offset;s.loopEnd=song.end;
  g.gain.setValueAtTime(.0001,ctx.currentTime);g.gain.exponentialRampToValueAtTime(song.norm,ctx.currentTime+.4);
  s.connect(g);g.connect(musicBus);track(s,g,musicBus);s.start(ctx.currentTime+.02,song.offset);loop={source:s,theme};
 }
 function note(pitch,at,dur,amp,type,drop=false){
  if(!pitch||voices.size>=56)return;
  const o=ctx.createOscillator(),g=ctx.createGain();o.type=type;o.frequency.setValueAtTime(hz(pitch),at);
  if(drop)o.frequency.exponentialRampToValueAtTime(44,at+dur*.85);
  g.gain.setValueAtTime(.0001,at);g.gain.exponentialRampToValueAtTime(amp,at+.008);g.gain.exponentialRampToValueAtTime(.0001,at+dur);
  o.connect(g);g.connect(musicBus);track(o,g,musicBus);o.start(at);o.stop(at+dur+.02);
 }
 function sample(name,at,amp,rate,bus,variant=0){
  if(voices.size>=64)return;const key=name+':'+variant;let b=buffers.get(key);
  if(!b){const pcm=renderEffect(name,24000,variant);if(!pcm)return;b=ctx.createBuffer(1,pcm.length,24000);b.copyToChannel(pcm,0);buffers.set(key,b)}
  const s=ctx.createBufferSource(),g=ctx.createGain();s.buffer=b;s.playbackRate.value=rate;g.gain.value=amp;s.connect(g);g.connect(bus);track(s,g,bus);s.start(at);
 }
 function playRecorded(v,amp,rate,bus=fxBus,maxDuration=null){
  if(voices.size>=64)return;const s=ctx.createBufferSource(),g=ctx.createGain();s.buffer=v.buffer;s.playbackRate.value=rate;
  g.gain.value=amp*v.norm*(v.level??1);s.connect(g);g.connect(bus);track(s,g,bus);s.start(ctx.currentTime,v.offset);
  if(maxDuration&&v.buffer.duration-v.offset>maxDuration){g.gain.setTargetAtTime(.0001,ctx.currentTime+maxDuration-.24,.065);s.stop(ctx.currentTime+maxDuration)}
 }
 // Tennis and bowling own their score through a director once the first loop has decoded. Until then
 // (or if the files cannot be decoded) the shell's older synthesised loop remains the fallback.
 const DIRECTORS={
  tennis:{first:'music:setup',create:o=>TENNIS_DIRECTIONS[tennisDirection]?createTennisDirector({...o,direction:tennisDirection}):null},
  bowling:{first:'music:lounge',create:o=>createBowlingDirector(o)}};
 const scored=()=>DIRECTORS[theme]&&director?.game===theme&&(director.available||!director.failed.includes(DIRECTORS[theme].first));
 function startDirector(){
  if(!DIRECTORS[theme]||director?.game===theme||!ctx||!load||!ctx.decodeAudioData)return;
  stopDirector();
  const d=DIRECTORS[theme].create({ctx,musicOut:musicBus,fxOut:fxBus,crowdOut:crowdBus,voiceOut:voiceBus,
   decode:file=>load(file).then(decode),onAvailable:()=>refresh(),...(tennisTimer?{timer:tennisTimer}:{})});
  if(!d)return;d.game??='tennis';director=d;
  void director.load().then(()=>refresh());
 }
 function stopDirector(){if(director){director.dispose();director=null}}
 // Semantic match moments from the tennis page (or its mirrored Player 2 view) and the bowling page.
 function cue(game,kind,data={}){
  if(!DIRECTORS[game]||!enabled||theme!==game)return;
  const d=data&&typeof data==='object'?data:{};
  if(ctx?.state!=='running'||director?.game!==game||!director.available){
   if(kind==='intro')pendingIntro=d;
   // Bowling still sounds while its recordings load (or if they cannot): the older synthesised cues.
   else if(game==='bowling')bowlingFallback(kind,d);
   return;
  }
  director.event(kind,d);
 }
 function bowlingFallback(kind,d){
  if(kind==='impact'&&d.ball)effect('bowling','pin',d.strength);
  else if(kind==='gutter')effect('bowling','gutter');
  else if(kind==='result')effect('bowling',d.strike?(d.streak>=3?'turkey':'strike'):d.spare?'spare':'normal');
 }
 function schedule(){
  if(ctx?.state!=='running'||!active||muted||!music||theme==='brawl')return;
  if(next<ctx.currentTime-.08)next=ctx.currentTime+.025;
  while(next<ctx.currentTime+.14){
   const s=musicStep(theme,step++),b=s.beat,k=s.k;
   note(s.note,next,b*.83,s.quest?.13:.14,'triangle');
   if(k===0||k===4){note(s.root+(k===4?7:0),next,b*1.7,.19,'triangle');for(const p of s.chord)note(p,next,b*3.1,s.quest?.045:.038,s.quest?'triangle':'sine');note(45,next,.17,.22,'sine',true)}
   if(k%2===1)note(s.chord[Math.floor(k/2)%3]+12,next,b*.6,.045,'sine');
   // A plain hi-hat, never a gameplay sound, so the soundtrack cannot be mistaken for swings.
   if(k===2||k===6)sample('music.hat',next,s.quest?.2:.16,1,musicBus);
   next+=b;
  }
 }
 function refresh(){
  gain(master,muted||!active?0:.8);gain(musicBus,music?.35*levels.music:0);gain(fxBus,effects?.95*levels.effects:0);gain(crowdBus,effects?.7*levels.crowd:0);gain(voiceBus,effects?.8*levels.voice:0);
  // Brawl plays its own soundtrack in the game page, so the shell stays silent for it.
  if(DIRECTORS[theme]&&ctx)startDirector();
  if(scored()){stopMusic();if(pendingIntro&&ctx?.state==='running'&&director.available){const d=pendingIntro;pendingIntro=null;director.event('intro',d)}}
  else if(active&&!muted&&music&&theme!=='brawl'&&ctx?.state==='running'){
   const song=songsLoaded.get(theme);
   if(song){if(loop?.theme!==theme)startLoop(song)}
   else{if(loop)stopMusic();loadSong(theme);if(timer===null){next=ctx.currentTime+.035;schedule();timer=setInterval(schedule,45)}}
  }else stopMusic();
  report();
 }
 function build(){
  ctx=new AudioContextClass();master=ctx.createGain();musicBus=ctx.createGain();fxBus=ctx.createGain();crowdBus=ctx.createGain();voiceBus=ctx.createGain();const limiter=ctx.createDynamicsCompressor();
  limiter.threshold.value=-10;limiter.knee.value=18;limiter.ratio.value=4;limiter.attack.value=.003;limiter.release.value=.15;
  musicBus.connect(master);fxBus.connect(master);crowdBus.connect(master);voiceBus.connect(master);master.connect(limiter);limiter.connect(ctx.destination);ctx.addEventListener?.('statechange',refresh);loadEffects();refresh();
 }
 async function unlock(){
  if(!enabled||!AudioContextClass)return false;
  try{if(!ctx)build();if(ctx.state!=='running')await Promise.race([ctx.resume(),new Promise(r=>setTimeout(r,800))]);refresh();return ctx.state==='running'}catch{report();return false}
 }
 function effect(game,kind,power=.65){
  const name=game+'.'+kind;if(!enabled||ctx?.state!=='running'||!active||muted||!effects||!effectNames.includes(name))return;
  const p=clamp(Number.isFinite(power)?power:.65,0,1);
  // With the tennis score active, its own in-key tags replace the older steel-drum jingles, and the
  // point and victory stingers come from match cues instead of these effect calls.
  if(game==='tennis'&&director?.game==='tennis'&&director.available){
   if(kind==='point'||kind==='win')return;
   if(kind==='great'||kind==='miss'){director.event(kind==='great'?'nice':'miss');return}
  }
  const list=recorded.get(name),n=sequence++;
  if(list)playRecorded(list[n%list.length],.72+p*.3,.97+p*.06);
  else sample(name,ctx.currentTime,.72+p*.3,.93+p*.14,fxBus,n%3);
  // Contact: the racket recording plays unchanged and on time; the score dips briefly beneath it.
  if(name==='tennis.hit'&&director?.game==='tennis')director.event('contact',{power:p});
 }
 return {status,unlock,effect,cue,
  setTheme(v){if((songs[v]||v==='brawl')&&v!==theme){stopMusic();theme=v;if(director?.game!==v){pendingIntro=null;stopDirector()}step=0;refresh()}},
  // Channel trims for listening tests (the audio lab); the TV keeps 1.
  setLevels(v={}){for(const k of Object.keys(levels))if(Number.isFinite(v[k]))levels[k]=clamp(v[k],0,2);refresh()},
  setTennisDirection(v){if(!TENNIS_DIRECTIONS[v])return;tennisDirection=v;try{localStorage.setItem('motion-tennis-audio',v)}catch{};if(director?.game==='tennis')director.setDirection(v);report()},
  setMusic(v){music=!!v;refresh()},setEffects(v){effects=!!v;refresh()},setMuted(v){muted=!!v;refresh()},setActive(v){active=!!v;refresh()},
  dispose(){stopMusic();stopDirector();for(const v of voices)try{v.stop()}catch{};voices.clear();buffers.clear();recorded.clear();songsLoaded.clear();const old=ctx;ctx=null;if(old)void old.close().catch(()=>{})}
 };
}
// Embedded games route audio events to the shell. Standalone previews have
// their own context. Test mode deliberately produces no sound.
export function gameAudio(game,{test=false}={}){
 const embedded=parent!==window,local=!embedded&&!test?createGameAudio():null;
 if(local)local.setTheme(game);
 const post=(type,extra={})=>{try{parent.postMessage({channel:'motion-games',game,type,...extra},location.origin)}catch{}};
 const unlock=()=>{if(test)return;if(local)void local.unlock();else try{parent.motionAudioUnlock?.()}catch{}};
 if(!test){addEventListener('pointerdown',unlock);addEventListener('keydown',unlock);if(local){void local.unlock();document.addEventListener('visibilitychange',()=>local.setActive(!document.hidden));addEventListener('pagehide',()=>local.setActive(false));addEventListener('pageshow',()=>local.setActive(!document.hidden))}}
 return {unlock,effect(kind,power=.65){if(test)return;if(local)local.effect(game,kind,power);else post('sound',{kind,power})},cue(kind,data={}){if(test)return;if(local)local.cue(game,kind,data);else post(game==='tennis'?'tennis-cue':'cue',{kind,data})},setEffects(value){if(local)local.setEffects(value);else post('audio-effects',{enabled:!!value})},
  // Standalone pages only: on the TV the shell owns muting.
  setMuted(value){local?.setMuted(value)},get embedded(){return embedded}};
}
