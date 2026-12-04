import {createDisplay,names} from './display-core.js?v=bowling-tv-1';
import {createScreenWakeLock} from './wake-lock.js';
const $=id=>document.getElementById(id),frame=$('game');
let socket=null,retry=0,toast=0;
const castTransport=window.motionTransport;
const displayParams=new URLSearchParams(location.search),audioTest=displayParams.has('test');
function displayQuery(game){
 const q=new URLSearchParams();if(audioTest)q.set('test','1');
 if(game==='bowling'){
  if(displayParams.get('quality')!=='full')q.set('quality','tv');
  const shadows=displayParams.get('shadows');if(shadows==='full'||shadows==='contact')q.set('shadows',shadows);
  if(displayParams.get('perf')==='1')q.set('perf','1');
 }
 return q.toString();
}
function send(p){if(!display?.linked)return;if(castTransport)castTransport.send(p);else if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify(p))}
// No pairing code: the TV connects to the phone that served this page and waits until a game is chosen there.
function wait(status,hint){$('status').textContent=status;$('hint').textContent=hint;$('wait').hidden=false}
// Play-again popup. A game reports `match-over` once its celebration has played and `match-reset` when a new
// match starts. The button (TV remote / mouse), a swing from either player or the phone's Restart all restart.
const again=$('again');let againAt=0;
function showAgain(text){$('againWinner').textContent=text;again.hidden=false;againAt=performance.now();try{$('againBtn').focus({preventScroll:true})}catch{}}
function hideAgain(){again.hidden=true}
function playAgain(){if(again.hidden||!display.ready)return;hideAgain();gameAudio.effect('ui','select',.45);display.deliver({type:'restart'})}
$('againBtn').onclick=playAgain;
const display=createDisplay({frame,send,audioEnabled:!audioTest,query:displayQuery,onWait:wait,
 onMatch:(kind,winner)=>{if(kind==='over')showAgain(winner||'');else hideAgain()},
 // A new swing while the popup shows restarts the match. The short delay ignores a swing already on its way
 // when the popup opened; the swing itself is not passed on (it would serve in tennis).
 onSwing:()=>{if(!again.hidden&&performance.now()-againAt>800){playAgain();return true}return false},
 onAudioChange:s=>{
  // Deferred: this also runs while the display is being created. The host uses it to pick one audio renderer.
  queueMicrotask(()=>send({type:'audio',state:s.state,muted:s.muted}));
  const button=$('audioToggle'),music=$('musicToggle'),fx=$('effectsToggle');
  if(button){button.textContent=s.state==='unsupported'?'Audio unavailable':s.muted?'Unmute':s.state==='running'?'Mute':'Enable sound';button.disabled=s.state==='unsupported';button.setAttribute('aria-pressed',String(s.muted))}
  if(music){music.textContent=s.music?'Music on':'Music off';music.setAttribute('aria-pressed',String(s.music))}
  if(fx){fx.textContent=s.effects?'Effects on':'Effects off';fx.setAttribute('aria-pressed',String(s.effects))}
 },
 onSelect:(game,fresh)=>{$('wait').hidden=true;if(!fresh)return;$('gameName').textContent=names[game];$('gameName').hidden=false;clearTimeout(toast);toast=setTimeout(()=>$('gameName').hidden=true,2500)}});
const gameAudio=display.audio;
window.motionAudioUnlock=()=>gameAudio.unlock();
if(audioTest){$('audioControls').hidden=true}else{
 $('audioToggle').onclick=()=>{const s=gameAudio.status();if(s.state!=='running'){gameAudio.setMuted(false);display.activate()}else gameAudio.setMuted(!s.muted);display.saveAudio()};
 $('musicToggle').onclick=()=>{gameAudio.setMusic(!gameAudio.status().music);display.activate();display.saveAudio()};
 $('effectsToggle').onclick=()=>{gameAudio.setEffects(!gameAudio.status().effects);display.activate();display.saveAudio()};
}
const wakeLabels={active:'Screen wake lock active',inactive:'Screen wake lock inactive',pending:'Requesting screen wake lock…',insecure:'HTTP · use secure TV setup to keep screen awake',unsupported:'Wake lock not supported by this TV browser',denied:'Wake lock refused · check TV settings',released:'Wake lock released · retrying when visible'};
const wake=createScreenWakeLock({doc:document,nav:navigator,secure:window.isSecureContext===true,report:status=>{
 const label=$('wakeStatus');
 if(label){label.textContent=wakeLabels[status]||status;label.dataset.status=status}
 send({type:'wakeLock',status});
}});
if(castTransport&&$('wakeStatus'))$('wakeStatus').hidden=true;
function connected(){display.connected();send({type:'ping',t:performance.now()});{const s=display.audio.status();send({type:'audio',state:s.state,muted:s.muted})}if(!castTransport)wake.setEnabled(true)}
function disconnected(opened=true){wake.setEnabled(false);display.disconnected(opened)}
const packet=d=>display.packet(d);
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
if(!castTransport){setInterval(()=>{if(display.linked)void wake.retry()},5000);addEventListener('pagehide',()=>wake.setEnabled(false));addEventListener('pageshow',()=>{if(display.linked)wake.setEnabled(true)})}
setInterval(()=>{if(display.linked)send({type:'ping',t:performance.now()})},400);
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
