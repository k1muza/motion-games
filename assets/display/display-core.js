// Game hosting shared by the TV display (shell.js) and the Windows desktop host (desktop/host.js):
// loads one game at a time into an iframe, forwards controller packets, re-delivers per-game options,
// plays shell-owned audio and relays telemetry. Transport (WebSocket, Cast, in-process) is supplied by the caller.
import {createGameAudio} from './audio.js';

export const routes={tennis:'/games/tennis/index.html',fight:'/games/fight/index.html',brawl:'/games/brawl/index.html',bowling:'/games/bowling/index.html',golf:'/games/golf/index.html'};
export const names={tennis:'Smash Tennis',fight:'Little Knights',brawl:'KayKit Brawl',bowling:'Sunset Strike',golf:'Adventure Golf'};
const idle=()=>({type:'motion',tracked:false,calibrated:false,x:0,guard:false});

/**
 * @param {object} o
 * @param {HTMLIFrameElement} o.frame
 * @param {(packet:object)=>void} o.send            Sends to the controller (phone or desktop app).
 * @param {boolean} [o.audioEnabled]
 * @param {(state:object)=>void} [o.onAudioChange]
 * @param {(status:string,hint:string)=>void} [o.onWait]  Nothing selected / disconnected.
 * @param {(game:string)=>void} [o.onSelect]       A game was shown.
 * @param {(game:string|null)=>void} [o.onReady]   The game finished loading.
 * @param {(data:object)=>void} [o.onTelemetry]
 * @param {boolean} [o.syncDeliver]                Dispatch packets to the same-origin game synchronously
 *   (desktop host: input reaches the game before its next animation frame) instead of postMessage.
 * @param {string|((game:string)=>string)} [o.query]          Extra query appended to game URLs (e.g. graphics quality).
 * @param {(kind:'over'|'reset',winner?:string)=>void} [o.onMatch]  A match ended (after its celebration) or a
 *   new one started, was restarted or the game changed: show or hide a play-again prompt.
 * @param {(shotId:number)=>boolean} [o.onSwing]   A new swing from either player. Return true to consume it
 *   (e.g. it restarts a finished match) instead of passing it to the game.
 * @param {(data:object)=>void} [o.onMirror]       A snapshot of the running match for a display that shows it
 *   from another player's point of view (the game posts these only when asked to through its options).
 */
