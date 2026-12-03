import {predictTrajectory} from './trajectory.mjs';
const version=new URL(self.location.href).searchParams.get('version');
const {Sim}=await import(version==='classic'?'./physics3d.pre-little-v17.mjs':'./physics3d.mjs');
self.onmessage=({data})=>{try{self.postMessage({key:data.key,points:predictTrajectory(Sim,data.input,data.config,data.endZ)});}catch(error){self.postMessage({key:data.key,error:String(error)});}};

self.postMessage({ready:true});
