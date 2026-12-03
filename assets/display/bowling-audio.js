// Sunset Strike adaptive audio: original score, real lane / pin / machine recordings driven by the
// physics, a small friends-and-family crowd and a sparse human host. Assets live in sounds/bowling/
// (provenance: docs/audio/ASSET_REGISTER.md). Nothing here comments on a miss: a gutter ball gets
// a soft shrug from the band and no host line.
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));

export const BOWLING={bpm:112,
 // Bus trims, set by tools/audio_lab/compose/mixcheck_bowling.py (peak momentary loudness ladder).
 music:{loop:.6,stinger:{start:.85,turn:.55,count:.42,miss:.5,nice:.62,spare:.82,strike:.9,double:.95,turkey:1,victory:1}},
 fx:{release:.75,roll:.7,crash:1,knock:.55,topple:.5,sweep:.42,reset:.38},
 crowd:{cheer:.62,bigCheer:.8,applause:.55,ooh:.4,victory:1.3,alley:.16},
 // The loop steps back while the ball is on the lane, further at the pins.
 duck:{roll:.42,impact:.3,result:.55}};
// Loop lengths in bars; stingers list the bar after which a following loop may start.
const MUSIC={lounge:{bars:8,loop:true},final:{bars:4,loop:true},start:{bars:2},turn:{bars:1},count:{bars:1},miss:{bars:1},
 nice:{bars:1},spare:{bars:2},strike:{bars:2},double:{bars:2},turkey:{bars:4},victory:{bars:4}};
const TAKES={'sfx:release':2,'sfx:crash':3,'sfx:knock':6,'sfx:topple':6,'crowd:cheer':5,'crowd:applause':3,'crowd:ooh':2};
const SINGLE=['sfx:roll-lane','sfx:roll-body','sfx:sweep','sfx:reset','crowd:victory','crowd:alley'];
const HOST=['strike','spare','ready','congratulations','new-high-score'];
// Pin count: a major scale climbing from the cue's G, one step per pin.
export const COUNT_STEPS=[0,2,4,5,7,9,11,12,14,16];
export function bowlingAssetList(){
 const list=[];
 for(const k of Object.keys(MUSIC))list.push(['music:'+k,`bowling/lounge/${k}.ogg`]);
 for(const [k,n] of Object.entries(TAKES)){const [dir,name]=k.split(':');for(let i=1;i<=n;i++)list.push([`${k}:${i}`,`bowling/${dir}/${name}-${i}.ogg`])}
 for(const k of SINGLE){const [dir,name]=k.split(':');list.push([k,`bowling/${dir}/${name}.ogg`])}
 for(const k of HOST)list.push(['host:'+k,`bowling/host/${k}.ogg`]);
 return list;
}
// Load order: what the first throw needs first.
const PRIORITY=['music:lounge','music:start','sfx:roll-lane','sfx:release:1','sfx:crash:1','sfx:knock:1','sfx:topple:1','crowd:alley','sfx:roll-body','music:count','crowd:cheer:1'];

