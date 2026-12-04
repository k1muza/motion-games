// Synthetic complete motion cycle (not physical-device evidence).
export function bowlingCycleSamples(startNs, {swing=true, roll=0, yaw=0}={}){
 const samples=[];let angle=0;
 const qmul=(a,b)=>({x:a.w*b.x+a.x*b.w+a.y*b.z-a.z*b.y,y:a.w*b.y-a.x*b.z+a.y*b.w+a.z*b.x,z:a.w*b.z+a.x*b.y-a.y*b.x+a.z*b.w,w:a.w*b.w-a.x*b.x-a.y*b.y-a.z*b.z});
 const base=qmul({x:0,y:0,z:Math.sin(yaw/2),w:Math.cos(yaw/2)},{x:0,y:Math.sin(roll/2),z:0,w:Math.cos(roll/2)});
 for(let i=1;i<=120;i++){
  const t=i*10,timestampNs=startNs+i*10e6;
  const speed=swing?(t>=200&&t<480?-7:t>=560&&t<840?9:0):0;
  angle+=speed*.01;
  const orientation=qmul(base,{x:Math.sin(angle/2),y:0,z:0,w:Math.cos(angle/2)});
  samples.push({sensor:'orientation',timestampNs,...orientation},
    {sensor:'accelerometer',timestampNs,x:0,y:0,z:9.80665},
    {sensor:'gyroscope',timestampNs,x:speed,y:0,z:0},
    {sensor:'linearAcceleration',timestampNs,x:swing&&t>=200&&t<840?4:0,y:0,z:0});
 }
 return samples;
}
