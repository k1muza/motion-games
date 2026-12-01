const $=id=>document.getElementById(id),frame=$('game');
const routes={tennis:'/games/tennis/index.html',fight:'/games/fight/index.html'},names={tennis:'Smash Tennis',fight:'Little Knights'};
let socket=null,sessionPin='',selected=null,ready=false,revision=-1,latest={type:'motion',tracked:false,calibrated:false,x:0,guard:false},last=0,retry=0,toast=0;
function deliver(p=latest){if(ready)frame.contentWindow?.postMessage({channel:'motion-games',packet:p},location.origin)}
function select(game,rev){if(!routes[game]||rev<revision)return;if(game===selected&&rev===revision)return;selected=game;revision=rev;ready=false;latest={type:'motion',tracked:false,calibrated:false,x:0,guard:false};frame.src=routes[game]+(new URLSearchParams(location.search).has('test')?'?test=1':'');$('gameName').textContent=names[game];$('gameName').hidden=false;clearTimeout(toast);toast=setTimeout(()=>$('gameName').hidden=true,2500)}
addEventListener('message',e=>{if(e.source!==frame.contentWindow||e.origin!==location.origin||e.data?.channel!=='motion-games'||e.data.type!=='ready'||e.data.game!==selected)return;ready=true;deliver()});
function connect(){
 const pin=$('pin').value.trim();if(!/^[0-9]{8}$/.test(pin)){$('status').textContent='Enter the 8-digit code';return}
 clearTimeout(retry);if(socket)socket.close();
 if(pin!==sessionPin){sessionPin=pin;selected=null;revision=-1;ready=false;last=0;latest={type:'motion',tracked:false,calibrated:false,x:0,guard:false};frame.src='about:blank'}
 sessionStorage.setItem('motion-games-pin',pin);
 const ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/stream?session='+encodeURIComponent(pin));socket=ws;let opened=false;
 $('status').textContent='Connecting…';
 ws.onopen=()=>{if(socket!==ws)return;opened=true;$('pair').hidden=true;ws.send(JSON.stringify({type:'ping',t:performance.now()}))};
 ws.onmessage=e=>{if(socket!==ws)return;let d;try{d=JSON.parse(e.data)}catch{return}
 if(d.type==='pong'){ws.send(JSON.stringify({type:'rtt',ms:Math.round(performance.now()-d.t)}));return}
 if(d.type==='game'){select(d.game,d.revision);return}
 if(d.type==='motion'&&d.game===selected&&d.revision===revision){last=performance.now();const {shot,...state}=d;latest=state;deliver(d)}
 };
 ws.onclose=()=>{if(socket!==ws)return;latest={...latest,tracked:false};deliver();$('pair').hidden=false;$('status').textContent='Disconnected · match paused';if(opened)retry=setTimeout(connect,1500)};
 ws.onerror=()=>{$('status').textContent='Connection failed · check code and Wi-Fi'};
}
$('connect').onclick=connect;$('pin').onkeydown=e=>{if(e.key==='Enter')connect()};
$('pin').value=sessionStorage.getItem('motion-games-pin')||'';if($('pin').value)connect();
setInterval(()=>{if(socket?.readyState===WebSocket.OPEN){socket.send(JSON.stringify({type:'ping',t:performance.now()}));if(performance.now()-last>700&&latest.tracked){latest={...latest,tracked:false};deliver()}}},400);
