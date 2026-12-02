import {createGameAudio} from './audio.js';
import {createScreenWakeLock} from './wake-lock.js';
const $=id=>document.getElementById(id),frame=$('game');
const routes={tennis:'/games/tennis/index.html',fight:'/games/fight/index.html',brawl:'/games/brawl/index.html'},names={tennis:'Smash Tennis',fight:'Little Knights',brawl:'KayKit Brawl'};
const idle=()=>({type:'motion',tracked:false,calibrated:false,x:0,guard:false});
let socket=null,selected=null,ready=false,revision=-1,latest=idle(),last=0,retry=0,toast=0,rtt=null,hostSession=null,linked=false;
const castTransport=window.motionTransport;
const audioTest=new URLSearchParams(location.search).has('test');
const audioPrefs={music:true,effects:true,muted:false};
try{Object.assign(audioPrefs,JSON.parse(localStorage.getItem('motion-audio')||'{}'))}catch{}
const gameAudio=createGameAudio({enabled:!audioTest,onChange:s=>{
 const button=$('audioToggle'),music=$('musicToggle'),fx=$('effectsToggle');
 if(button){button.textContent=s.state==='unsupported'?'Audio unavailable':s.muted?'Unmute':s.state==='running'?'Mute':'Enable sound';button.disabled=s.state==='unsupported';button.setAttribute('aria-pressed',String(s.muted))}
 if(music){music.textContent=s.music?'Music on':'Music off';music.setAttribute('aria-pressed',String(s.music))}
 if(fx){fx.textContent=s.effects?'Effects on':'Effects off';fx.setAttribute('aria-pressed',String(s.effects))}
 if(ready)deliver({type:'audio-state',effects:s.effects,music:s.music,muted:s.muted,unlocked:s.state==='running'});
}});
function saveAudio(){try{const s=gameAudio.status();localStorage.setItem('motion-audio',JSON.stringify({music:s.music,effects:s.effects,muted:s.muted}))}catch{}}
gameAudio.setMusic(audioPrefs.music);gameAudio.setEffects(audioPrefs.effects);gameAudio.setMuted(audioPrefs.muted);
window.motionAudioUnlock=()=>gameAudio.unlock();
if(audioTest){$('audioControls').hidden=true}else{
 const activate=()=>{void gameAudio.unlock();if(selected==='brawl'&&ready)try{frame.contentWindow.brawl?.unlockEmbeddedAudio()}catch{}};
 $('audioToggle').onclick=()=>{const s=gameAudio.status();if(s.state!=='running'){gameAudio.setMuted(false);activate()}else gameAudio.setMuted(!s.muted);saveAudio()};
 $('musicToggle').onclick=()=>{gameAudio.setMusic(!gameAudio.status().music);activate();saveAudio()};
 $('effectsToggle').onclick=()=>{gameAudio.setEffects(!gameAudio.status().effects);activate();saveAudio()};
 addEventListener('pointerdown',activate);addEventListener('keydown',activate);
 document.addEventListener('visibilitychange',()=>gameAudio.setActive(!document.hidden));
 addEventListener('pagehide',()=>gameAudio.setActive(false));
 addEventListener('pageshow',()=>{gameAudio.setActive(!document.hidden);activate()});
 activate();
}
function send(p){if(!linked)return;if(castTransport)castTransport.send(p);else if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify(p))}
const wakeLabels={active:'Screen wake lock active',inactive:'Screen wake lock inactive',pending:'Requesting screen wake lock…',insecure:'HTTP · use secure TV setup to keep screen awake',unsupported:'Wake lock not supported by this TV browser',denied:'Wake lock refused · check TV settings',released:'Wake lock released · retrying when visible'};
const wake=createScreenWakeLock({doc:document,nav:navigator,secure:window.isSecureContext===true,report:status=>{
 const label=$('wakeStatus');
 if(label){label.textContent=wakeLabels[status]||status;label.dataset.status=status}
 send({type:'wakeLock',status});
}});
if(castTransport&&$('wakeStatus'))$('wakeStatus').hidden=true;
// Per-game options chosen on the phone (e.g. tennis play style). Re-sent to the game whenever it (re)loads.
const options={};
// No pairing code: the TV connects to the phone that served this page and waits until a game is chosen there.
function wait(status,hint){$('status').textContent=status;$('hint').textContent=hint;$('wait').hidden=false}
function deliver(p=latest){if(ready)frame.contentWindow?.postMessage({channel:'motion-games',packet:p},location.origin)}
function deliverOptions(){if(ready&&options[selected])deliver({type:'options',options:options[selected]})}
// Play-again popup. A game reports `match-over` once its celebration has played and `match-reset` when a new
// match starts. The button (TV remote / mouse), a swing from either player or the phone's Restart all restart.
const again=$('again');let againAt=0,lastShot=null;
function showAgain(text){$('againWinner').textContent=text;again.hidden=false;againAt=performance.now();try{$('againBtn').focus({preventScroll:true})}catch{}}
function hideAgain(){again.hidden=true}
function playAgain(){if(again.hidden||!ready)return;hideAgain();gameAudio.effect('ui','select',.45);deliver({type:'restart'})}
$('againBtn').onclick=playAgain;
function unload(){selected=null;ready=false;latest=idle();lastShot=null;hideAgain();frame.src='about:blank';gameAudio.setTheme('home')}
// Same game on a new connection (e.g. the phone app restarted and its revision counter reset): adopt the
// phone's revision without reloading, otherwise every later packet would be dropped as stale.
// A null game means nothing is selected on the phone yet: show the waiting screen.
function select(game,rev){
 if(rev<revision)return;
 if(game==null){revision=rev;if(selected)unload();wait('Choose a game on your phone','The TV will start it automatically.');return}
 if(!routes[game])return;
 $('wait').hidden=true;
 if(game===selected){revision=rev;return}
 hideAgain();selected=game;gameAudio.setTheme(game);gameAudio.effect('ui','select',.45);revision=rev;ready=false;latest=idle();frame.src=routes[game]+(new URLSearchParams(location.search).has('test')?'?test=1':'');$('gameName').textContent=names[game];$('gameName').hidden=false;clearTimeout(toast);toast=setTimeout(()=>$('gameName').hidden=true,2500)}
