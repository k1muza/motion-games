import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../assets/display/audio.js',import.meta.url),'utf8');
const {renderEffect,effectNames,musicStep,createGameAudio}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
test('all sounds contain bounded nonzero PCM and clean start/end',()=>{
 for(const name of effectNames){
  const pcm=renderEffect(name);
  assert.ok(pcm.length>1000,name);
  assert.equal(pcm[0],0,name);
  assert.ok(Math.abs(pcm.at(-1))<.01,name);
  let sum=0,peak=0;
  for(const v of pcm){assert.ok(Number.isFinite(v),name);sum+=v*v;peak=Math.max(peak,Math.abs(v))}
  assert.ok(peak>.025&&peak<=.921,name);
  assert.ok(Math.sqrt(sum/pcm.length)>.005,name);
 }
 assert.equal(renderEffect('unknown'),null);
});
test('contact and shield effects differ; variants are reproducible',()=>{
 const a=renderEffect('fight.hit'),b=renderEffect('fight.block');
 assert.notDeepEqual(a,b);
 assert.deepEqual(a,renderEffect('fight.hit'));
 assert.notDeepEqual(a,renderEffect('fight.hit',24000,1));
 assert.notDeepEqual(renderEffect('tennis.hit'),renderEffect('tennis.bounce'));
});
test('themes have distinct tempos, melodies and stable repeating phrases',()=>{
 for(const name of ['home','tennis','fight']){
  const seq=Array.from({length:64},(_,i)=>musicStep(name,i));
  assert.ok(seq.every(s=>s.beat>0&&s.chord.length===3&&s.root>0));
  assert.deepEqual(musicStep(name,0),musicStep(name,64));
 }
 assert.notEqual(musicStep('tennis',0).beat,musicStep('fight',0).beat);
 assert.notEqual(musicStep('tennis',0).note,musicStep('fight',0).note);
});
test('test mode and unsupported browsers are silent without throwing',async()=>{
 class Forbidden { constructor(){throw new Error('must not instantiate')} }
 const a=createGameAudio({enabled:false,AudioContextClass:Forbidden});
 assert.equal(await a.unlock(),false);a.effect('tennis','hit');a.setTheme('fight');a.dispose();
 const b=createGameAudio({AudioContextClass:null});
 assert.equal(b.status().state,'unsupported');
 assert.equal(await b.unlock(),false);b.effect('fight','hit');b.dispose();
});
