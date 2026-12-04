import {trajectorySteps} from './trajectory.mjs?v=2-pacing';
const version=new URL(self.location.href).searchParams.get('version');
const {Sim}=await import(version==='classic'?'./physics3d.pre-little-v17.mjs':'./physics3d.mjs');
let active=null;
function closeJob(job){try{job.iterator.return();}finally{if(active===job)active=null;}}
function run(job){
 if(active!==job)return;
 try{
  const r=job.iterator.next();
  if(r.done){active=null;self.postMessage({key:job.key,id:job.id,points:r.value});}
  else setTimeout(()=>run(job),0);
 }catch(error){closeJob(job);self.postMessage({key:job.key,id:job.id,error:String(error)});}
}
self.onmessage=({data})=>{
 if(data.cancel){if(active?.id===data.id)closeJob(active);self.postMessage({id:data.id,cancelled:true});return;}
 if(active)closeJob(active);
 const job={key:data.key,id:data.id,iterator:trajectorySteps(Sim,data.input,data.config,data.endZ)};active=job;run(job);
};
self.postMessage({ready:true});
