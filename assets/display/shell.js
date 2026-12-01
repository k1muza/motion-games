const $=id=>document.getElementById(id),frame=$('game');
const routes={tennis:'/games/tennis/index.html',fight:'/games/fight/index.html'},names={tennis:'Smash Tennis',fight:'Little Knights'};
let socket=null,sessionPin='',selected=null,ready=false,revision=-1,latest={type:'motion',tracked:false,calibrated:false,x:0,guard:false},last=0,retry=0,toast=0;
// localStorage keeps the pairing code after the browser closes, so the TV pairs once.
function savePin(pin){try{localStorage.setItem('motion-games-pin',pin)}catch{}}
function loadPin(){try{return localStorage.getItem('motion-games-pin')||sessionStorage.getItem('motion-games-pin')||''}catch{return ''}}
function deliver(p=latest){if(ready)frame.contentWindow?.postMessage({channel:'motion-games',packet:p},location.origin)}
// Same game on a new connection (e.g. the phone app restarted and its revision counter reset): adopt the
// phone's revision without reloading, otherwise every later packet would be dropped as stale.
function select(game,rev){if(!routes[game]||rev<revision)return;if(game===selected){revision=rev;return}selected=game;revision=rev;ready=false;latest={type:'motion',tracked:false,calibrated:false,x:0,guard:false};frame.src=routes[game]+(new URLSearchParams(location.search).has('test')?'?test=1':'');$('gameName').textContent=names[game];$('gameName').hidden=false;clearTimeout(toast);toast=setTimeout(()=>$('gameName').hidden=true,2500)}
addEventListener('message',e=>{if(e.source!==frame.contentWindow||e.origin!==location.origin||e.data?.channel!=='motion-games'||e.data.type!=='ready'||e.data.game!==selected)return;ready=true;deliver()});
function connect(){
 const pin=$('pin').value.trim();if(!/^[0-9]{8}$/.test(pin)){$('status').textContent='Enter the 8-digit code';return}
 clearTimeout(retry);if(socket)socket.close();
 if(pin!==sessionPin){sessionPin=pin;selected=null;revision=-1;ready=false;last=0;latest={type:'motion',tracked:false,calibrated:false,x:0,guard:false};frame.src='about:blank'}
 // A code that has connected before is retried until the phone app is back; a new code is saved only once it works.
 const known=pin===loadPin();
 const ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/stream?session='+encodeURIComponent(pin));socket=ws;let opened=false;
 $('status').textContent='Connecting…';
 ws.onopen=()=>{if(socket!==ws)return;opened=true;savePin(pin);revision=-1;$('pair').hidden=true;ws.send(JSON.stringify({type:'ping',t:performance.now()}))};
 ws.onmessage=e=>{if(socket!==ws)return;let d;try{d=JSON.parse(e.data)}catch{return}
 if(d.type==='pong'){ws.send(JSON.stringify({type:'rtt',ms:Math.round(performance.now()-d.t)}));return}
 if(d.type==='game'){select(d.game,d.revision);return}
 if(d.type==='restart'){if(ready&&d.game===selected&&d.revision===revision)frame.contentWindow?.postMessage({channel:'motion-games',packet:{type:'restart'}},location.origin);return}
 if(d.type==='motion'&&d.game===selected&&d.revision===revision){last=performance.now();const {shot,...state}=d;latest=state;deliver(d)}
 };
 ws.onclose=()=>{if(socket!==ws)return;latest={...latest,tracked:false};deliver();$('pair').hidden=false;
  if(opened||known){$('status').textContent=opened?'Disconnected · match paused · reconnecting…':'Waiting for the phone app… · enter a new code if it changed';retry=setTimeout(()=>{if($('pin').value.trim()===pin)connect()},opened?1500:3000)}
  else $('status').textContent='Connection failed · check code and Wi-Fi'};
}
$('connect').onclick=connect;$('pin').onkeydown=e=>{if(e.key==='Enter')connect()};
$('pin').value=loadPin();if($('pin').value)connect();
setInterval(()=>{if(socket?.readyState===WebSocket.OPEN){socket.send(JSON.stringify({type:'ping',t:performance.now()}));if(performance.now()-last>700&&latest.tracked){latest={...latest,tracked:false};deliver()}}},400);
