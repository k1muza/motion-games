// Predict the pre-impact ball path using an isolated instance of the live solver.
export function* trajectorySteps(Sim,input,config={},endZ=18.29){
 const sim=new Sim([],config),points=[];
 try{
  sim.throw(input);let nextZ=sim.ball.z;
  const sample=()=>({x:sim.ball.x,y:sim.ball.y,z:sim.ball.z,gutter:sim.ball.gutter});
  points.push(sample());nextZ+=.15;
  for(let k=0;k<1140&&!sim.done;k++){
   sim.step();const b=sim.ball;
   if(b.z>=nextZ||b.gutter||b.z>=endZ){points.push(sample());nextZ=b.z+.15;}
   if(b.gutter||b.z>=endZ||b.vz<0)break;
   if((k+1)%32===0)yield;
  }
  return points;
 }finally{sim.dispose();}
}

// The synchronous API remains identical for physics tests and offline tools.
export function predictTrajectory(...args){const it=trajectorySteps(...args);let result;do{result=it.next();}while(!result.done);return result.value;}
