import {BowlingMotionRecognizer} from './bowling-motion-recognizer.mjs';

const labels = {gentle:['Gentle swing',1],normal:['Normal swing',1],strong:['Stronger comfortable swing',1],grip:['Grip adjustment',0],tilt:['Small tilt / wrist rotation',0],idle:['Hold still',0]};
const fmt = v => Number.isFinite(v) ? v.toFixed(1) : '—';
const norm = v => Math.hypot(v.x||0,v.y||0,v.z||0);

// A local trial harness, deliberately using the actual production recognizer.
export class SwingTrial {
  constructor() { this.recognizer=new BowlingMotionRecognizer(); this.epoch=0; this.calibration=null; this.attempt=null; this.results=[]; }
  beginCalibration(now,profile='little',hand='right') {
    this.recognizer=new BowlingMotionRecognizer();
    this.recognizer.setHandedness(hand);
    this.recognizer.setGameContext({ready:true,epoch:++this.epoch,mode:profile});
    this.recognizer.beginCalibration();
    this.calibration={startedMs:now,profile,hand,samples:[],interruptions:[]};
  }
  finishCalibration(now) {
    const c=this.calibration;
    if (!c || c.finishedMs!=null) return false;
    c.success=this.recognizer.finishCalibration(now); c.finishedMs=now;
    c.diagnostics=this.recognizer.snapshot(now);
    return c.success;
  }
  begin(label,now) {
    if (!labels[label] || this.attempt || this.results.length>=20) return false;
    this.recognizer.disarm('new_trial');
    this.recognizer.setGameContext({ready:true,epoch:++this.epoch,mode:this.recognizer.profileName});
    const armed=this.recognizer.arm();
    this.attempt={label,expected:labels[label][1],startedMs:now,calibration:this.calibration,
      armedAtStart:armed,initialState:this.recognizer.exportReplayState(),samples:[],actions:[],rejections:[],
      interruptions:[],sensorCounts:{},peakGyro:0,peakLinearAcceleration:0};
    return true;
  }
  interrupt(reason,count,now) {
    this.recognizer.interrupt(reason,count);
    const c=this.calibration,a=this.attempt;
    if(c && c.finishedMs==null)c.interruptions.push({reason,count,atMs:now-c.startedMs});
    if(a)a.interruptions.push({reason,count,atMs:now-a.startedMs});
  }
  sample(s,now) {
    if(!s || !Number.isFinite(s.timestampNs))return null;
    const c=this.calibration,a=this.attempt;
    if(c && c.finishedMs==null && c.samples.length<10000)c.samples.push({...s,arrivalOffsetMs:now-c.startedMs});
    if(a && a.samples.length<10000){
      a.samples.push({...s,arrivalOffsetMs:now-a.startedMs});
      a.sensorCounts[s.sensor]=(a.sensorCounts[s.sensor]||0)+1;
      if(s.sensor==='gyroscope')a.peakGyro=Math.max(a.peakGyro,norm(s));
      if(s.sensor==='linearAcceleration')a.peakLinearAcceleration=Math.max(a.peakLinearAcceleration,norm(s));
    }
    const before=this.recognizer.rejections;
    const action=this.recognizer.addSample(s,now);
    if(a){
      if(action)a.actions.push({...action,atMs:now-a.startedMs});
      if(this.recognizer.rejections>before)a.rejections.push({reason:this.recognizer.lastRejection,atMs:now-a.startedMs});
    }
    return action;
  }
  finish(now,reason='completed') {
    const a=this.attempt;if(!a)return null;
    this.attempt=null;a.finishedMs=now;a.endReason=reason;
    a.finalDiagnostics=this.recognizer.snapshot(now);
    const rates=a.finalDiagnostics.sensorRates;
    const fresh=k=>(a.sensorCounts[k]||0)>0 && rates[k]?.ageMs<=250;
    const healthy=a.armedAtStart && fresh('gyroscope') && fresh('orientation') && (fresh('linearAcceleration')||fresh('accelerometer')) && !a.interruptions.length && reason==='completed';
    a.outcome=!healthy?'inconclusive':a.actions.length===a.expected?'pass':'fail';
    a.explanation=!a.armedAtStart?'Not armed: calibration missing or failed.':
      !healthy?'Sensor stream missing, stale or interrupted. Check capture.':
      a.actions.length?'Detected '+a.actions.length+' swing(s).':
      a.rejections.length?'Rejected: '+a.rejections.map(r=>r.reason).join(', '):
      'No qualifying gesture candidate completed.';
    this.recognizer.disarm('trial_finished');this.results.push(a);return a;
  }
  dataset(){return {format:'sunset-swing-playground-v1',exportedAt:new Date().toISOString(),userAgent:typeof navigator!=='undefined'?navigator.userAgent:null,calibration:this.calibration,attempts:this.results};}
}

