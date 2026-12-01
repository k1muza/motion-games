const $=id=>document.getElementById(id),frame=$('game');
const routes={tennis:'/games/tennis/index.html',fight:'/games/fight/index.html'},names={tennis:'Smash Tennis',fight:'Little Knights'};
const idle=()=>({type:'motion',tracked:false,calibrated:false,x:0,guard:false});
let socket=null,selected=null,ready=false,revision=-1,latest=idle(),last=0,retry=0,toast=0,rtt=null;
// Per-game options chosen on the phone (e.g. tennis play style). Re-sent to the game whenever it (re)loads.
const options={};
// No pairing code: the TV connects to the phone that served this page and waits until a game is chosen there.
function wait(status,hint){$('status').textContent=status;$('hint').textContent=hint;$('wait').hidden=false}
function deliver(p=latest){if(ready)frame.contentWindow?.postMessage({channel:'motion-games',packet:p},location.origin)}
function deliverOptions(){if(ready&&options[selected])deliver({type:'options',options:options[selected]})}
function unload(){selected=null;ready=false;latest=idle();frame.src='about:blank'}
// Same game on a new connection (e.g. the phone app restarted and its revision counter reset): adopt the
// phone's revision without reloading, otherwise every later packet would be dropped as stale.
// A null game means nothing is selected on the phone yet: show the waiting screen.
function select(game,rev){
 if(rev<revision)return;
 if(game==null){revision=rev;if(selected)unload();wait('Choose a game on your phone','The TV will start it automatically.');return}
 if(!routes[game])return;
 $('wait').hidden=true;
 if(game===selected){revision=rev;return}
 selected=game;revision=rev;ready=false;latest=idle();frame.src=routes[game]+(new URLSearchParams(location.search).has('test')?'?test=1':'');$('gameName').textContent=names[game];$('gameName').hidden=false;clearTimeout(toast);toast=setTimeout(()=>$('gameName').hidden=true,2500)}
addEventListener('message',e=>{if(e.source!==frame.contentWindow||e.origin!==location.origin||e.data?.channel!=='motion-games'||e.data.game!==selected)return;
 // Gameplay telemetry (e.g. how a swing was judged) goes back to the phone for on-device diagnostics.
 if(e.data.type==='telemetry'){if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify({type:'telemetry',game:selected,data:e.data.data}));return}
 if(e.data.type!=='ready')return;ready=true;deliverOptions();deliver()});
function connect(){
 clearTimeout(retry);if(socket)socket.close();
 const ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/stream');socket=ws;let opened=false;
 ws.onopen=()=>{if(socket!==ws)return;opened=true;revision=-1;ws.send(JSON.stringify({type:'ping',t:performance.now()}))};
 ws.onmessage=e=>{if(socket!==ws)return;let d;try{d=JSON.parse(e.data)}catch{return}
 if(d.type==='pong'){rtt=Math.round(performance.now()-d.t);ws.send(JSON.stringify({type:'rtt',ms:rtt}));return}
 if(d.type==='options'&&d.game&&d.options){options[d.game]=d.options;if(d.game===selected)deliverOptions();return}
 if(d.type==='game'){select(d.game,d.revision);return}
 if(d.type==='restart'){if(ready&&d.game===selected&&d.revision===revision)frame.contentWindow?.postMessage({channel:'motion-games',packet:{type:'restart'}},location.origin);return}
 if(d.type==='motion'&&d.game===selected&&d.revision===revision){last=performance.now();const {shot,...state}=d;latest=state;deliver(shot?{...d,net:rtt==null?0:rtt/2}:d)}
 };
 // Retry forever: the phone app may be closed, restarting, or briefly off Wi-Fi.
 ws.onclose=()=>{if(socket!==ws)return;latest={...latest,tracked:false};deliver();
  if(opened)wait('Disconnected · match paused','Reconnecting to your phone…');
  else wait('Waiting for your phone…','Open Motion Games on your phone, on the same Wi-Fi.');
  retry=setTimeout(connect,opened?1500:3000)};
}
connect();
setInterval(()=>{if(socket?.readyState===WebSocket.OPEN){socket.send(JSON.stringify({type:'ping',t:performance.now()}));if(performance.now()-last>700&&latest.tracked){latest={...latest,tracked:false};deliver()}}},400);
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