export function createDisplay({frame,send,syncDeliver=false,audioEnabled=true,onAudioChange=()=>{},onWait=()=>{},onSelect=()=>{},onReady=()=>{},onTelemetry=null,query='',onMatch=()=>{},onSwing=null,onMirror=null}){
 // `view` (e.g. 'p2'): the game renders a match simulated elsewhere, from that player's end, fed by `mirror` packets.
 let selected=null,view=null,ready=false,revision=-1,latest=idle(),last=0,linked=false,hostSession=null,rtt=null,lastShot=null;
 // Both players of a same-camera duel (`p2`) stop being live together.
 const untracked=s=>({...s,tracked:false,...(s.p2?{p2:{...s.p2,tracked:false}}:{})});
 const options={};
 const audioPrefs={music:true,effects:true,muted:false};
 try{Object.assign(audioPrefs,JSON.parse(localStorage.getItem('motion-audio')||'{}'))}catch{}
 const audio=createGameAudio({enabled:audioEnabled,onChange:s=>{onAudioChange(s);if(ready)deliver({type:'audio-state',effects:s.effects,music:s.music,muted:s.muted,unlocked:s.state==='running'})}});
 function saveAudio(){try{const s=audio.status();localStorage.setItem('motion-audio',JSON.stringify({music:s.music,effects:s.effects,muted:s.muted}))}catch{}}
 audio.setMusic(audioPrefs.music);audio.setEffects(audioPrefs.effects);audio.setMuted(audioPrefs.muted);
 const unlockEmbedded=()=>{if(selected==='brawl'&&ready)try{frame.contentWindow.brawl?.unlockEmbeddedAudio()}catch{}};
 const activate=()=>{void audio.unlock();unlockEmbedded()};
 if(audioEnabled){
  addEventListener('pointerdown',activate);addEventListener('keydown',activate);
  document.addEventListener('visibilitychange',()=>audio.setActive(!document.hidden));
  addEventListener('pagehide',()=>audio.setActive(false));
  addEventListener('pageshow',()=>{audio.setActive(!document.hidden);activate()});
  activate();
 }
 function deliver(p=latest){
  if(!ready)return;const w=frame.contentWindow;if(!w)return;
  if(syncDeliver){try{w.dispatchEvent(new MessageEvent('message',{data:{channel:'motion-games',packet:p},origin:location.origin,source:window}));return}catch{}}
  w.postMessage({channel:'motion-games',packet:p},location.origin)}
 function deliverOptions(){if(ready&&options[selected])deliver({type:'options',options:options[selected]})}
 function unload(){selected=null;view=null;ready=false;latest=idle();lastShot=null;onMatch('reset');frame.src='about:blank';audio.setTheme('home')}
 // Same game on a new connection (e.g. the phone app restarted and its revision counter reset): adopt the
 // controller's revision without reloading, otherwise every later packet would be dropped as stale.
 // A null game means nothing is selected yet: show the waiting screen.
 function select(game,rev,nextView=null){
  if(rev<revision)return;
  if(game==null){revision=rev;if(selected)unload();onWait('Choose a game on your phone','The TV will start it automatically.');return}
  if(!routes[game])return;
  nextView=typeof nextView==='string'&&/^p[12]$/.test(nextView)?nextView:null;
  if(game===selected&&nextView===view){revision=rev;onSelect(game,false);return}
  onMatch('reset');selected=game;view=nextView;audio.setTheme(game);audio.effect('ui','select',.45);revision=rev;ready=false;latest=idle();
  const q=[typeof query==='function'?query(game):query,view?'view='+view:''].filter(Boolean).join('&');frame.src=routes[game]+(q?'?'+q:'');onSelect(game,true);
 }
 addEventListener('message',e=>{if(e.source!==frame.contentWindow||e.origin!==location.origin||e.data?.channel!=='motion-games'||e.data.game!==selected)return;
  if(e.data.type==='golf-state'&&selected==='golf'&&e.data.state&&typeof e.data.state==='object'){send({type:'golf-state',game:selected,revision,state:e.data.state});return}
  if(e.data.type==='bowling-state'&&selected==='bowling'&&e.data.state&&typeof e.data.state==='object'){send({type:'bowling-state',game:selected,revision,state:e.data.state});return}
  // Gameplay telemetry (e.g. how a swing was judged) goes back to the controller for diagnostics.
  if(e.data.type==='telemetry'){if(onTelemetry)onTelemetry(e.data.data);send({type:'telemetry',game:selected,data:e.data.data});return}
  if(e.data.type==='sound'){if(ready&&linked&&typeof e.data.kind==='string')audio.effect(selected,e.data.kind,Number(e.data.power));return}
  if(e.data.type==='tennis-cue'){if(ready&&linked&&selected==='tennis'&&typeof e.data.kind==='string')audio.cue('tennis',e.data.kind,e.data.data);return}
  if(e.data.type==='cue'){if(ready&&linked&&e.data.game===selected&&typeof e.data.kind==='string')audio.cue(selected,e.data.kind,e.data.data);return}
  if(e.data.type==='audio-effects'){audio.setEffects(e.data.enabled===true);saveAudio();return}
  if(e.data.type==='match-over'){if(ready)onMatch('over',typeof e.data.winner==='string'?e.data.winner:'');return}
  if(e.data.type==='match-reset'){onMatch('reset');return}
  if(e.data.type==='mirror'){if(onMirror&&e.data.data&&typeof e.data.data==='object')onMirror(e.data.data);return}
  if(e.data.type!=='ready')return;ready=true;deliverOptions();deliver();deliver({type:'audio-state',...audio.status(),unlocked:audio.status().state==='running'});onReady(selected)});
 function connected(){linked=true;audio.setTheme(selected||'home');revision=-1;rtt=null}
 // Keep the game theme through a reconnect; only unload() returns to the home music.
 function disconnected(opened=true){linked=false;latest=untracked(latest);deliver();
  onWait(opened?'Disconnected · match paused':'Waiting for your phone…',opened?'Reconnecting to your phone…':'Open Motion Games on your phone, on the same Wi-Fi.')}
 function packet(d){
  if(!d||typeof d!=='object')return;
  if(d.type==='pong'&&Number.isFinite(d.t)){rtt=Math.max(0,Math.round(performance.now()-d.t));send({type:'rtt',ms:rtt});return}
  if(d.type==='options'&&d.game&&d.options){options[d.game]=d.options;if(d.game===selected)deliverOptions();return}
  if(d.type==='game'){
   // A restarted controller has a new sequence space. Reload rather than reject its swings.
   if(typeof d.hostSession==='string'&&d.hostSession!==hostSession){hostSession=d.hostSession;revision=-1;unload();for(const key of Object.keys(options))delete options[key]}
   select(d.game,d.revision,d.view);return
  }
  if(d.type==='restart'){if(ready&&d.game===selected&&d.revision===revision){onMatch('reset');deliver({type:'restart'})}return}
  // Pause and resume are local to the display; games that support them freeze their simulation.
  if(d.type==='pause'){if(ready&&d.game===selected)deliver({type:'pause',paused:d.paused===true});return}
  if(d.type==='mirror'){if(ready&&view&&d.game===selected&&d.revision===revision)deliver(d);return}
  if(d.type==='motion'&&d.game===selected&&d.revision===revision){last=performance.now();const {shot,...state}=d;
   // The remembered state is re-delivered on game reload, so it must not carry either player's swing.
   if(state.p2&&typeof state.p2==='object'){const {shot:_,...p2}=state.p2;state.p2=p2}
   latest=state;
   const swung=shot||d.p2?.shot,shotId=swung?Math.max(Number(shot?.id)||0,Number(d.p2?.shot?.id)||0):null;
   if(swung&&shotId!==lastShot){lastShot=shotId;if(onSwing&&onSwing(shotId)){deliver(state);return}}
   deliver(swung?{...d,net:rtt==null?0:rtt/2}:d)}
 }
 // Input goes stale if the controller stops sending; the game then pauses rather than acting on old input.
 setInterval(()=>{if(linked&&performance.now()-last>700&&(latest.tracked||latest.p2?.tracked)){latest=untracked(latest);deliver()}},400);
 return {
  audio,saveAudio,activate,packet,connected,disconnected,deliver,
  get selected(){return selected},get view(){return view},get ready(){return ready},get linked(){return linked},get revision(){return revision},
  frameWindow:()=>frame.contentWindow,
 };
}
