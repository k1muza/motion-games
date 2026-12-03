// Companion -> host authorization -> embedded Bowling game integration test.
// Exercises real phone UI messages and the real game message listener for touch and motion.
// Run: node tools/bowling_controller_integration.mjs [--chrome <path>]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath,pathToFileURL} from 'node:url';

const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const display=path.join(repo,'assets','display');
const arg=(name,fallback)=>{const i=process.argv.indexOf('--'+name);return i>0?process.argv[i+1]:fallback};
async function loadPlaywright(){
 if(process.env.PLAYWRIGHT_CORE)return import(pathToFileURL(path.join(process.env.PLAYWRIGHT_CORE,'index.mjs')).href);
 try{return await import('playwright-core')}catch{return import('playwright')}
}
const wrapper=`<!doctype html><meta charset="utf-8"><body style="margin:0">
<script>
window.__bowlingMessages=[];window.__bowlingState=null;
addEventListener('message',event=>{
 const m=event.data;if(event.source!==document.querySelector('iframe')?.contentWindow||m?.channel!=='motion-games')return;
 window.__bowlingMessages.push(m);
 if(m.type==='bowling-state')window.__bowlingState=m.state;
});
</script>
<iframe id="game" src="/games/bowling/index.html?test=1" style="width:960px;height:600px;border:0"></iframe>
<script type="module">
import {authorizePhoneBowlingAction} from '/bowling-authority.mjs';
window.__hostForward=(action,kind,motion=false)=>{
 const context=window.__bowlingState;
 const normalized=authorizePhoneBowlingAction(action,{context,slot:0,expectedSlot:0,kind});
 if(!normalized)return false;
 const packet={type:'motion',game:'bowling',controllerMode:'shared',controllerSlot:0,
  tracked:true,calibrated:true,pad:true,padSlot:0,
  bowling:{...(action.bowling||{x:0,angle:-.01,power:.72,spin:0}),motion:motion?1:0,armed:motion?1:0,energy:motion?1:0,gestureStage:motion?4:0,progress:motion?1:0},
  [kind==='advance'?'advance':'shot']:normalized};
 document.querySelector('iframe').contentWindow.postMessage({channel:'motion-games',packet},location.origin);
 return true;
};
</script>`;
const types={'.mjs':'text/javascript','.js':'text/javascript','.html':'text/html','.css':'text/css','.json':'application/json','.wasm':'application/wasm','.glb':'model/gltf-binary','.ogg':'audio/ogg','.png':'image/png','.jpg':'image/jpeg'};
const server=http.createServer((req,res)=>{
 const pathname=decodeURIComponent(new URL(req.url,'http://local').pathname);
 if(pathname==='/__embed'){res.writeHead(200,{'Content-Type':'text/html'});res.end(wrapper);return;}
 const base=/^\/(tools|assets)\//.test(pathname)?repo:display;
 let file=path.join(base,pathname==='/pad'? 'pad.html':pathname);
 if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');
 if(!file.startsWith(base)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
 res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});fs.createReadStream(file).pipe(res);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const {chromium}=await loadPlaywright();
const browser=await chromium.launch({headless:true,executablePath:arg('chrome',process.env.CHROME_PATH)||undefined,
 args:['--autoplay-policy=no-user-gesture-required','--use-angle=swiftshader','--enable-unsafe-swiftshader']});

function phoneState(gameState){
 return {type:'state',player:1,game:'bowling',title:'Sunset Strike',playing:true,inUse:[true,false],screens:['computer','computer'],
  bowlingControllerMode:'shared',bowlingControllerSlot:0,bowlingPlayer:gameState.player,bowlingMode:gameState.mode,
  bowlingPhase:gameState.phase,bowlingReady:gameState.phase==='aim',bowlingEpoch:gameState.matchEpoch*1000+gameState.turnEpoch,
  bowlingMatchEpoch:gameState.matchEpoch,bowlingTurnEpoch:gameState.turnEpoch};
}
async function openPhone(browser,state,{motion=false}={}){
 const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
 const page=await context.newPage(),messages=[],errors=[];page.on('pageerror',error=>errors.push(error.message));
 if(motion)await page.addInitScript(()=>{
  window.__nativeRequests=[];
  window.ControllerNative={postMessage(raw){
   const request=JSON.parse(raw);window.__nativeRequests.push(request.method);
   const value=request.method==='capabilities.get'
    ?{native:true,platform:'android',bridgeVersion:1,sensors:{gyroscope:true,orientation:true,linearAcceleration:true,accelerometer:true}}
    :request.method==='motion.start'?{activeSensors:['gyroscope','orientation','linearAcceleration','accelerometer']}:true;
   setTimeout(()=>window.__ControllerBridge?.receive({id:request.id,ok:true,value}),0);
  }};
 });
 let socket;
 await page.routeWebSocket(/\/pad-stream/,ws=>{
  socket=ws;ws.onMessage(message=>messages.push(JSON.parse(message)));
  ws.send(JSON.stringify(state));
 });
 await page.goto(base+'/pad?k=TEST');
 await page.waitForFunction(()=>document.getElementById('dot').classList.contains('on'));
 return {context,page,messages,errors,send:value=>socket.send(JSON.stringify(value)),last:type=>[...messages].reverse().find(message=>message.type===type)};
}
async function press(page,label){
 const button=page.locator('button:visible',{hasText:label}).first();
 await button.waitFor({state:'visible'});
 const box=await button.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
 await new Promise(resolve=>setTimeout(resolve,25));await page.mouse.up();
}
const steadyCalibration=()=>{
 const samples=[];
 for(let i=0;i<120;i++){
  const timestampNs=1_000_000_000+i*10_000_000;
  samples.push({sensor:'orientation',timestampNs,x:0,y:0,z:0,w:1});
  samples.push({sensor:'accelerometer',timestampNs,x:0,y:0,z:9.80665});
  samples.push({sensor:'linearAcceleration',timestampNs,x:0,y:0,z:0});
  samples.push({sensor:'gyroscope',timestampNs,x:.01,y:-.02,z:.005});
 }
 return samples;
};
async function calibrateMotionPage(page){
 await page.locator('#motionCalibrate').click();
 const samples=steadyCalibration();
 for(let batch=0;batch<10;batch++){
  await page.evaluate(items=>window.__ControllerBridge.receive({type:'motion.sample',payload:{samples:items,droppedSamples:0,bridgeAgeUs:0}}),samples.slice(batch*12*4,(batch+1)*12*4));
  if(batch<9)await page.waitForTimeout(120);
 }
 await page.waitForTimeout(150);
}
async function waitForMotionCalibration(page){
 try{await page.waitForFunction(()=>!document.getElementById('motionArm').disabled,null,{timeout:5000})}
 catch{throw new Error('Motion calibration did not enable Ready: '+await page.locator('#motionStatus').textContent())}
}
const swingSamples=(startNs)=>{
 const samples=[],steps=42,speed=3.5;
 const axis=(angle)=>({x:Math.sin(angle/2),y:0,z:0,w:Math.cos(angle/2)});
 const addFrame=(timestampNs,orientation,gyro,linear)=>{
  samples.push({sensor:'orientation',timestampNs,...orientation});
  samples.push({sensor:'accelerometer',timestampNs,x:0,y:0,z:9.80665});
  samples.push({sensor:'linearAcceleration',timestampNs,...linear});
  samples.push({sensor:'gyroscope',timestampNs,...gyro});
 };
 let final=axis(speed*steps*.01);
 for(let i=1;i<=steps;i++)addFrame(startNs+i*10_000_000,axis(speed*i*.01),{x:speed+.01,y:-.02,z:.005},{x:0,y:0,z:-2.6});
 for(let i=1;i<=24;i++)addFrame(startNs+(steps+i)*10_000_000,final,{x:.01,y:-.02,z:.005},{x:0,y:0,z:0});
 return samples;
};
async function browserState(shell,frame){
 return frame.evaluate(()=>window.bowling.state);
}
async function setPhoneState(phone,state){phone.send(phoneState(state));await phone.page.waitForTimeout(35);}
async function forward(shell,action,kind,motion=false){
 return shell.evaluate(({action,kind,motion})=>window.__hostForward(action,kind,motion),{action,kind,motion});
}
async function sendRaw(shell,frame,action,kind,motion=false){
 await shell.evaluate(({action,kind,motion})=>{
  const game=document.querySelector('iframe').contentWindow;
  const packet={type:'motion',game:'bowling',controllerMode:'shared',controllerSlot:0,tracked:true,calibrated:true,pad:true,padSlot:0,
   bowling:{motion:motion?1:0,armed:motion?1:0,gestureStage:motion?4:0,progress:motion?1:0},[kind==='advance'?'advance':'shot']:action};
  game.postMessage({channel:'motion-games',packet},location.origin);
 },{action,kind,motion});
}
async function waitAction(phone,action){
 const deadline=Date.now()+5000;
 while(Date.now()<deadline){
  const message=[...phone.messages].reverse().find(item=>item.type==='action'&&item.action===action);
  if(message)return message;
  await new Promise(resolve=>setTimeout(resolve,10));
 }
 return null;
}
async function waitForAim(frame,oldTurnEpoch){
 await frame.waitForFunction(epoch=>window.bowling.state.phase==='aim'&&window.bowling.state.turnEpoch!==epoch,oldTurnEpoch,{timeout:45000});
}

async function lifecycle(controller){
 const shell=await browser.newPage({viewport:{width:960,height:600}});
 await shell.addInitScript(()=>localStorage.setItem('sunset-family-v17',JSON.stringify({modes:['pro','pro','pro','pro'],bumpers:[false,false,false,false]})));
 await shell.goto(base+'/__embed');
 await shell.waitForFunction(()=>window.__hostForward&&window.__bowlingState?.phase==='aim',{},{timeout:60000});
 const frame=shell.frames().find(item=>item.url().includes('/games/bowling/'));
 await frame.waitForFunction(()=>window.bowling?.state?.phase==='aim',null,{timeout:60000});
 let current=await browserState(shell,frame);
 const phone=await openPhone(browser,phoneState(current),{motion:controller==='motion'});
 await phone.page.waitForFunction(()=>document.getElementById('motionPanel').hidden===false||document.getElementById('pad').hidden===false);

 if(controller==='motion'){
  await phone.page.locator('#motionStart').click();
  await phone.page.waitForFunction(()=>window.__nativeRequests?.includes('motion.start'));
  await phone.page.waitForFunction(()=>document.getElementById('motionStart').textContent.includes('Stop motion controls'));
  await calibrateMotionPage(phone.page);
   await waitForMotionCalibration(phone.page);
  await phone.page.locator('#motionPosition').fill('0.12');
  await phone.page.locator('#motionAimAngle').fill('0.018');
  await phone.page.locator('#motionArm').click();
  await phone.page.waitForFunction(()=>document.getElementById('motionStatus').textContent.includes('READY'));
  await phone.page.evaluate(samples=>window.__ControllerBridge.receive({type:'motion.sample',payload:{samples,droppedSamples:0,bridgeAgeUs:0}}),swingSamples(1_400_000_000));
 }else{
  await press(phone.page,'BOWL');
 }
 const shot=await waitAction(phone,'swing');
 assert.ok(shot,`${controller} Companion did not emit a swing command`);
 assert.equal(shot.id,shot.deliveryId);
 assert.equal(shot.matchEpoch,current.matchEpoch);
 assert.equal(shot.player,current.player);
 assert.equal(shot.turnEpoch,current.turnEpoch);
 assert.equal(await forward(shell,shot,'shot',controller==='motion'),true,'host must authorize the original identity');
 // After the host receives the phase update, its cached context rejects a duplicate; the game
 // independently rejects a direct duplicate as soon as the first delivery enters the game.
 await shell.waitForFunction(()=>window.__bowlingState?.phase==='delivery');
 assert.equal(await forward(shell,shot,'shot',controller==='motion'),false,'host rejects a duplicate after the game leaves aim');
 await sendRaw(shell,frame,shot,'shot',controller==='motion');
 await frame.waitForFunction(()=>window.bowling.state.phase==='result',null,{timeout:60000});
 current=await browserState(shell,frame);
 assert.equal(current.mode,'pro');
 assert.equal(current.phase,'result');
 assert.equal(current.frames[0][0].length,1,'duplicate shot does not create a second delivery');
 if(controller==='motion'){
  assert.equal(current.launch.x,.12,'the game uses the Companion lane selection');
  assert.equal(current.launch.angle,.018,'the game uses the Companion aim selection');
 }

 const missingId={...shot,id:shot.deliveryId,deliveryId:undefined};
 assert.equal(await forward(shell,missingId,'advance',controller==='motion'),false,'host rejects the historic id/deliveryId mismatch');
 await sendRaw(shell,frame,missingId,'advance',controller==='motion');
 await shell.waitForTimeout(120);
 assert.equal((await browserState(shell,frame)).phase,'result','game independently rejects an advance without deliveryId');

 await setPhoneState(phone,current);
 if(controller==='motion')await press(phone.page,'Continue turn');
 else await press(phone.page,'CONTINUE');
 await phone.page.waitForTimeout(50);
 const advance=[...phone.messages].reverse().find(message=>message.type==='action'&&message.action==='bowlAdvance');
 assert.ok(advance,`${controller} Companion did not emit a Continue command`);
 assert.equal(advance.deliveryId,advance.id);
 assert.equal(advance.matchEpoch,current.matchEpoch);
 assert.equal(advance.turnEpoch,current.turnEpoch);
 assert.equal(await forward(shell,advance,'advance',controller==='motion'),true,'host accepts the complete Pro advance packet');
 await frame.waitForFunction(()=>window.bowling.state.phase==='sweeping',null,{timeout:15000});
 await sendRaw(shell,frame,advance,'advance',controller==='motion');
 await shell.waitForTimeout(100);
 assert.equal((await browserState(shell,frame)).phase,'sweeping','duplicate advance cannot start another sweep');
 await shell.waitForFunction(()=>window.__bowlingMessages.some(m=>m.type==='bowling-state'&&m.state.phase==='resetting'));
 await waitForAim(frame,current.turnEpoch);
 const next=await browserState(shell,frame);
 assert.equal(next.matchEpoch,current.matchEpoch);
 assert.notEqual(next.turnEpoch,current.turnEpoch);

 // Reconnect on the same player slot. A delayed command from the previous turn remains stale.
 await phone.context.close();
 const reconnected=await openPhone(browser,phoneState(next),{motion:controller==='motion'});
 if(controller==='motion'){
  assert.equal(await forward(shell,shot,'shot',true),false,'a reconnected phone cannot relabel the old delivery');
  await sendRaw(shell,frame,shot,'shot',true);
  await shell.waitForTimeout(100);
  assert.equal((await browserState(shell,frame)).phase,'aim');
  await reconnected.page.locator('#motionStart').click();
  await reconnected.page.waitForFunction(()=>window.__nativeRequests?.includes('motion.start'));
  await reconnected.page.waitForFunction(()=>document.getElementById('motionStart').textContent.includes('Stop motion controls'));
  await calibrateMotionPage(reconnected.page);
   await waitForMotionCalibration(reconnected.page);
  await reconnected.page.locator('#motionArm').click();
  await reconnected.page.evaluate(samples=>window.__ControllerBridge.receive({type:'motion.sample',payload:{samples,droppedSamples:0,bridgeAgeUs:0}}),swingSamples(1_400_000_000));
 }else{
  assert.equal(await forward(shell,shot,'shot'),false,'host rejects a delayed action from the previous turn');
  await sendRaw(shell,frame,shot,'shot');
  await shell.waitForTimeout(100);
  assert.equal((await browserState(shell,frame)).phase,'aim');
  await press(reconnected.page,'BOWL');
 }
 const nextShot=await waitAction(reconnected,'swing');
 assert.ok(nextShot,`${controller} reconnected phone did not emit the next shot`);
 assert.notEqual(nextShot.deliveryId,shot.deliveryId,'new recognition gets a fresh delivery identity');
 assert.equal(await forward(shell,nextShot,'shot',controller==='motion'),true);
 await frame.waitForFunction(()=>window.bowling.state.phase==='result',null,{timeout:60000});

 // Restart creates a new match context; the just-used identity cannot cross that boundary.
 const beforeRestart=await browserState(shell,frame);
 await frame.evaluate(()=>window.bowling.newMatch());
 await frame.waitForFunction(epoch=>window.bowling.state.phase==='aim'&&window.bowling.state.matchEpoch!==epoch,beforeRestart.matchEpoch,{timeout:10000});
 const restarted=await browserState(shell,frame);
 assert.notEqual(restarted.matchEpoch,beforeRestart.matchEpoch);
 assert.equal(await forward(shell,nextShot,'shot',controller==='motion'),false,'host rejects an action from the prior match');
 await sendRaw(shell,frame,nextShot,'shot',controller==='motion');
 await shell.waitForTimeout(100);
 assert.equal((await browserState(shell,frame)).phase,'aim','game rejects an action from the prior match');

 await setPhoneState(reconnected,restarted);
 if(controller==='motion')await press(reconnected.page,'Tap to ready');
 else await press(reconnected.page,'BOWL');
 if(controller==='motion')await reconnected.page.evaluate(samples=>window.__ControllerBridge.receive({type:'motion.sample',payload:{samples,droppedSamples:0,bridgeAgeUs:0}}),swingSamples(2_100_000_000));
 const currentShot=controller==='motion'?await waitAction(reconnected,'swing'):await waitAction(reconnected,'swing');
 assert.ok(currentShot,`${controller} restarted phone did not emit a shot`);
 assert.notEqual(currentShot.matchEpoch,nextShot.matchEpoch);
 assert.equal(await forward(shell,currentShot,'shot',controller==='motion'),true);
 await frame.waitForFunction(()=>window.bowling.state.phase==='result',null,{timeout:60000});
 assert.deepEqual(phone.errors,[]);
 assert.deepEqual(reconnected.errors,[]);
 await reconnected.context.close();await shell.close();
}

try{
 const controllers=process.argv.includes('--motion-only')?['motion']:['touch','motion'];
 for(const controller of controllers){
  await lifecycle(controller);
  console.log(`ok   ${controller} Companion -> host -> Pro game lifecycle, stale/duplicate/reconnect/restart checks`);
 }
}finally{await browser.close();server.close();}
