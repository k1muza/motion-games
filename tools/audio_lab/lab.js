import {renderEffect} from '../../assets/display/audio.js';

const $=id=>document.getElementById(id);
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const hz=n=>440*2**((n-69)/12);
const asset={
 hit:'../../assets/display/sounds/tennis-hit.wav',bounce:'../../assets/display/sounds/tennis-bounce-1.ogg',
 point:'../../assets/display/sounds/tennis-point.ogg',great:'../../assets/display/sounds/tennis-great.ogg',currentLoop:'../../assets/display/sounds/music-tennis.ogg',
 win:'../../assets/display/sounds/tennis-win.ogg',miss:'../../assets/display/sounds/tennis-miss.ogg',
 cheers:'./assets/cheers.ogg',applause:'./assets/applause.ogg'
};
for(const speaker of ['female','male'])for(const phrase of ['ready','go','hurry_up','congratulations','you_win','you_lose','final_round'])asset[`${speaker}-${phrase}`]=`./assets/voices/${speaker}-${phrase}.ogg`;

let ctx,buses={},buffers=new Map(),profile='arcade',speaker='female',sequence=[],timers=[],musicTimer=null,musicSource=null,beat=0,nextBeat=0,playing=false,voiceSource=null,voiceUntil=0,lastVoice='',lastVoiceAt=0,lastCrowd=0,scores=[5,5],energy=0;
const sliders=['music','effects','crowd','voice'];
function log(s){const line=document.createElement('div');line.textContent=`${new Date().toLocaleTimeString()}  ${s}`;$('log').prepend(line);while($('log').children.length>45)$('log').lastChild.remove()}
function status(s){$('status').textContent=s}
function show(s,burst=false){$('call').textContent=s;$('call').classList.remove('pop');void $('call').offsetWidth;$('call').classList.add('pop');if(burst){$('score').classList.remove('flash');void $('score').offsetWidth;$('score').classList.add('flash')}}
function score(){ $('p1').textContent=scores[0];$('p2').textContent=scores[1] }
function setEnergy(v){energy=clamp(v,0,1);$('energy').style.width=(8+energy*92)+'%'}
function confetti(){if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;const root=$('confetti');for(let i=0;i<42;i++){const p=document.createElement('i');p.className='piece';p.style.left=(Math.random()*100)+'%';p.style.background=['#ffe47d','#81f0d1','#ff896f','#fff'][i%4];p.style.animationDelay=(Math.random()*.55)+'s';p.style.setProperty('--dx',((Math.random()-.5)*200)+'px');root.append(p);setTimeout(()=>p.remove(),2300)}}
function volume(){for(const id of sliders){$(id+'Value').textContent=$(id).value;if(buses[id])buses[id].gain.setTargetAtTime(Number($(id).value)/100,ctx.currentTime,.04)}}
function build(){ctx=new (window.AudioContext||window.webkitAudioContext)();const master=ctx.createGain(),limit=ctx.createDynamicsCompressor();limit.threshold.value=-11;limit.knee.value=16;limit.ratio.value=4;limit.attack.value=.005;limit.release.value=.2;master.gain.value=.7;master.connect(limit);limit.connect(ctx.destination);for(const id of sliders){buses[id]=ctx.createGain();buses[id].connect(master)}volume()}
async function unlock(){try{if(!ctx)build();await ctx.resume();status(`Audio ${ctx.state} · ${buffers.size}/${Object.keys(asset).length} clips decoded`);if(!buffers.size)await loadAssets();return ctx.state==='running'}catch(e){status('Audio unavailable: '+e.message);return false}}
async function loadAssets(){const entries=await Promise.all(Object.entries(asset).map(async([name,url])=>{try{const r=await fetch(url);if(!r.ok)throw Error(r.status);return [name,await ctx.decodeAudioData(await r.arrayBuffer())]}catch(e){log(`${name} unavailable: ${e.message}`);return null}}));for(const entry of entries)if(entry)buffers.set(...entry);status(`Audio ready · ${buffers.size}/${Object.keys(asset).length} clips decoded`)}
function sample(name,bus='effects',gain=.5,rate=1,at=ctx.currentTime){const b=buffers.get(name);if(!b||ctx.state!=='running')return null;const s=ctx.createBufferSource(),g=ctx.createGain();s.buffer=b;s.playbackRate.value=rate;g.gain.value=gain;s.connect(g);g.connect(buses[bus]);s.start(Math.max(ctx.currentTime,at));s.onended=()=>{s.disconnect();g.disconnect()};return s}
function tone(n,at,duration,amp,bus='music',shape='triangle'){if(!ctx||ctx.state!=='running')return;const o=ctx.createOscillator(),g=ctx.createGain();o.type=shape;o.frequency.value=hz(n);g.gain.setValueAtTime(.0001,at);g.gain.exponentialRampToValueAtTime(amp,at+.012);g.gain.exponentialRampToValueAtTime(.0001,at+duration);o.connect(g);g.connect(buses[bus]);o.start(at);o.stop(at+duration+.02);o.onended=()=>{o.disconnect();g.disconnect()}}
function noise(name,at,amp,bus='music'){const pcm=renderEffect(name,24000,beat%3),b=ctx.createBuffer(1,pcm.length,24000);b.copyToChannel(pcm,0);const s=ctx.createBufferSource(),g=ctx.createGain();s.buffer=b;g.gain.value=amp;s.connect(g);g.connect(buses[bus]);s.start(at);s.onended=()=>{s.disconnect();g.disconnect()}}
function accent(kind){const now=ctx.currentTime+.015,fast=profile==='arcade',notes=kind==='victory'?[60,64,67,72,76,79,84]:kind==='great'?[72,76,79,84]:kind==='point'?[72,76,79]:[57,52];const gap=kind==='victory'?.12:.105;for(let i=0;i<notes.length;i++){tone(notes[i],now+i*gap,kind==='victory'?.5:.24,fast?.13:.09,'effects',fast?'sawtooth':'triangle');if(i===0||i===notes.length-1)tone(notes[i]-12,now+i*gap,.3,.06,'effects','sine')}}
function duck(v=1,d=.25){if(!$('adaptive').checked)return;const g=buses.music.gain,t=ctx.currentTime;g.cancelScheduledValues(t);g.setTargetAtTime(Number($('music').value)/100*v,t,.04);g.setTargetAtTime(Number($('music').value)/100,t+d,.25)}
function voice(line,force=false){if(speaker==='off'||!ctx)return;const now=ctx.currentTime;if(!force&&(now<voiceUntil+.35||line===lastVoice&&now-lastVoiceAt<18))return;const s=sample(`${speaker}-${line}`,'voice',.72);if(!s)return;if(voiceSource&&force)try{voiceSource.stop()}catch{}voiceSource=s;voiceUntil=now+s.buffer.duration;lastVoice=line;lastVoiceAt=now;duck(.35,s.buffer.duration+.25);log(`Host: ${line.replaceAll('_',' ')}`)}
function crowd(kind){if(ctx.currentTime-lastCrowd<.6&&kind!=='victory')return;lastCrowd=ctx.currentTime;sample(kind==='victory'?'applause':'cheers','crowd',kind==='victory'?.72:kind==='great'?.5:.28,.96+Math.random()*.09)}
const bars={arcade:{bpm:116,roots:[48,48,53,55,48,50,53,55],lead:[72,76,79,76,74,72,67,0],note:'Syncopated bass, mallet lead, brass accents, and active crowd rewards.'},courtside:{bpm:102,roots:[45,48,41,43,45,48,41,43],lead:[69,0,72,0,76,0,72,0],note:'Sparse warm keys and hand percussion; match point leaves the rally exposed.'},legacy:{note:'The existing CC0 beach-sports loop, here as a baseline for direct comparison.'}};
function musicTick(){if(!playing||!ctx||ctx.state!=='running')return;const p=bars[profile],duration=60/p.bpm/2;while(nextBeat<ctx.currentTime+.13){const k=beat%8,bar=Math.floor(beat/8)%8,root=p.roots[bar],live=energy>.85;if(!live||profile==='arcade'){if(k===0||k===4){tone(root,nextBeat,duration*1.6,profile==='arcade'?.1:.07,'music');tone(root+12,nextBeat,duration*.7,.035,'music','sine')}if(profile==='arcade'&&[3,6].includes(k))tone(root+7,nextBeat,duration*.65,.06,'music');if(profile==='arcade'&&p.lead[k]&&!live)tone(p.lead[k],nextBeat,duration*.78,.07,'music','triangle');if(profile==='courtside'&&k===0)tone(root+19,nextBeat,duration*3,.025,'music','sine');if(k%2===0)noise('music.hat',nextBeat,profile==='arcade'?.09:.04)}nextBeat+=duration;beat++}}
function startMusic(){if(playing)return;playing=true;if(profile==='legacy'){const b=buffers.get('currentLoop');if(!b)return;musicSource=ctx.createBufferSource();musicSource.buffer=b;musicSource.loop=true;musicSource.connect(buses.music);musicSource.start();return}beat=0;nextBeat=ctx.currentTime+.04;musicTick();musicTimer=setInterval(musicTick,45)}
function stopMusic(){playing=false;if(musicTimer)clearInterval(musicTimer);musicTimer=null;if(musicSource){try{musicSource.stop()}catch{}musicSource.disconnect();musicSource=null}}
function clearSequence(){timers.forEach(clearTimeout);timers=[];sequence=[];stopMusic();setEnergy(0);status(ctx?.state==='running'?'Audio ready · sequence stopped':'Audio locked')}
function event(kind){if(!ctx||ctx.state!=='running')return;log(kind);switch(kind){
case'intro':show('Welcome to Smash Tennis!');voice('ready');startMusic();break;
case'serve':show('Serve in play');sample('hit','effects',.67);setEnergy(.18);break;
case'hit':sample('hit','effects',.7,.98+Math.random()*.04);setEnergy(Math.min(.78,energy+.08));break;
case'return':show('What a return!');sample('hit','effects',.72);setEnergy(.68);crowd('point');break;
case'long':show('The rally keeps going!');sample('hit','effects',.65);setEnergy(.77);break;
case'point':scores[0]++;score();show('Point!',true);sample('point','effects',.36);accent('point');crowd('point');duck(.58,.6);setEnergy(.25);break;
case'great':scores[1]++;score();show('Incredible rally!',true);sample('great','effects',.3);accent('great');crowd('great');duck(.48,.85);setEnergy(.65);break;
case'matchpoint':show('MATCH POINT',true);setEnergy(.95);voice('final_round');duck(profile==='courtside'?.05:.27,3);break;
case'victory':scores[0]=7;score();show('PLAYER 1 WINS!',true);stopMusic();sample('win','effects',.35);accent('victory');crowd('victory');voice('you_win',true);setEnergy(1);confetti();break;
case'miss':show('So close!');sample('miss','effects',.35);accent('miss');setEnergy(.28);break;
}}
const arcs={arcade:[[0,'intro'],[2,'serve'],[2.8,'hit'],[3.7,'hit'],[4.5,'return'],[5.4,'hit'],[6.3,'hit'],[7.2,'great'],[10,'matchpoint'],[12,'serve'],[12.8,'hit'],[13.6,'hit'],[14.5,'long'],[15.4,'hit'],[16.3,'hit'],[17.2,'hit'],[18,'victory']],courtside:[[0,'intro'],[2,'serve'],[3,'hit'],[4,'hit'],[5,'return'],[6,'hit'],[7,'point'],[10,'matchpoint'],[13,'serve'],[14,'hit'],[15,'hit'],[16,'long'],[17,'hit'],[18,'hit'],[19,'hit'],[20,'victory']]};
async function playArc(name){if(!await unlock())return;clearSequence();profile=name;renderProfile();scores=[5,5];score();show('Match begins soon');status(`Playing ${name==='arcade'?'Sunlit Arcade':'Courtside Pulse'} match`);for(const [seconds,kind] of arcs[name])timers.push(setTimeout(()=>event(kind),seconds*1000));timers.push(setTimeout(()=>{stopMusic();status('Sequence finished · compare the other profile')},(arcs[name].at(-1)[0]+3)*1000))}
function renderProfile(){document.querySelectorAll('[data-profile]').forEach(b=>b.classList.toggle('active',b.dataset.profile===profile));$('profileNote').textContent=bars[profile].note}
function renderVoice(){document.querySelectorAll('[data-voice]').forEach(b=>b.classList.toggle('active',b.dataset.voice===speaker))}
$('unlock').onclick=unlock;$('arcade').onclick=()=>playArc('arcade');$('courtside').onclick=()=>playArc('courtside');$('stop').onclick=clearSequence;
document.querySelectorAll('[data-event]').forEach(b=>b.onclick=async()=>{if(await unlock())event(b.dataset.event)});
document.querySelectorAll('[data-profile]').forEach(b=>b.onclick=()=>{const wasPlaying=playing;stopMusic();profile=b.dataset.profile;renderProfile();if(wasPlaying)startMusic();log(`Profile: ${profile}`)});
document.querySelectorAll('[data-voice]').forEach(b=>b.onclick=()=>{speaker=b.dataset.voice;renderVoice();log(`Host: ${speaker}`)});
document.querySelectorAll('[data-line]').forEach(b=>b.onclick=async()=>{if(await unlock())voice(b.dataset.line,true)});
for(const id of sliders)$(id).oninput=volume;
renderProfile();renderVoice();score();
