// Fixed-step pacing: preserve solver accuracy, bound recovery work after a stall.
export function frameDelta(now,last){
 const raw=last===null?0:Math.max(0,(now-last)/1000);
 return {raw,dt:Math.min(.25,raw)};
}

export function advanceDelivery(time,dt){
 const next=time+dt;
 return {time:Math.min(1.42,next),release:time<.75&&next>=.75,rollingDt:Math.max(0,next-.75)};
}

export function runFixedSteps(acc,dt,stepSeconds,step,isDone,maxSteps=8){
 let remaining=acc+dt,steps=0;
 while(remaining+1e-9>=stepSeconds&&steps<maxSteps&&!isDone()){
  step();remaining=Math.max(0,remaining-stepSeconds);steps++;
 }
 let droppedSeconds=0;
 if(isDone())remaining=0;
 else if(remaining+1e-9>=stepSeconds){
  // Discard only whole overdue steps; preserve the interpolation remainder.
  droppedSeconds=Math.floor((remaining+1e-9)/stepSeconds)*stepSeconds;
  remaining=Math.max(0,remaining-droppedSeconds);
 }
 return {acc:remaining,steps,droppedSeconds};
}
