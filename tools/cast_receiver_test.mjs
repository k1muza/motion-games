import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const NS='urn:x-cast:com.motiongames.display';
const code=readFileSync(new URL('../cast_receiver/receiver.js',import.meta.url),'utf8');
function harness(){
  const events={}, listeners={}, sent=[], packets=[], senders=new Set(), timers=new Map();
  let id=0, connected=0, disconnected=0, stopped=0, options;
  const context={
    addCustomMessageListener(n,fn){listeners[n]=fn},
    addEventListener(n,fn){events[n]=fn},
    sendCustomMessage(n,s,p){sent.push(JSON.parse(JSON.stringify({n,s,p})))},
    getSenders(){return [...senders].map(id=>({id}))},
    start(o){options=o}, stop(){stopped++},
  };
  const window={cast:{framework:{
    CastReceiverContext:{getInstance:()=>context}, CastReceiverOptions:function(){},
    system:{EventType:{SENDER_CONNECTED:'join',SENDER_DISCONNECTED:'leave'},MessageType:{JSON:'json'}},
  }}};
  runInNewContext(code,{window,setTimeout(fn){timers.set(++id,fn);return id},clearTimeout(n){timers.delete(n)}});
  const transport=window.motionTransport;
  transport.start({connected:()=>connected++,disconnected:()=>disconnected++,packet:p=>packets.push(p)});
  return {transport,sent,packets,options,get connected(){return connected},get disconnected(){return disconnected},get stopped(){return stopped},
    join(s){senders.add(s);events.join({senderId:s})},
    leave(s){senders.delete(s);events.leave({senderId:s})},
    receive(s,data){listeners[NS]({senderId:s,data})},
    expire(){for(const fn of [...timers.values()])fn()},
  };
}
const game={type:'game',game:'tennis',revision:1};
test('registers a custom receiver and requests state from a sender',()=>{
  const h=harness();assert.equal(h.options.customNamespaces[NS],'json');assert.equal(h.options.disableIdleTimeout,true);
  h.join('phone');assert.deepEqual(h.sent.at(-1),{n:NS,s:'phone',p:{type:'sync'}});
  h.receive('phone',JSON.stringify(game));assert.equal(h.connected,1);assert.equal(h.packets[0].game,'tennis');
  h.transport.send({type:'rtt',ms:7});assert.equal(h.sent.at(-1).s,'phone');
});
test('rejects malformed input and commands from non-owner senders',()=>{
  const h=harness();h.join('first');h.join('other');
  h.receive('first','broken');h.receive('first',{type:'motion'});h.receive('first',{type:'game',game:'unknown',revision:0});
  assert.equal(h.packets.length,0);assert.equal(h.connected,0);
  h.receive('first',game);h.receive('other',{type:'motion',x:1});h.receive('other',{type:'ended'});
  h.receive('first',{type:'motion',shot:{id:2}});assert.equal(h.packets.length,2);assert.equal(h.disconnected,0);
});
test('recovers when replacement sender connects before old disconnect',()=>{
  const h=harness();h.join('old');h.receive('old',game);h.join('new');h.receive('new',game);
  assert.equal(h.connected,1);h.leave('old');assert.equal(h.disconnected,1);
  assert.deepEqual(h.sent.at(-1),{n:NS,s:'new',p:{type:'sync'}});
  h.receive('new',game);assert.equal(h.connected,2);h.transport.send({type:'ping',t:1});assert.equal(h.sent.at(-1).s,'new');
});
test('stopping casting releases the owner and idle receiver closes',()=>{
  const h=harness();h.join('phone');h.receive('phone',game);h.expire();assert.equal(h.stopped,0);
  h.receive('phone',{type:'ended'});assert.equal(h.disconnected,1);h.expire();assert.equal(h.stopped,1);
});