export function createBowlingDirector({ctx,musicOut,fxOut,crowdOut,voiceOut,decode,random=Math.random,log=()=>{},onAvailable=()=>{},timer={set:(f,ms)=>setTimeout(f,ms),clear:id=>clearTimeout(id)}}){
 const cfg=BOWLING,buffers=new Map(),failed=new Set(),timers=new Set(),sources=new Set(),last=new Map();
 let loop=null,want=null,bed=null,roll=null,generation=0,lastHost=-99,lastKnock=-99,lastIntro=-99,knocks=0,firstImpact=false;
 const bar=()=>240/cfg.bpm,ready=()=>buffers.has('music:lounge')&&(buffers.has('music:start')||failed.has('music:start'));
 const loopGain=ctx.createGain(),stingGain=ctx.createGain(),fxGain=ctx.createGain(),crowdGain=ctx.createGain(),hostGain=ctx.createGain();
 const trim=ctx.createGain();trim.gain.value=cfg.music.loop;trim.connect(musicOut);loopGain.connect(trim);stingGain.connect(musicOut);
 fxGain.connect(fxOut);crowdGain.connect(crowdOut);hostGain.connect(voiceOut);
 const now=()=>ctx.currentTime;
 function hold(param,t){if(param.cancelAndHoldAtTime)param.cancelAndHoldAtTime(t);else{const v=param.value;param.cancelScheduledValues(t);param.setValueAtTime(v,t)}}
 function ramp(param,v,t,tau){hold(param,t);param.setTargetAtTime(Math.max(v,0),t,tau)}
 function later(seconds,fn){const id=timer.set(()=>{timers.delete(id);fn()},Math.max(0,seconds*1000));timers.add(id);return id}
 function clearLater(){for(const id of timers)timer.clear(id);timers.clear()}
 function play(key,out,{at=now(),gain=1,rate=1,loopTo=null}={}){
  const b=buffers.get(key);if(!b)return null;
  const s=ctx.createBufferSource(),g=ctx.createGain();s.buffer=b;s.playbackRate.value=rate;g.gain.value=gain;
  if(loopTo){s.loop=true;s.loopStart=0;s.loopEnd=Math.min(loopTo,b.duration)}
  s.connect(g);g.connect(out);s.start(Math.max(at,now()));sources.add(s);
  s.onended=()=>{sources.delete(s);try{s.disconnect();g.disconnect()}catch{}};
  return {source:s,gain:g,start:Math.max(at,now()),key};
 }
 // Takes are chosen at random and never repeat back to back.
 function pick(kind,prefer=null){
  const n=TAKES[kind],prev=last.get(kind);let i=prefer??1+Math.floor(random()*n);
  if(n>1&&i===prev)i=i%n+1;last.set(kind,i);return `${kind}:${i}`;
 }
 function stopNode(node,t=now(),fade=.06){if(!node)return;try{hold(node.gain.gain,t);node.gain.gain.linearRampToValueAtTime(0,t+fade);node.source.stop(t+fade+.02)}catch{}}
 // Loops change on the next downbeat so the groove never stumbles.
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
 function stinger(name,at=now(),scale=1,rate=1){
  const n=play('music:'+name,stingGain,{at,gain:(cfg.music.stinger[name]??.8)*scale,rate});if(n&&name!=='count')log('stinger '+name);return n;
 }
 function fx(key,gain,at=now(),rate=1){return play(key,fxGain,{at,gain,rate})}
 function crowd(key,gain,at=now(),rate=1){const n=play(key,crowdGain,{at,gain,rate});if(n)log('crowd '+key.replace('crowd:',''));return n}
 function host(line,at=now()){
  if(at-lastHost<1.2)return null;
  const n=play('host:'+line,hostGain,{at,gain:1});if(!n)return null;lastHost=at;
  const d=buffers.get('host:'+line).duration;
  ramp(crowdGain.gain,.45,at,.05);ramp(crowdGain.gain,1,at+d,.3);
  ramp(stingGain.gain,.6,at,.05);ramp(stingGain.gain,1,at+d,.3);
  log('host: '+line);return n;
 }
 function alley(level,tau=.8){
  if(!bed&&level>0&&buffers.has('crowd:alley'))bed=play('crowd:alley',crowdGain,{gain:0,loopTo:buffers.get('crowd:alley').duration});
  if(bed)ramp(bed.gain.gain,level,now(),tau);
 }
 function duck(level,tau=.25,at=now()){ramp(loopGain.gain,level,at,tau)}
 // --- The ball on the lane: two real roll loops through a low-pass that closes in the gutter.
 function startRoll(){
  stopRoll(0);if(!buffers.has('sfx:roll-lane'))return;
  const filter=ctx.createBiquadFilter(),out=ctx.createGain();filter.type='lowpass';filter.frequency.value=5200;filter.Q.value=.5;
  out.gain.value=0;filter.connect(out);out.connect(fxGain);
  const lane=play('sfx:roll-lane',filter,{gain:1,loopTo:buffers.get('sfx:roll-lane').duration}),
   body=buffers.has('sfx:roll-body')?play('sfx:roll-body',filter,{gain:.7,loopTo:buffers.get('sfx:roll-body').duration}):null;
  roll={lane,body,filter,out,gutter:false};
 }
 function updateRoll({speed=0,gutter=false}){
  if(!roll)return;const t=now(),s=clamp(speed/9,0,1);
  // Louder and slightly brighter with speed; hollow and dark in the gutter.
  ramp(roll.out.gain,cfg.fx.roll*(s>.02?.35+.65*s:0)*(gutter?.75:1),t,.06);
  ramp(roll.filter.frequency,gutter?650:1800+3400*s,t,gutter?.08:.15);
  for(const n of [roll.lane,roll.body])if(n)n.source.playbackRate.setTargetAtTime(.86+.24*s,t,.1);
  roll.gutter=gutter;
 }
 function stopRoll(fade=.35){
  if(!roll)return;const r=roll;roll=null;const t=now();
  ramp(r.out.gain,0,t,fade/3);
  for(const n of [r.lane,r.body])if(n)try{n.source.stop(t+fade+.05)}catch{}
  later(fade+.2,()=>{try{r.filter.disconnect();r.out.disconnect()}catch{}});
 }
 // --- The pins. The first contact with a full or nearly full rack is a real crash recording,
 // scaled by how hard the ball arrived; every later contact is a single knock or a pin
 // toppling onto the deck, scaled by the measured contact strength.
 function impact({strength=.6,ball=false,standing=10}){
  const t=now(),s=clamp(Number(strength)||0,0,1);
  if(!firstImpact&&ball){
   firstImpact=true;duck(cfg.duck.impact,.05);
   if(standing>=6&&s>.3){fx(pick('sfx:crash'),cfg.fx.crash*(.55+.45*s)*(standing>=9?1:.8),t,.97+random()*.06);if(roll)ramp(roll.out.gain,roll.out.gain.value*.35,t,.15);return}
   fx(pick('sfx:knock'),cfg.fx.knock*(.7+.5*s),t,.95+random()*.1);
   later(.05+random()*.06,()=>fx(pick('sfx:topple'),cfg.fx.topple*(.6+.4*s),now(),.96+random()*.08));return;
  }
  // Rate-limit secondary contacts so a big scatter stays a clatter, not a machine gun.
  if(t-lastKnock<.045||knocks>=14)return;lastKnock=t;knocks++;
  const g=(.25+.75*s)*(ball?1:.8);
  if(s>.18&&random()<.45)fx(pick('sfx:topple'),cfg.fx.topple*g,t,.94+random()*.12);
  else fx(pick('sfx:knock'),cfg.fx.knock*g,t,.92+random()*.16);
 }
 async function load(){
  const g=++generation,list=bowlingAssetList();
  list.sort((a,b)=>{const x=PRIORITY.indexOf(a[0]),y=PRIORITY.indexOf(b[0]);return (x<0?99:x)-(y<0?99:y)});
  let i=0;
  const worker=async()=>{while(i<list.length&&g===generation){const [key,file]=list[i++];if(buffers.has(key))continue;
   try{const b=await decode(file);if(g!==generation)return;buffers.set(key,b);
    // Available once a game can open properly: the count-in and the loop it leads into.
    if((key==='music:lounge'||key==='music:start')&&ready())onAvailable();
    if(key==='music:'+want&&!loop)setLoop(want,{fadeIn:1.2});
    if(key==='crowd:alley'&&want)alley(cfg.crowd.alley,1.2);
   }catch(e){failed.add(key);log(`${file} unavailable`)}}};
  await Promise.all([worker(),worker(),worker()]);
 }
 function result(d){
  const t=now(),pins=clamp(Math.round(Number(d.pins)||0),0,10),streak=Math.max(0,Number(d.streak)||0),little=d.mode==='little';
  stopRoll(.25);
  if(d.strike){
   const cue=streak>=3?'turkey':streak===2?'double':'strike',hit=t+.08+3*60/cfg.bpm;
   // Friends cheer straight away; the band climbs and lands its hit with the host's call.
   stinger(cue,t+.08);
   crowd(pick('crowd:cheer',little&&random()<.6?1+Math.floor(random()*2):null),(streak>=2?cfg.crowd.bigCheer:cfg.crowd.cheer),t+.05);
   if(streak>=3)crowd(pick('crowd:applause'),cfg.crowd.applause,t+1.2);
   later(hit-t+.05,()=>host('strike'));
   duck(.08,.04,t);duck(1,.5,t+MUSIC[cue].bars*bar()+.2);
   return MUSIC[cue].bars*bar();
  }
  if(d.spare){
   stinger('spare',t+.06);crowd(pick('crowd:applause'),cfg.crowd.applause,t+.05);crowd(pick('crowd:cheer'),cfg.crowd.cheer*.6,t+.25);
   later(.06+bar()+.05,()=>host('spare'));
   duck(.12,.04,t);duck(1,.5,t+2*bar()+.2);
   return 2*bar();
  }
  // Open frames: the pins are counted up the scale, one note per pin.
  for(let k=0;k<pins;k++)stinger('count',t+.15+k*.09,.75+.025*k,2**(COUNT_STEPS[k]/12));
  const after=t+.2+pins*.09;
  if(pins===0)stinger('miss',t+.1);
  else if(pins===9){crowd(pick('crowd:ooh'),cfg.crowd.ooh,t+.1);stinger('nice',after,.8)}
  else if(pins>=7||little&&pins>=3){stinger('nice',after,pins>=7?1:.75);crowd(pick('crowd:applause'),cfg.crowd.applause*(pins>=7?.8:.55),after)}
  duck(cfg.duck.result,.1,t);duck(1,.6,after+1.2);
  return after-t+1;
 }
 function event(kind,data={}){
  const d=data&&typeof data==='object'?data:{},t=now();
  switch(kind){
   case 'intro':{
    // The TV restarts the match when it delivers options just after the page loads: one count-in, not two.
    if(t-lastIntro<1.5)break;lastIntro=t;
    clearLater();stopRoll(.1);duck(1,.1);firstImpact=false;
    setLoop(null);const s=stinger('start',t+.03);want='lounge';
    const at=t+.03+MUSIC.start.bars*bar();
    if(s){later(at-t-.1,()=>setLoop('lounge',{at}));later(.03+bar()*1.05,()=>host('ready'))}else setLoop('lounge',{fadeIn:1.2});
    alley(cfg.crowd.alley,1.5);break}
   case 'aim':{
    // Back to the approach. The last frame changes the mood until someone finishes it.
    stopRoll(.2);firstImpact=false;knocks=0;duck(1,.4);
    setLoop(d.final?'final':'lounge');alley(cfg.crowd.alley,1);break}
   case 'turn':stinger('turn',t+.02);break;
   case 'release':{
    firstImpact=false;knocks=0;const p=clamp(Number(d.power)||.6,0,1);
    fx(pick('sfx:release'),cfg.fx.release*(.65+.35*p),t,.96+random()*.08);
    startRoll();updateRoll({speed:3+6*p});duck(cfg.duck.roll,.3);alley(cfg.crowd.alley*.7,.8);break}
   case 'roll':updateRoll(d);if(!(Number(d.speed)>.05))stopRoll(.3);break;
   case 'gutter':updateRoll({speed:roll?6:0,gutter:true});break;
   case 'impact':impact(d);break;
   case 'settle':stopRoll(.4);break;
   case 'result':return result(d);
   case 'sweep':fx('sfx:sweep',cfg.fx.sweep,t);break;
   case 'reset':fx('sfx:reset',cfg.fx.reset,t+.05);break;
   case 'victory':{
    clearLater();stopRoll(.1);
    const t1=t+.5;stopNode(loop,t,.1);loop=null;want=null;
    stinger('victory',t1);crowd('crowd:victory',cfg.crowd.victory,t1-.05);
    // After the fanfare's closing chord, over the ovation. A new best beats a plain "congratulations".
    later(t1-t+3*bar()+.35,()=>host(d.highScore?'new-high-score':'congratulations'));
    // The lounge drifts back in under the results screen.
    later(t1-t+MUSIC.victory.bars*bar()+1.5,()=>{want='lounge';setLoop('lounge',{fadeIn:3})});
    break}
   case 'stop':stop();break;
  }
  return 0;
 }
 function stop(){clearLater();stopRoll(.05);for(const s of sources)try{s.stop()}catch{};sources.clear();loop=null;bed=null;want=null;duck(1,.05)}
 return {
  game:'bowling',load,event,stop,
  get available(){return ready()},
  get loaded(){return buffers.size},get total(){return bowlingAssetList().length},get failed(){return [...failed]},
  get state(){return {loop:loop?.name||null,want,rolling:!!roll,gutter:!!roll?.gutter}},
  dispose(){stop();generation++;buffers.clear();for(const n of [loopGain,stingGain,fxGain,crowdGain,hostGain,trim])try{n.disconnect()}catch{}}
 };
}