addEventListener('message',e=>{if(e.source!==frame.contentWindow||e.origin!==location.origin||e.data?.channel!=='motion-games'||e.data.game!==selected)return;
 // Gameplay telemetry (e.g. how a swing was judged) goes back to the phone for on-device diagnostics.
 if(e.data.type==='telemetry'){send({type:'telemetry',game:selected,data:e.data.data});return}
 if(e.data.type==='sound'){if(ready&&linked&&typeof e.data.kind==='string')gameAudio.effect(selected,e.data.kind,Number(e.data.power));return}
 if(e.data.type==='audio-effects'){gameAudio.setEffects(e.data.enabled===true);saveAudio();return}
 if(e.data.type==='match-over'){if(ready)showAgain(typeof e.data.winner==='string'?e.data.winner:'');return}
 if(e.data.type==='match-reset'){hideAgain();return}
 if(e.data.type!=='ready')return;ready=true;deliverOptions();deliver();deliver({type:'audio-state',...gameAudio.status(),unlocked:gameAudio.status().state==='running'})});
function connected(){linked=true;gameAudio.setTheme(selected||'home');revision=-1;rtt=null;send({type:'ping',t:performance.now()});if(!castTransport)wake.setEnabled(true)}
// Keep the game theme through a reconnect; only unload() returns to the home music.
function disconnected(opened=true){linked=false;wake.setEnabled(false);latest={...latest,tracked:false,...(latest.p2?{p2:{...latest.p2,tracked:false}}:{})};deliver();
 wait(opened?'Disconnected · match paused':'Waiting for your phone…',opened?'Reconnecting to your phone…':'Open Motion Games on your phone, on the same Wi-Fi.')}
