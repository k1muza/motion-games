// Smash Tennis Audio Lab. Uses the same createGameAudio + tennis director as the live game, so what
// is heard here is what the TV plays. Scripted matches feed it the same cue and effect calls.
import {createGameAudio} from '../../assets/display/audio.js';
import {TENNIS_DIRECTIONS} from '../../assets/display/tennis-audio.js';

const $=id=>document.getElementById(id);
const DIRS={...Object.fromEntries(Object.entries(TENNIS_DIRECTIONS).map(([k,v])=>[k,v.label])),legacy:'Before (previous game audio)'};
let audio=null,dir='beach',timers=[],scores=[0,0],running=null,statusTimer=null;
const sliders=['music','effects','crowd','voice'];

function log(s){const d=document.createElement('div');d.textContent=`${(performance.now()/1000).toFixed(1).padStart(6)}s  ${s}`;$('log').prepend(d);while($('log').children.length>80)$('log').lastChild.remove()}
function levels(){const v={};for(const k of sliders){v[k]=Number($(k).value)/100;$(k+'Value').textContent=$(k).value}audio?.setLevels(v)}
function showStatus(){
 if(!audio){$('status').textContent='Audio locked · press Enable audio';return}
 const s=audio.status(),t=s.tennis;
 $('status').textContent=`${DIRS[dir]} · ${s.state}`+(t?` · ${t.loaded}/${t.total} files · music: ${t.loop||'—'}`:' · legacy loop and jingles');
}
async function ensure(){
 if(!audio){audio=createGameAudio({tennisDirection:dir});audio.setTheme('tennis');levels()}
 const ok=await audio.unlock();clearInterval(statusTimer);statusTimer=setInterval(showStatus,250);showStatus();return ok;
}
async function setDirection(v){
 stop();audio?.dispose();audio=null;dir=v;renderDir();await ensure();log('Direction: '+DIRS[v]);
}
function renderDir(){document.querySelectorAll('[data-dir]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.dir===dir)))}
function score(i){
 $('s1').textContent=scores[0];$('s2').textContent=scores[1];
 if(i!==undefined){const el=$('s'+(i+1));el.classList.remove('pop');void el.offsetWidth;el.classList.add('pop')}
}
function cue(kind,data={}){audio?.cue('tennis',kind,data);log(`cue ${kind} ${Object.keys(data).length?JSON.stringify(data):''}`);
 if(kind==='point'||kind==='victory'){score(data.winner);$('call').textContent=kind==='victory'?(data.cpu&&data.mode==='solo'?'CPU wins — consolation':'Match won'):(data.rally>=6?`Exceptional rally (${data.rally} hits)`:`Point (${data.rally} hits)`)}
 if(kind==='point')$('board').classList.toggle('mp',data.matchPoint>0);
 if(kind==='victory'||kind==='intro')$('board').classList.remove('mp');
}
function fx(kind,power=.65){audio?.effect('tennis',kind,power)}
function stop(){timers.forEach(clearTimeout);timers=[];running=null;audio?.cue('tennis','stop');$('call').textContent='Stopped'}

// Builds a match as a list of [seconds, fn]. Contact timings mimic the game: ~0.95 s between hits.
function script({points,mode='solo',rematch=false,title,start=[0,0]}){
 const ev=[],at=(t,f)=>ev.push([t,f]);let t=0;const sc=[...start];
 at(t,()=>{scores=[...start];score();$('call').textContent=title;cue('intro',{rematch:false})});t+=3.2;
 for(const [winner,rally,end='miss'] of points){
  const server=(sc[0]+sc[1])%2;
  at(t,()=>{cue('serve',{first:sc[0]+sc[1]===0});fx('hit',.8)});
  let tt=t+.45;at(tt,()=>fx('bounce'));
  for(let h=1;h<rally;h++){
   tt+=.5;const hit=h;at(tt,()=>{fx('hit',.5+.4*((hit*37)%10)/10);if(hit===6||hit===10)cue('longRally',{rally:hit})});
   tt+=.45;at(tt,()=>fx('bounce'));
  }
  tt+=.5;
  const s=[...sc];s[winner]++;const mp=s.findIndex(v=>v===6),done=s[winner]>=7;
  at(tt,()=>{if(end==='net')fx('net');else fx('miss')});
  at(tt+.12,()=>{scores=[...s];if(done)cue('victory',{winner,cpu:mode==='solo'&&winner===1,mode,rally});else{fx('point');cue('point',{winner,rally,cpu:mode==='solo'&&winner===1,mode,matchPoint:mp+1})}});
  sc[winner]++;t=tt+(done?0:2.6);
  if(done)break;
 }
 if(rematch){t+=11;at(t,()=>{scores=[0,0];score();$('call').textContent='Rematch';cue('intro',{rematch:true})});t+=8;at(t,()=>{cue('serve',{first:true});fx('hit',.8)});t+=.5}
 at(t+12,()=>{running=null;$('call').textContent='Finished · compare with the other direction'});
 return ev;
}
const MATCHES={
 highlights:{title:'Highlights: ordinary, exceptional, match point, win',points:[[0,3],[1,2,'net'],[0,8],[0,4],[1,11],[0,2],[0,3],[0,2],[0,6]],pre:[4,4]},
 full:{title:'Full match to 7, then a rematch',points:[[0,3],[1,4],[0,2,'net'],[1,7],[0,3],[0,5],[1,2],[1,3,'net'],[0,9],[1,4],[0,3],[1,12],[0,4]],rematch:true},
 cpu:{title:'Solo match the CPU wins (consolation)',points:[[1,3],[0,6],[1,4],[1,2],[0,3],[1,5],[1,8],[0,2],[1,4],[1,3]]},
 versus:{title:'Two players: close finish',points:[[0,4],[1,5],[0,3],[1,6],[0,2],[1,3],[0,7],[1,4],[0,3],[1,10],[1,2],[0,5],[0,6]],mode:'local'}
};
async function play(name){
 if(!await ensure())return;stop();const m=MATCHES[name];running=name;
 // Highlights start at 4-4 so the arc reaches match point quickly.
 const ev=script({points:m.points,mode:m.mode||'solo',rematch:m.rematch,title:m.title,start:m.pre||[0,0]});
 for(const [t,f] of ev)timers.push(setTimeout(f,t*1000));
 log(`Playing ${m.title} with ${DIRS[dir]}`);
}
// Single moments, for repeated listening.
const MOMENTS={
 intro:()=>cue('intro',{rematch:false}),rematch:()=>cue('intro',{rematch:true}),serve:()=>{cue('serve');fx('hit',.8)},
 hit:()=>fx('hit',.7),nice:()=>fx('great'),miss:()=>fx('miss'),
 rally6:()=>cue('longRally',{rally:6}),rally10:()=>cue('longRally',{rally:10}),
 point:()=>cue('point',{winner:0,rally:3,cpu:false,mode:'solo',matchPoint:0}),
 cpuPoint:()=>cue('point',{winner:1,rally:3,cpu:true,mode:'solo',matchPoint:0}),
 great:()=>cue('point',{winner:0,rally:9,cpu:false,mode:'solo',matchPoint:0}),
 matchPoint:()=>cue('point',{winner:0,rally:3,cpu:false,mode:'solo',matchPoint:1}),
 victory:()=>cue('victory',{winner:0,cpu:false,mode:'solo'}),
 victoryLocal:()=>cue('victory',{winner:1,cpu:false,mode:'local'}),
 consolation:()=>cue('victory',{winner:1,cpu:true,mode:'solo'})
};

// Blind A/B: X and Y are the two new directions in a hidden random order; votes stay in this browser.
let blind=null;
function blindNew(){const flip=Math.random()<.5;blind={X:flip?'beach':'broadcast',Y:flip?'broadcast':'beach'};$('reveal').textContent='';$('blindState').textContent='New blind pair ready. Play X and Y with the same match, then vote.';}
async function blindPlay(side){if(!blind)blindNew();await setDirection(blind[side]);$('blindState').textContent=`Playing ${side}`;await play($('blindMatch').value)}
function votes(){try{return JSON.parse(localStorage.getItem('tennis-ab-votes')||'[]')}catch{return []}}
function vote(choice){
 if(!blind){$('blindState').textContent='Start a blind pair first.';return}
 const v=votes();v.push({at:new Date().toISOString(),match:$('blindMatch').value,question:$('blindQ').value,choice:choice==='none'?'none':blind[choice],note:$('blindNote').value.trim()});
 try{localStorage.setItem('tennis-ab-votes',JSON.stringify(v))}catch{}
 $('blindNote').value='';tally();blindNew();
}
function tally(){
 const v=votes(),t={};for(const x of v){const k=x.question;t[k]??={beach:0,broadcast:0,none:0};t[k][x.choice]++}
 $('tally').textContent=v.length?Object.entries(t).map(([q,c])=>`${q}: Beach Club ${c.beach} · Center Court Live ${c.broadcast} · no preference ${c.none}`).join('\n'):'No votes yet.';
}
function exportVotes(){const blob=new Blob([JSON.stringify(votes(),null,1)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='tennis-audio-votes.json';a.click();URL.revokeObjectURL(a.href)}

$('unlock').onclick=ensure;$('stop').onclick=stop;
document.querySelectorAll('[data-dir]').forEach(b=>b.onclick=()=>setDirection(b.dataset.dir));
document.querySelectorAll('[data-match]').forEach(b=>b.onclick=()=>play(b.dataset.match));
document.querySelectorAll('[data-moment]').forEach(b=>b.onclick=async()=>{if(await ensure())MOMENTS[b.dataset.moment]()});
for(const k of sliders)$(k).oninput=levels;
$('blindNew').onclick=blindNew;$('playX').onclick=()=>blindPlay('X');$('playY').onclick=()=>blindPlay('Y');
document.querySelectorAll('[data-vote]').forEach(b=>b.onclick=()=>vote(b.dataset.vote));
$('revealBtn').onclick=()=>{if(blind)$('reveal').textContent=`X = ${DIRS[blind.X]}, Y = ${DIRS[blind.Y]}`};
$('export').onclick=exportVotes;$('clearVotes').onclick=()=>{try{localStorage.removeItem('tennis-ab-votes')}catch{};tally()};
renderDir();score();tally();showStatus();
window.tennisLab={get audio(){return audio},play,stop,setDirection,MOMENTS};