export class SwingPlayground {
  constructor(controller,root){
    this.controller=controller;this.root=root;this.trial=new SwingTrial();this.isOpen=false;this.active=false;this.busy=false;this.timer=null;this.generation=0;this.lastRender=0;
    root.innerHTML=`<div class="lab-head"><strong>Swing playground</strong><button id="spClose">Done</button></div>
    <div class="lab-card">No game required. Hold the phone securely. Never release the phone.</div>
    <div class="lab-card lab-controls"><button id="spStart">Start sensors</button><button id="spCalibrate">Calibrate (hold still)</button>
    <label>Profile<select id="spProfile"><option value="little">Little Bowlers</option><option value="family">Family Arcade</option><option value="pro">Pro Bowling</option></select></label>
    <label>Hand<select id="spHand"><option value="right">Right</option><option value="left">Left</option></select></label></div>
    <div class="lab-card"><strong id="spState" role="status">Start sensors first.</strong><p id="spMetrics" style="white-space:pre-line"></p></div>
    <div class="lab-card lab-controls"><label style="grid-column:1/-1">Movement<select id="spLabel">${Object.entries(labels).map(([k,v])=>'<option value="'+k+'">'+v[0]+'</option>').join('')}</select></label>
    <button id="spTest" style="grid-column:1/-1;min-height:64px;font-size:20px;background:#125c4c">Start 4-second attempt</button>
    <button id="spExport">Export recordings</button><button id="spClear">Clear attempts</button></div>
    <div class="lab-card"><strong>Results</strong><div id="spResults" style="white-space:pre-line"></div></div>
    <div class="lab-safety">One movement per attempt. Hold still afterwards. Failed calibration and missed swings can be exported. Export before closing the app. Maximum 20 attempts per batch.</div>`;
    this.el=id=>root.querySelector('#'+id);
    this.el('spClose').onclick=()=>void this.close();
    this.el('spStart').onclick=()=>void(this.active?this.stop():this.start());
    this.el('spCalibrate').onclick=()=>this.calibrate();
    this.el('spTest').onclick=()=>this.begin();
    this.el('spExport').onclick=()=>void this.export();
    this.el('spClear').onclick=()=>{this.trial.results=[];this.message('Attempts cleared.');this.render()};
    this.el('spProfile').onchange=this.el('spHand').onchange=()=>{this.trial.recognizer.calibrated=false;this.message('Calibrate for the new profile or hand.');this.render()};
    this.unsubscribe=controller.motion.onBatch(b=>this.batch(b));
    this.render();
  }
  message(s){this.el('spState').textContent=s}
  open(){this.isOpen=true;this.root.hidden=false;this.render()}
  async close(){if(this.busy)return;await this.stop();this.isOpen=false;this.root.hidden=true}
  async start(){
    if(!this.isOpen||this.busy||this.active)return;
    this.busy=true;const gen=++this.generation;this.render();
    try{
      const result=await this.controller.motion.start({accelerometer:true,linearAcceleration:true,gyroscope:true,orientation:true,sampleRate:100});
      if(gen!==this.generation){await this.controller.motion.stop();return}
      this.active=true;this.trial.recognizer=new BowlingMotionRecognizer();this.trial.calibration=null;
      this.message('Sensors: '+(result.activeSensors||[]).join(', ')+'. Calibrate, then test.');
      await this.controller.screen.setKeepAwake(true).catch(()=>{});
    }catch(e){this.message('Sensor start failed: '+(e?.message||e))}
    finally{this.busy=false;this.render()}
  }
  async stop(){
    ++this.generation;clearTimeout(this.timer);this.timer=null;
    const now=performance.now();
    if(this.trial.attempt)this.trial.finish(now,'sensors_stopped');
    if(this.trial.calibration && this.trial.calibration.finishedMs==null){this.trial.interrupt('sensors_stopped',1,now);this.trial.finishCalibration(now)}
    this.active=false;this.trial.recognizer.disarm('sensors_stopped');this.busy=true;this.render();
    await Promise.allSettled([this.controller.motion.stop(),this.controller.screen.setKeepAwake(false)]);
    this.busy=false;this.message('Sensors stopped. Recordings remain available.');this.render();
  }
  calibrate(){
    if(!this.active||this.timer||this.busy)return;
    this.trial.beginCalibration(performance.now(),this.el('spProfile').value,this.el('spHand').value);
    this.message('Hold still in your usual bowling grip…');
    this.timer=setTimeout(()=>{this.timer=null;const ok=this.trial.finishCalibration(performance.now());
      this.message(ok?'Calibration passed. Choose a movement and start.':'Calibration failed: '+(this.trial.recognizer.calibrationFailureReason||'unknown')+'. You can still record raw data.');this.render()},1300);
    this.render();
  }
  begin(){
    if(!this.active||this.timer||this.busy||!this.trial.begin(this.el('spLabel').value,performance.now()))return;
    this.message('Perform ONE movement now. Hold still afterwards.');
    this.timer=setTimeout(()=>{this.timer=null;const a=this.trial.finish(performance.now());this.message(a.outcome.toUpperCase()+' · '+a.explanation);this.render()},4000);
    this.render();
  }
  batch(batch){
    if(!this.isOpen||!this.active)return;
    const now=performance.now();
    if(batch?.droppedSamples>0)this.trial.interrupt('dropped_samples',batch.droppedSamples,now);
    for(const s of batch?.samples||[]){
      const action=this.trial.sample({...s,bridgeAgeUs:batch.bridgeAgeUs||0},now);
      if(action&&this.trial.attempt)this.message('SWING DETECTED · power '+Math.round(action.power*100)+'%');
    }
    if(now-this.lastRender>=120){this.lastRender=now;this.render()}
  }
  render(){
    const a=this.trial.attempt,s=this.trial.recognizer.snapshot(),locked=!!this.timer||this.busy;
    this.el('spStart').disabled=locked;this.el('spStart').textContent=this.active?'Stop sensors':'Start sensors';
    for(const id of ['spCalibrate','spTest'])this.el(id).disabled=!this.active||locked;
    this.el('spTest').disabled ||= this.trial.results.length>=20;
    for(const id of ['spProfile','spHand','spLabel','spClear'])this.el(id).disabled=locked;
    this.el('spClose').disabled=this.busy;
    this.el('spExport').disabled=locked||(!this.trial.calibration&&!this.trial.results.length);
    this.el('spTest').textContent=a?'Recording… '+Math.max(0,Math.ceil((4000-performance.now()+a.startedMs)/1000))+'s':'Start 4-second attempt';
    const sensors=Object.entries(s.sensorRates).map(([k,v])=>k+': '+fmt(v.hz)+' Hz · age '+fmt(v.ageMs)+' ms').join('\n');
    this.el('spMetrics').textContent='Calibration: '+(s.calibrated?'passed':s.calibrationFailureReason||'needed')+'\nPhase: '+s.phase+' · Armed: '+s.armed+
      '\nDetected: '+(a?.actions.length||0)+' · Power: '+(a?.actions.length?Math.round(a.actions.at(-1).power*100)+'%':'—')+
      '\nLast rejection: '+(s.lastRejection||'none')+'\n'+sensors;
    this.el('spResults').textContent=this.trial.results.slice().reverse().map(r=>labels[r.label][0]+' · '+r.outcome.toUpperCase()+' · '+r.actions.length+'/'+r.expected+' swings · '+(r.actions.length?Math.round(r.actions[0].power*100)+'% power · ':'')+r.explanation).join('\n\n')||'No attempts yet.';
  }
  async export(){
    const name='sunset-swing-playground-'+Date.now()+'.json';
    try{await this.controller.files.exportJson(name,JSON.stringify(this.trial.dataset()));this.message('Opened export chooser for '+name)}
    catch(e){this.message('Export failed: '+(e?.message||e))}
  }
}
