export const MODES={little:{name:'Little Bowlers',bumpers:true,auto:true},family:{name:'Family Arcade',bumpers:false,auto:true},pro:{name:'Pro Bowling',bumpers:false,auto:false}};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const num=(v,d)=>Number.isFinite(v)?v:d;
export const BUMPER={x:.555,width:.056,height:.15,y:.045,start:.05,end:18.03};
export function assistedShot(mode,input,pins){
 let x=clamp(num(input.x,.2),-.43,.43),angle=clamp(num(input.angle,-.009),-.065,.065),power=clamp(num(input.power,.72),0,1),spin=clamp(num(input.spin,0),-1,1);
 if(mode==='pro')return{x,angle,power,spin};
 const full=pins.length===10;
 const first=[...pins].sort((a,b)=>a.z-b.z||Math.abs(a.x)-Math.abs(b.x))[0]||{x:0,z:18.29};
 // Little Bowlers: the player chooses the shot. Only correct small near-target errors.
 if(mode==='little'){
  const distance=Math.max(1,first.z-.22),predicted=x+Math.tan(angle)*distance;
  const targets=full?[-.06,.06]:pins.map(p=>p.x);
  const nearest=targets.reduce((best,v)=>Math.abs(v-predicted)<Math.abs(best-predicted)?v:best,targets[0]??0);
  const miss=nearest-predicted;
  // Correction vanishes outside the assist window and never overrides intentional misses.
  const strength=.18*Math.max(0,1-Math.abs(miss)/.28);
  const correction=clamp(Math.atan2(miss*strength,distance),-.003,.003);
  return{x,angle:clamp(angle+correction,-.065,.065),power:.55+.30*power,spin:spin*.60};
 }
 // Family mode retains directional input but reduces likely misses, particularly on spare attempts.
 let target=full?-.06:clamp(first.x,-.47,.47),help=Math.atan2(target-x,first.z-.22);
 return{x,angle:clamp(angle*.60+help*.40,-.065,.065),power:Math.max(.35,power),spin:0};
}
export function feedback(n){return n===0?['TRY AGAIN!','YOU CAN DO IT!']:n<=3?['NICE TRY!','KEEP IT UP!']:n<=6?['NICE SHOT!','GREAT EFFORT!']:n===9?['SO CLOSE!','JUST ONE LEFT!']:['GREAT BOWLING!','LOOK AT THOSE PINS GO!'];}
