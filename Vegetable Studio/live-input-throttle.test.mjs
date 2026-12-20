import test from 'node:test';
import assert from 'node:assert/strict';
import {throttleInput} from './live-input-throttle.js';

test('slider ops: one per 32 ms while dragging, the final value always sent', () => {
 let t=0;const timers=[];const sent=[];
 const send=throttleInput(v=>sent.push(v),32,()=>t,(f,ms)=>{const h={f,at:t+ms};timers.push(h);return h;},h=>{const i=timers.indexOf(h);if(i>=0)timers.splice(i,1);});
 for(let i=0;i<=60;i++){t=i*1000/60;send(i);while(timers.length&&timers[0].at<=t)timers.shift().f();}
 assert.ok(sent.length<=33&&sent.length>=25,`sent ${sent.length}`);
 send.flush();
 assert.equal(sent.at(-1),60);
 const before=sent.length;send.flush();assert.equal(sent.length,before);
});
