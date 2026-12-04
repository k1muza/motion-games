// The preview uses the same solver as before; limit speculative work while aim changes.
export function createTrajectoryGuide(version,onPath,{minInterval=125}={}){
 const worker=new Worker(new URL('./trajectory-worker.mjs?version='+version+'&pacing=2',import.meta.url),{type:'module'});
 let pending=null,active=null,ready=false,lastKey='',lastStarted=-Infinity,timer=null,sequence=0,cancelled=0,started=0,completed=0;
 function pump(){
  if(!ready||active||!pending)return;
  const wait=minInterval-(performance.now()-lastStarted);
  if(wait>0){if(timer===null)timer=setTimeout(()=>{timer=null;pump();},wait);return;}
  if(timer!==null){clearTimeout(timer);timer=null;}
  active={...pending,id:++sequence};pending=null;lastStarted=performance.now();started++;worker.postMessage(active);
 }
 worker.onmessage=({data})=>{
  if(data.ready){ready=true;pump();return;}
  if(!active||data.id!==active.id)return;
  active=null;
  if(data.error)console.warn('Trajectory preview:',data.error);
  else if(data.points){completed++;onPath(data.points);}
  pump();
 };
 worker.onerror=e=>{active=null;pending=null;ready=false;if(timer!==null)clearTimeout(timer);timer=null;console.warn('Trajectory worker:',e.message);worker.terminate();};
 return {
  request(input,config,endZ){const key=JSON.stringify([input,config,endZ]);if(key===lastKey)return;lastKey=key;pending={key,input,config,endZ};pump();},
  cancel(){pending=null;lastKey='';if(timer!==null){clearTimeout(timer);timer=null;}if(active){worker.postMessage({cancel:true,id:active.id});active=null;cancelled++;}},
  get stats(){return{started,completed,cancelled,busy:!!active,pending:!!pending};}
 };
}
