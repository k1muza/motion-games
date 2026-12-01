export class BrawlMusic {
 constructor(){
  this.tracks={heavy:'heavy-battle.ogg',hard:'hard-battle.ogg',fast:'fast-battle.wav',urban:'urban-battle.ogg'};
  this.track='heavy';this.volume=.32;this.phase='countdown';this.unlocked=false;
  this.audio=new Audio('./assets/audio/'+this.tracks[this.track]);this.audio.loop=true;this.audio.preload='auto';
  this.audio.volume=0;this.level=0;this.target=0;this.error=null;this.playingRequest=null;
  this.audio.addEventListener('error',()=>{this.error=this.audio.error?.message||'Music unavailable';});
  this.audio.addEventListener('playing',()=>{this.error=null;});
 }
 updateTarget(){this.target=this.unlocked&&!document.hidden?this.volume*({countdown:.65,fight:1,over:.42,match:.30}[this.phase]??.65):0;}
 unlock(){this.unlocked=true;this.updateTarget();if(this.audio.paused&&!this.playingRequest){this.playingRequest=this.audio.play().catch(e=>{this.error=String(e);}).finally(()=>{this.playingRequest=null;});}}
 setVolume(v){this.volume=Math.min(1,Math.max(0,v));this.updateTarget();if(this.volume===0){this.level=0;this.audio.volume=0;}}
 setPhase(phase){this.phase=phase;this.updateTarget();}
 setTrack(track){if(!this.tracks[track]||track===this.track)return;this.track=track;this.audio.pause();this.audio.src='./assets/audio/'+this.tracks[track];this.audio.load();this.level=0;this.audio.volume=0;this.error=null;this.playingRequest=null;if(this.unlocked)this.unlock();}
 tick(dt){this.level+=(this.target-this.level)*(1-Math.exp(-dt*6));this.audio.volume=Math.max(0,Math.min(1,this.level));}
 status(){return {track:this.track,volume:this.volume,actualVolume:this.audio.volume,paused:this.audio.paused,loop:this.audio.loop,currentTime:this.audio.currentTime,duration:Number.isFinite(this.audio.duration)?this.audio.duration:null,readyState:this.audio.readyState,error:this.error};}
}