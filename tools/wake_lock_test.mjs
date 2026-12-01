import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source = readFileSync(new URL('../assets/display/wake-lock.js', import.meta.url), 'utf8');
const {createScreenWakeLock} = await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const flush = () => new Promise(resolve => setImmediate(resolve));
function sentinel() {
  const s = new EventTarget();
  s.released = false;
  s.release = async () => { s.released = true; s.dispatchEvent(new Event('release')); };
  return s;
}
function harness({secure=true, unsupported=false, request}={}) {
  const doc = new EventTarget();
  doc.visibilityState = 'visible';
  const locks = [], reports = [];
  let count = 0;
  const nav = unsupported ? {} : {wakeLock:{request: async type => {
    assert.equal(type, 'screen'); count++;
    if (request) return request();
    const s = sentinel(); locks.push(s); return s;
  }}};
  const wake = createScreenWakeLock({doc,nav,secure,report:s=>reports.push(s)});
  return {wake,locks,reports,get count(){return count},visibility(value){doc.visibilityState=value;doc.dispatchEvent(new Event('visibilitychange'));}};
}
test('secure display requests one lock, releases it on disconnect', async () => {
  const h = harness(); h.wake.setEnabled(true); await flush();
  assert.equal(h.wake.status,'active'); await h.wake.retry(); assert.equal(h.count,1);
  h.wake.setEnabled(false); await flush(); assert.equal(h.locks[0].released,true); assert.equal(h.wake.status,'inactive');
});
test('insecure or unsupported browser reports its limitation', async () => {
  const a=harness({secure:false}), b=harness({unsupported:true});
  a.wake.setEnabled(true); b.wake.setEnabled(true); await flush();
  assert.equal(a.wake.status,'insecure');assert.equal(b.wake.status,'unsupported');assert.equal(a.count,0);assert.equal(b.count,0);
});
test('visibility changes release and reacquire', async () => {
  const h=harness();h.wake.setEnabled(true);await flush();
  h.visibility('hidden');await flush();assert.equal(h.locks[0].released,true);assert.equal(h.wake.status,'released');
  h.visibility('visible');await flush();assert.equal(h.count,2);assert.equal(h.wake.status,'active');
});
test('OS release is recovered by the periodic retry', async () => {
  const h=harness();h.wake.setEnabled(true);await flush();await h.locks[0].release();
  assert.equal(h.wake.status,'released');await h.wake.retry();assert.equal(h.wake.status,'active');assert.equal(h.count,2);
});
test('denial is reported and a later retry may succeed', async () => {
  let attempts=0;const h=harness({request:()=>{if(++attempts===1)throw Error('denied');return sentinel()}});
  h.wake.setEnabled(true);await flush();assert.equal(h.wake.status,'denied');await h.wake.retry();assert.equal(h.wake.status,'active');
});
test('a late request cannot keep the screen awake after disconnect', async () => {
  let resolve;const h=harness({request:()=>new Promise(r=>resolve=r)});
  h.wake.setEnabled(true);h.wake.setEnabled(false);const s=sentinel();resolve(s);await flush();
  assert.equal(s.released,true);assert.equal(h.wake.status,'inactive');
});
