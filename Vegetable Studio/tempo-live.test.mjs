/** The tempo field streams its value while it is dragged (tempo-control.js `onLive`), so a live FL Studio follows the
 *  drag instead of hearing one value a second and a half after the release (QA run 2026-12-20, B8). */
import test from 'node:test';
import assert from 'node:assert/strict';
import {attachTempoControl} from './tempo-control.js';
import {throttleInput} from './live-input-throttle.js';

function field(bpm){
 const handlers={};
 const input={value:String(bpm),disabled:false,dataset:{},ownerDocument:{activeElement:null},
  addEventListener(type,fn){handlers[type]=fn;},removeEventListener(){},setPointerCapture(){},releasePointerCapture(){}};
 const fire=(type,event={})=>handlers[type]({pointerId:1,button:0,preventDefault(){},stopPropagation(){},...event});
 return {input,fire};
}
test('a drag reports every value as it moves and the committed value last, before the save',()=>{
 const {input,fire}=field(130),order=[];let bpm=130;
 attachTempoControl(input,{getBpm:()=>bpm,setBpm:value=>{order.push(['save',value]);bpm=value;},onLive:(value,{final})=>order.push([final?'final':'live',value])});
 fire('pointerdown',{clientY:100});
 assert.equal(input.dataset.dragging,'1','held against project updates while dragged');
 fire('pointermove',{clientY:96});fire('pointermove',{clientY:96});fire('pointermove',{clientY:88});fire('pointermove',{clientY:80});
 assert.deepEqual(order,[['live',131],['live',133],['live',135]],'one report per new value');
 fire('pointerup',{clientY:80});
 assert.deepEqual(order.slice(3),[['final',135],['save',135]]);
 assert.equal(input.dataset.dragging,undefined);
});
test('a drag that ends where it began, or is cancelled, puts the live DAW back on the starting tempo and saves nothing',()=>{
 for(const end of ['pointerup','pointercancel']){
  const {input,fire}=field(130),order=[];
  attachTempoControl(input,{getBpm:()=>130,setBpm:value=>order.push(['save',value]),onLive:(value,{final})=>order.push([final?'final':'live',value])});
  fire('pointerdown',{clientY:100});fire('pointermove',{clientY:92});
  if(end==='pointerup')fire('pointermove',{clientY:100});
  fire(end,{clientY:100});
  assert.deepEqual(order.at(-1),['final',130],end);
  assert.equal(order.some(([kind])=>kind==='save'),false,end);
  assert.equal(input.value,'130');assert.equal(input.dataset.dragging,undefined);
 }
 // A press without movement reports nothing at all.
 const {input,fire}=field(130),order=[];
 attachTempoControl(input,{getBpm:()=>130,setBpm:()=>order.push('save'),onLive:()=>order.push('live')});
 fire('pointerdown',{clientY:100});fire('pointerup',{clientY:100});
 assert.deepEqual(order,[]);
});
test('wheel steps are reported as final values',()=>{
 const {input,fire}=field(130),order=[];let bpm=130;
 attachTempoControl(input,{getBpm:()=>bpm,setBpm:value=>{bpm=value;},onLive:(value,{final})=>order.push([final,value])});
 fire('wheel',{deltaY:-1});fire('wheel',{deltaY:1,shiftKey:true});
 assert.deepEqual(order,[[true,131],[true,130.99]]);
});
test('streamed through the 32 ms throttle a one-second drag sends at most 32 ops and always the last value',()=>{
 let t=0;const timers=[],sent=[];
 const live=throttleInput(value=>sent.push(value),32,()=>t,(fn,ms)=>{const timer={fn,at:t+ms};timers.push(timer);return timer;},timer=>{const i=timers.indexOf(timer);if(i>=0)timers.splice(i,1);});
 const {input,fire}=field(130);let bpm=130;
 attachTempoControl(input,{getBpm:()=>bpm,setBpm:value=>{bpm=value;},onLive:(value,{final})=>{live(value);if(final)live.flush();}});
 fire('pointerdown',{clientY:400});
 for(let i=1;i<=120;i++){t=i*1000/120;fire('pointermove',{clientY:400-i*2});while(timers.length&&timers[0].at<=t)timers.shift().fn();}
 fire('pointerup',{clientY:160});
 assert.ok(sent.length>=25&&sent.length<=33,`sent ${sent.length}`);
 assert.equal(sent.at(-1),190);
 for(let i=1;i<sent.length;i++)assert.ok(sent[i]>sent[i-1]);
});
