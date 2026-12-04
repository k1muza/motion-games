import assert from 'node:assert/strict';
import test from 'node:test';
import {predictTrajectory,trajectorySteps} from '../assets/display/games/bowling/trajectory.mjs';

class FakeSim {
 static disposed=0;
 constructor(){this.done=false;}
 throw({x=0}){this.ball={x,y:.108,z:0,gutter:false,vz:1};}
 step(){this.ball.z+=.035;}
 dispose(){FakeSim.disposed++;}
}
test('sliced prediction returns the same path as the synchronous API',()=>{
 const args=[FakeSim,{x:.1},{},18.29];
 const sync=predictTrajectory(...args),it=trajectorySteps(...args);
 let yields=0,result;
 do{result=it.next();if(!result.done)yields++;}while(!result.done);
 assert.ok(yields>0);
 assert.deepEqual(result.value,sync);
 assert.ok(sync.at(-1).z>=18.29);
});
test('cancelling an in-progress preview disposes the simulation',()=>{
 const before=FakeSim.disposed;
 const it=trajectorySteps(FakeSim,{},{},18.29);
 assert.equal(it.next().done,false);
 it.return();
 assert.equal(FakeSim.disposed,before+1);
});