function packet(d){
 if(!d||typeof d!=='object')return;
 if(d.type==='pong'&&Number.isFinite(d.t)){rtt=Math.max(0,Math.round(performance.now()-d.t));send({type:'rtt',ms:rtt});return}
 if(d.type==='options'&&d.game&&d.options){options[d.game]=d.options;if(d.game===selected)deliverOptions();return}
 if(d.type==='game'){
  // A restarted phone has a new sequence space. Reload rather than reject its swings.
  if(typeof d.hostSession==='string'&&d.hostSession!==hostSession){hostSession=d.hostSession;revision=-1;unload();for(const key of Object.keys(options))delete options[key]}
  select(d.game,d.revision);return
 }
 if(d.type==='restart'){if(ready&&d.game===selected&&d.revision===revision){hideAgain();deliver({type:'restart'})}return}
 if(d.type==='motion'&&d.game===selected&&d.revision===revision){last=performance.now();const {shot,...state}=d;
  // The remembered state is re-delivered on game reload, so it must not carry either player's swing.
  if(state.p2&&typeof state.p2==='object'){const {shot:_,...p2}=state.p2;state.p2=p2}
  latest=state;
  // A new swing while the play-again popup shows restarts the match. The short delay ignores a swing
  // already on its way when the popup opened; the swing itself is not passed on (it would serve in tennis).
  const swung=shot||d.p2?.shot,shotId=swung?Math.max(Number(shot?.id)||0,Number(d.p2?.shot?.id)||0):null;
  if(swung&&shotId!==lastShot){lastShot=shotId;if(!again.hidden&&performance.now()-againAt>800){playAgain();deliver(state);return}}
  deliver(swung?{...d,net:rtt==null?0:rtt/2}:d)}
}
function connect(){
 clearTimeout(retry);if(socket)socket.close();
 const endpoint=new URL('/stream',location.href);endpoint.protocol=location.protocol==='https:'?'wss:':'ws:';
 const dash=new URLSearchParams(location.search).get('dash');if(dash)endpoint.searchParams.set('dash',dash);
 const ws=new WebSocket(endpoint.href);socket=ws;let opened=false;
 ws.onopen=()=>{if(socket!==ws)return;opened=true;connected()};
 ws.onmessage=e=>{if(socket!==ws)return;try{packet(JSON.parse(e.data))}catch{}};
 ws.onclose=()=>{if(socket!==ws)return;disconnected(opened);retry=setTimeout(connect,opened?1500:3000)};
}
if(castTransport){castTransport.start({connected,disconnected,packet});}
else connect();
// Throttled reacquisition after an OS release or temporary request denial.
if(!castTransport){setInterval(()=>{if(linked)void wake.retry()},5000);addEventListener('pagehide',()=>wake.setEnabled(false));addEventListener('pageshow',()=>{if(linked)wake.setEnabled(true)})}
setInterval(()=>{if(linked){send({type:'ping',t:performance.now()});if(performance.now()-last>700&&(latest.tracked||latest.p2?.tracked)){latest={...latest,tracked:false,...(latest.p2?{p2:{...latest.p2,tracked:false}}:{})};deliver()}}},400);
// Waiting-screen menu: How to Play overlay and a full-screen toggle (TV browsers often start windowed).
const howto=$('howto');
function openHowto(){howto.hidden=false;$('howtoClose').focus()}
function closeHowto(){howto.hidden=true;$('howtoBtn').focus()}
$('howtoBtn').onclick=openHowto;$('howtoClose').onclick=closeHowto;
howto.onclick=e=>{if(e.target===howto)closeHowto()};
addEventListener('keydown',e=>{if(!howto.hidden&&(e.key==='Escape'||e.key==='GoBack'||e.key==='BrowserBack')){e.preventDefault();closeHowto()}});
const root=document.documentElement,fsBtn=$('fullscreenBtn');
if(!(root.requestFullscreen||root.webkitRequestFullscreen))fsBtn.hidden=true;
const isFull=()=>!!(document.fullscreenElement||document.webkitFullscreenElement);
fsBtn.onclick=()=>{if(isFull())(document.exitFullscreen||document.webkitExitFullscreen).call(document);else (root.requestFullscreen||root.webkitRequestFullscreen).call(root)?.catch?.(()=>{})};
const fsLabel=()=>{$('fullscreenLabel').textContent=isFull()?'Exit Full Screen':'Full Screen'};
document.addEventListener('fullscreenchange',fsLabel);document.addEventListener('webkitfullscreenchange',fsLabel);
