// Smash Tennis adaptive audio: original score, real crowd recordings and a sparse human host.
// Assets live in sounds/tennis/ (provenance: docs/audio/ASSET_REGISTER.md). The director owns the
// tennis music while it is available; the racket contact sound stays on the shell's effect path.
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));

// Each direction is a complete treatment: its own score, host treatment and crowd balance.
export const TENNIS_DIRECTIONS=Object.freeze({
 beach:Object.freeze({label:'Beach Club',music:'beach',bpm:124,host:'club',
  crowd:{point:.5,great:.6,victory:1.05,ooh:.26,gasp:.3,aww:.22,murmur:.13},stinger:.9,nice:.55,miss:.45,
  // Club crowd: applause for every point, big cheering only for long rallies.
  silence:{point:.12,great:.38,victory:.5},greatRally:6,cheerCpu:false}),
 broadcast:Object.freeze({label:'Center Court Live',music:'broadcast',bpm:116,host:'arena',
  crowd:{point:.62,great:.74,victory:1.2,ooh:.34,gasp:.38,aww:.26,murmur:.17},stinger:.95,nice:.5,miss:.42,
  // Arena crowd: louder, cheers earlier and stays a little noisier between points.
  silence:{point:.1,great:.32,victory:.45},greatRally:5,cheerCpu:true})
});
// Loop lengths in bars; stingers list the musical length (bars) after which a following loop may start.
const MUSIC={setup:{bars:8,loop:true},rally:{bars:16,loop:true},matchpoint:{bars:4,loop:true},
 point:{bars:1},great:{bars:2},victory:{bars:4},consolation:{bars:4},rematch:{bars:2},nice:{bars:1},miss:{bars:1}};
const CROWD={point:8,great:4,ooh:4};
const HOST=['match-point','congratulations','you-win','try-again'];
export function tennisAssetList(direction){
 const d=TENNIS_DIRECTIONS[direction]||TENNIS_DIRECTIONS.beach,list=[];
 for(const k of Object.keys(MUSIC))list.push(['music:'+k,`tennis/${d.music}/${k}.ogg`]);
 for(const [k,n] of Object.entries(CROWD))for(let i=1;i<=n;i++)list.push([`crowd:${k}:${i}`,`tennis/crowd/${k}-${i}.ogg`]);
 for(const k of ['victory','gasp','aww','murmur'])list.push(['crowd:'+k,`tennis/crowd/${k}.ogg`]);
 for(const k of HOST)list.push(['host:'+k,`tennis/host/${d.host}/${k}.ogg`]);
 return list;
}
// Load order: what the first seconds of a match need first.
const PRIORITY=['music:setup','crowd:murmur','music:rally','music:point','crowd:point:1','crowd:point:2','music:nice','music:miss'];

