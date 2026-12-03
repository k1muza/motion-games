// At most one prediction in flight. Never run the solver on the render thread.
export function createTrajectoryGuide(version,onPath){
 let worker=new Worker(new URL('./trajectory-worker.mjs?version='+version,import.meta.url),{type:'module'}),pending=null,busy=false,ready=false,lastKey='',latestKey='';
 function pump(){if(!ready||busy||!pending)return;let request=pending;pending=null;busy=true;worker.postMessage(request);}
 worker.onmessage=({data})=>{if(data.ready){ready=true;pump();return;}busy=false;if(data.error){console.warn('Trajectory preview:',data.error);}else if(data.points){onPath(data.points);}pump();};
 worker.onerror=e=>{busy=false;console.warn('Trajectory worker:',e.message);worker.terminate();};
 return {request(input,config,endZ){const key=JSON.stringify([input,config,endZ]);if(key===lastKey)return;lastKey=key;latestKey=key;pending={key,input,config,endZ};pump();}};
}
