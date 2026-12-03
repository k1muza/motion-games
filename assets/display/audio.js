// Original offline soundtrack and event-driven audio. One context per display.
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n)),hz=n=>440*2**((n-69)/12);
const durations={'tennis.hit':.14,'tennis.bounce':.12,'tennis.net':.18,'tennis.whoosh':.18,'tennis.miss':.23,'tennis.point':.48,'tennis.great':.4,'tennis.win':1.45,'fight.swing':.24,'fight.hit':.3,'fight.block':.55,'fight.dodge':.22,'fight.count':.15,'fight.go':.48,'fight.round':.85,'fight.win':1.6,'fight.draw':.55,'bowling.pin':.22,'bowling.gutter':.35,'bowling.strike':1.1,'bowling.spare':.7,'bowling.turkey':1.4,'bowling.normal':.32,'ui.select':.13};
export const effectNames=Object.freeze(Object.keys(durations));
const tunes={'tennis.miss':[57,52],'tennis.point':[72,76,79],'tennis.great':[76,81,84],'tennis.win':[67,72,76,79,84,79,84],'fight.go':[55,67,74],'fight.round':[60,67,72,76],'fight.win':[55,60,64,67,72,76,79,84],'fight.draw':[62,65,60],'bowling.gutter':[48,43],'bowling.strike':[60,64,67,72,76],'bowling.spare':[64,67,72],'bowling.turkey':[60,64,67,72,76,79,84],'bowling.normal':[67,72],'ui.select':[76]};
// Layer short noise transients, damped resonances and pitched cues, not just beeps.
export function renderEffect(name,rate=24000,variant=0){
 const d=durations[name];if(!d||!effectNames.includes(name))return null;
 const a=new Float32Array(Math.ceil(d*rate));let seed=(0x9e3779b9^((variant+1)*2654435761))>>>0,low=0,prev=0,phase=0;
 const scale=[.96,1,1.045][variant%3];
 for(let i=0;i<a.length;i++){
  const t=i/rate,x=t/d;seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  const white=seed/2147483648-1;low+=.085*(white-low);const high=white-low,edge=white-prev;prev=white;
  const ring=(f,tau)=>Math.sin(2*Math.PI*f*scale*t)*Math.exp(-t/tau);
  let v=0;
  switch(name){
   case 'tennis.hit':v=.48*high*Math.exp(-t/.019)+.37*ring(630,.024)+.23*ring(175,.043)+.10*ring(1160,.017);break;
   case 'tennis.bounce':v=.52*ring(134,.035)+.24*ring(265,.021)+.19*low*Math.exp(-t/.027);break;
   case 'tennis.net':v=.55*low*Math.exp(-t/.05)+.22*ring(96,.04)+.13*ring(360,.024);break;
   case 'tennis.whoosh':case 'fight.swing':case 'fight.dodge':
    phase+=2*Math.PI*((name==='fight.swing'?460:850)*(1-x)+120*x)/rate;
    v=(.52*high+.55*low+.09*Math.sin(phase))*Math.sin(Math.PI*x)**1.7;break;
   case 'bowling.pin':v=.45*ring(330,.035)+.25*ring(630,.04)+.5*edge*Math.exp(-t/.033);break;
   case 'fight.hit':v=.43*ring(87,.075)+.27*ring(156,.045)+.38*low*Math.exp(-t/.052)+.22*edge*Math.exp(-t/.016);break;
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
export function createGameAudio({AudioContextClass=globalThis.AudioContext||globalThis.webkitAudioContext,onChange=()=>{},enabled=true}={}){
 let ctx=null,master=null,musicBus=null,fxBus=null,theme='home',music=true,effects=true,muted=false,active=true,timer=null,next=0,step=0,sequence=0;
 const buffers=new Map(),voices=new Set(),musicVoices=new Set();
 const status=()=>({state:!enabled?'disabled':!AudioContextClass?'unsupported':ctx?.state==='running'?'running':'locked',music,effects,muted,theme});
 const report=()=>onChange(status());
 function gain(node,v){if(node&&ctx){node.gain.cancelScheduledValues(ctx.currentTime);node.gain.setTargetAtTime(v,ctx.currentTime,.025)}}
 function track(source,g,bus){voices.add(source);if(bus===musicBus)musicVoices.add(source);source.onended=()=>{voices.delete(source);musicVoices.delete(source);source.disconnect();g.disconnect()}}
 function stopMusic(){if(timer!==null){clearInterval(timer);timer=null}for(const v of musicVoices)try{v.stop()}catch{}}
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
 function schedule(){
  if(ctx?.state!=='running'||!active||muted||!music||theme==='brawl')return;
  if(next<ctx.currentTime-.08)next=ctx.currentTime+.025;
  while(next<ctx.currentTime+.14){
   const s=musicStep(theme,step++),b=s.beat,k=s.k;
   note(s.note,next,b*.83,s.quest?.13:.14,'triangle');
   if(k===0||k===4){note(s.root+(k===4?7:0),next,b*1.7,.19,'triangle');for(const p of s.chord)note(p,next,b*3.1,.038,s.quest?'sawtooth':'sine');note(45,next,.17,.22,'sine',true)}
   if(k%2===1)note(s.chord[Math.floor(k/2)%3]+12,next,b*.6,.045,'sine');
   if(k===2||k===6)sample(s.quest?'fight.swing':'tennis.whoosh',next,.13,1.8,musicBus);
   next+=b;
  }
 }
 function refresh(){
  gain(master,muted||!active?0:.8);gain(musicBus,music?.35:0);gain(fxBus,effects?.95:0);
  if(active&&!muted&&music&&theme!=='brawl'&&ctx?.state==='running'){if(timer===null){next=ctx.currentTime+.035;schedule();timer=setInterval(schedule,45)}}else stopMusic();
  report();
 }
 function build(){
  ctx=new AudioContextClass();master=ctx.createGain();musicBus=ctx.createGain();fxBus=ctx.createGain();const limiter=ctx.createDynamicsCompressor();
  limiter.threshold.value=-10;limiter.knee.value=18;limiter.ratio.value=4;limiter.attack.value=.003;limiter.release.value=.15;
  musicBus.connect(master);fxBus.connect(master);master.connect(limiter);limiter.connect(ctx.destination);ctx.addEventListener?.('statechange',refresh);refresh();
 }
 async function unlock(){
  if(!enabled||!AudioContextClass)return false;
  try{if(!ctx)build();if(ctx.state!=='running')await Promise.race([ctx.resume(),new Promise(r=>setTimeout(r,800))]);refresh();return ctx.state==='running'}catch{report();return false}
 }
 function effect(game,kind,power=.65){
  const name=game+'.'+kind;if(!enabled||ctx?.state!=='running'||!active||muted||!effects||!effectNames.includes(name))return;
  const p=clamp(Number.isFinite(power)?power:.65,0,1);sample(name,ctx.currentTime,.72+p*.3,.93+p*.14,fxBus,sequence++%3);
 }
 return {status,unlock,effect,
  setTheme(v){if((songs[v]||v==='brawl')&&v!==theme){stopMusic();theme=v;step=0;refresh()}},
  setMusic(v){music=!!v;refresh()},setEffects(v){effects=!!v;refresh()},setMuted(v){muted=!!v;refresh()},setActive(v){active=!!v;refresh()},
  dispose(){stopMusic();for(const v of voices)try{v.stop()}catch{};voices.clear();buffers.clear();const old=ctx;ctx=null;if(old)void old.close().catch(()=>{})}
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
 return {unlock,effect(kind,power=.65){if(test)return;if(local)local.effect(game,kind,power);else post('sound',{kind,power})},setEffects(value){if(local)local.setEffects(value);else post('audio-effects',{enabled:!!value})}};
}