export function createTennisDirector({ctx,musicOut,crowdOut,voiceOut,decode,direction='beach',random=Math.random,log=()=>{},onAvailable=()=>{},timer={set:(f,ms)=>setTimeout(f,ms),clear:id=>clearTimeout(id)}}){
 let dir=TENNIS_DIRECTIONS[direction]?direction:'beach',cfg=TENNIS_DIRECTIONS[dir];
 const buffers=new Map(),failed=new Set(),timers=new Set(),sources=new Set(),last=new Map();
 let loop=null,want=null,bed=null,loading=null,generation=0,live=false,matchPointsCalled=new Set(),lastOoh=-99,lastAww=-99,lastNice=-99;
 const bar=()=>240/cfg.bpm;
 // Loops run through loopGain (ducked for contact and decisive moments); stingers bypass it.
 const loopGain=ctx.createGain(),stingGain=ctx.createGain(),crowdGain=ctx.createGain(),hostGain=ctx.createGain();
 // Trim: the rendered score is mastered louder than the shell's older loops; this keeps the music bus balanced.
 const trim=ctx.createGain();trim.gain.value=.6;trim.connect(musicOut);loopGain.connect(trim);stingGain.connect(trim);crowdGain.connect(crowdOut);hostGain.connect(voiceOut);
 const now=()=>ctx.currentTime;
 function hold(param,t){if(param.cancelAndHoldAtTime)param.cancelAndHoldAtTime(t);else{const v=param.value;param.cancelScheduledValues(t);param.setValueAtTime(v,t)}}
 function ramp(param,v,t,tau){hold(param,t);param.setTargetAtTime(Math.max(v,0),t,tau)}
 function later(seconds,fn){const id=timer.set(()=>{timers.delete(id);fn()},Math.max(0,seconds*1000));timers.add(id);return id}
 function clearLater(){for(const id of timers)timer.clear(id);timers.clear()}
 function play(key,out,{at=now(),gain=1,rate=1,loopTo=null,offset=0}={}){
  const b=buffers.get(key);if(!b)return null;
  const s=ctx.createBufferSource(),g=ctx.createGain();s.buffer=b;s.playbackRate.value=rate;g.gain.value=gain;
  if(loopTo){s.loop=true;s.loopStart=0;s.loopEnd=Math.min(loopTo,b.duration)}
  s.connect(g);g.connect(out);s.start(Math.max(at,now()),offset);sources.add(s);
  s.onended=()=>{sources.delete(s);try{s.disconnect();g.disconnect()}catch{}};
  return {source:s,gain:g,start:Math.max(at,now()),key};
 }
 function pick(kind){
  const n=CROWD[kind],prev=last.get(kind);let i=1+Math.floor(random()*n);
  if(n>1&&i===prev)i=i%n+1;last.set(kind,i);return `crowd:${kind}:${i}`;
 }
 function stopNode(node,t=now(),fade=.06){if(!node)return;try{hold(node.gain.gain,t);node.gain.gain.linearRampToValueAtTime(0,t+fade);node.source.stop(t+fade+.02)}catch{}}
 // Loops change on the next downbeat so the groove never stumbles; all loops of a direction share a tempo.
 function setLoop(name,{at=null,fadeIn=.015}={}){
  want=name;if(loop?.name===name)return;
  if(!name){stopNode(loop);loop=null;return}
  const key='music:'+name;if(!buffers.has(key))return;
  const t0=now();let t=at??(loop?loop.start+Math.ceil((t0-loop.start+.05)/bar())*bar():t0+.03);
  const node=play(key,loopGain,{at:t,gain:fadeIn>.05?0:1,loopTo:MUSIC[name].bars*bar()});if(!node)return;
  if(fadeIn>.05){node.gain.gain.setValueAtTime(0,t);node.gain.gain.linearRampToValueAtTime(1,t+fadeIn)}
  if(loop)stopNode(loop,t,.05);
  loop={...node,name,start:t};log('music → '+name);
 }
 function stinger(name,at=now(),gain=cfg.stinger){const n=play('music:'+name,stingGain,{at,gain});if(n)log('stinger '+name);return n}
 function crowd(key,gain,at=now(),rate=1){const n=play(key,crowdGain,{at,gain,rate});if(n)log('crowd '+key.replace('crowd:',''));return n}
 function host(line,at=now()){
  const n=play('host:'+line,hostGain,{at,gain:1});if(!n)return null;
  // Crowd and music make room for the host for the length of the line.
  const d=buffers.get('host:'+line).duration;
  ramp(crowdGain.gain,.4,at,.05);ramp(crowdGain.gain,1,at+d,.3);
  ramp(loopGain.gain,.45,at,.05);ramp(loopGain.gain,1,at+d,.35);
  log('host: '+line);return n;
 }
 function murmur(level,tau=.6){
  if(!bed&&level>0&&buffers.has('crowd:murmur')){bed=play('crowd:murmur',crowdGain,{gain:0,loopTo:buffers.get('crowd:murmur').duration});}
  if(bed)ramp(bed.gain.gain,level,now(),tau);
 }
 // Decisive moments: the loop drops away, a beat of near-silence, then crowd and stinger arrive together.
 function decisive(seconds,depth=.08){const t=now();hold(loopGain.gain,t);loopGain.gain.linearRampToValueAtTime(depth,t+.04);return t+seconds}
 function restore(at,tau=.45){ramp(loopGain.gain,1,at,tau)}
 async function load(){
  const g=++generation,list=tennisAssetList(dir);
  list.sort((a,b)=>{const x=PRIORITY.indexOf(a[0]),y=PRIORITY.indexOf(b[0]);return (x<0?99:x)-(y<0?99:y)});
  let i=0;
  const worker=async()=>{while(i<list.length&&g===generation){const [key,file]=list[i++];if(buffers.has(key))continue;
   try{const b=await decode(file);if(g!==generation)return;buffers.set(key,b);
    if(key==='music:setup')onAvailable();
    if(key==='music:'+want&&!loop)setLoop(want,{fadeIn:1.2});
    if(key==='crowd:murmur'&&want==='setup'&&!live)murmur(cfg.crowd.murmur,1.2);
   }catch(e){failed.add(key);log(`${file} unavailable`)}}};
  // Three decodes at a time: quick start without stalling the main thread on a TV.
  loading=Promise.all([worker(),worker(),worker()]);await loading;
 }
 function event(kind,data={}){
  const t=now();
  switch(kind){
   case 'intro':{
    live=false;clearLater();restore(t,.1);matchPointsCalled.clear();
    if(data.rematch&&buffers.has('music:rematch')){
     setLoop(null);const s=stinger('rematch',t+.02);
     const at=t+.02+MUSIC.rematch.bars*bar();want='setup';
     later(at-t-.1,()=>setLoop('setup',{at}));murmur(cfg.crowd.murmur*.8,1.5);if(!s)setLoop('setup');
    }else{setLoop('setup',{fadeIn:loop?.015:1.2});murmur(cfg.crowd.murmur,1)}
    break}
   case 'serve':
    // "Quiet, please": the crowd settles as the ball goes up; the band moves to the rally groove.
    live=true;murmur(0,.35);if(loop?.name!=='matchpoint'&&want!=='matchpoint')setLoop('rally');break;
   case 'contact':{
    // A short dip in the groove under each contact keeps the recorded "pock" in front.
    if(!loop)break;const p=clamp(Number(data.power)||.6,0,1),depth=.62-.18*p;
    hold(loopGain.gain,t);loopGain.gain.linearRampToValueAtTime(depth,t+.008);loopGain.gain.setTargetAtTime(1,t+.07,.11);break}
   case 'nice':if(t-lastNice>1.2){lastNice=t;stinger('nice',t,cfg.nice)}break;
   case 'miss':stinger('miss',t,cfg.miss);if(t-lastAww>7&&random()<.6){lastAww=t;crowd('crowd:aww',cfg.crowd.aww,t+.25)}break;
   case 'longRally':{
    const r=Number(data.rally)||6;if(t-lastOoh<3)break;lastOoh=t;
    crowd(r>=10?'crowd:gasp':pick('ooh'),(r>=10?cfg.crowd.gasp:cfg.crowd.ooh)*(r>=10?1:.8),t,.98+random()*.05);break}
   case 'point':{
    live=false;const rally=Number(data.rally)||0,cpu=!!data.cpu,great=rally>=cfg.greatRally;
    const sil=great?cfg.silence.great:cfg.silence.point,at=decisive(sil,great?0:.12);
    const celebrate=!cpu||data.mode==='demo';
    if(great){crowd(pick('great'),cfg.crowd.great*(cpu&&!cfg.cheerCpu?.6:1),at);if(celebrate)stinger('great',at+.05)}
    else{crowd(pick('point'),cfg.crowd.point*(cpu?.8:1),at-.04);if(celebrate)stinger('point',at+.02)}
    restore(at+(great?2.4:1.1),.5);
    if(cfg===TENNIS_DIRECTIONS.broadcast)murmur(cfg.crowd.murmur*.6,2.5);
    if(data.matchPoint){
     // Next point can end the match: the band drops to the tension loop and the host calls it once per player.
     later(at-t+(great?2.2:1.2),()=>setLoop('matchpoint'));
     const who=Number(data.matchPoint)-1;
     if(!matchPointsCalled.has(who)){matchPointsCalled.add(who);later(at-t+(great?2.3:1.35),()=>host('match-point'))}
    }
    break}
   case 'victory':{
    live=false;clearLater();murmur(0,.2);
    const t1=t+cfg.silence.victory;stopNode(loop,t,.08);loop=null;want=null;
    const loss=data.mode==='solo'&&data.cpu;
    if(loss){
     stinger('consolation',t1);crowd(pick('point'),cfg.crowd.point,t1+.1);
     later(t1-t+MUSIC.consolation.bars*bar()*.55,()=>host('try-again'));
    }else{
     stinger('victory',t1);crowd('crowd:victory',cfg.crowd.victory,t1-.05);
     const line=data.mode==='solo'?'you-win':data.mode==='demo'?null:'congratulations';
     // The host speaks after the fanfare's closing chord, over the ovation.
     if(line)later(t1-t+3*bar()+.35,()=>host(line));
    }
    break}
   case 'stop':stop();break;
  }
 }
 function stop(){clearLater();for(const s of sources)try{s.stop()}catch{};sources.clear();loop=null;bed=null;want=null;live=false;restore(now(),.05)}
 return {
  load,event,stop,
  get direction(){return dir},
  get available(){return buffers.has('music:setup')},
  get loaded(){return buffers.size},get total(){return tennisAssetList(dir).length},get failed(){return [...failed]},
  get state(){return {loop:loop?.name||null,want,live}},
  setDirection(v){if(!TENNIS_DIRECTIONS[v]||v===dir)return;const resume=want;stop();dir=v;cfg=TENNIS_DIRECTIONS[v];
   for(const k of [...buffers.keys()])if(k.startsWith('music:')||k.startsWith('host:'))buffers.delete(k);
   want=resume;void load()},
  dispose(){stop();generation++;buffers.clear();for(const n of [loopGain,stingGain,crowdGain,hostGain,trim])try{n.disconnect()}catch{}}
 };
}
