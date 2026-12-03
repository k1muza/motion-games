// Fade only the active bowler during aiming; ball, lane, guide and shadows remain independent.
export function createReadyVisibility(bowler){
 const entries=new Map();
 for(const [id,athlete] of Object.entries(bowler.roster)){
  const meshes=[];athlete.root.traverse(o=>{if(!o.isMesh)return;const source=Array.isArray(o.material)?o.material:[o.material];const faded=source.map(m=>{let c=m.clone();c.transparent=true;c.depthWrite=false;c.opacity=m.opacity;return c;});meshes.push({o,source,faded,multi:Array.isArray(o.material),cast:o.castShadow,order:o.renderOrder});});entries.set(id,{meshes,opacity:1,faded:false});
 }
 function apply(entry,alpha){const ghost=alpha<.995;if(entry.faded!==ghost){entry.faded=ghost;for(const {o,source,faded,multi,cast,order} of entry.meshes){const mats=ghost?faded:source;o.material=multi?mats:mats[0];o.castShadow=ghost?false:cast;o.renderOrder=ghost?2:order;}}
 if(ghost)for(const {source,faded} of entry.meshes)for(let i=0;i<faded.length;i++)faded[i].opacity=source[i].opacity*alpha;
 entry.opacity=alpha;
 }
 return {tick(dt,aiming){for(const [id,entry] of entries){let goal=id===bowler.id&&aiming?.24:1;let a=entry.opacity+(goal-entry.opacity)*(1-Math.exp(-Math.max(dt,0)*10));if(Math.abs(a-goal)<.008)a=goal;if(a!==entry.opacity)apply(entry,a);}},get opacity(){return entries.get(bowler.id)?.opacity??1;}};
}
