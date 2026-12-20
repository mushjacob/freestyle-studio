import test from 'node:test';
import assert from 'node:assert/strict';
import {flEffectMixOps,flEffectSlots} from './fl-room.js';
import {installFlLive} from './fl-live-ui.js';

test('a mix edit preserves the live plug-in state and explicitly resets to 100%',()=>{
 const effect={n:'Reverb',st:'ref',f:'VST3',m:.35},state={'mx/0/10':effect};
 const options={mixerTrack:0,slot:10,name:'Reverb',mix:1};
 assert.deepEqual(flEffectMixOps(state,options),[['mx/0/10',{...effect,m:1}]]);
 assert.equal(flEffectSlots(state,0)[9].mix,.35);
 for(const invalid of [{slot:0},{slot:11},{name:'EQ'},{mix:NaN},{mix:1.1},{mix:-1}]){
  assert.throws(()=>flEffectMixOps(state,{...options,...invalid}));
 }
 assert.throws(()=>flEffectMixOps({},options));
});
test('the FL rack shows mix from the room and uses the latest state reference on commit',async()=>{
 const events={},sent=[],errors=[],state={'mx/6/3':{n:'EQ',m:.25,st:'one'}};
 const room={state:()=>state,join:async()=>({}),onOps(){},sendOps:ops=>{sent.push(ops);return true;}};
 const knob={dataset:{slotMix:'2'},value:'60',addEventListener(type,fn){events[type]=fn;}};
 const host={querySelectorAll:s=>s==='[data-slot-mix]'?[knob]:[]};
 const ui=installFlLive({getRoom:()=>room,isFlProject:()=>true,$:s=>s==='#effect-rack'?host:null,esc:String,fail:error=>errors.push(error)});
 ui.sync();await Promise.resolve();
 assert.equal(ui.renderEffects({kind:'flInsert',fl:{insert:6}}),true);
 assert.match(host.innerHTML,/value="25" data-slot-mix="2"/);
 state['mx/6/3'].st='two';await events.change();
 assert.deepEqual(sent,[[['mx/6/3',{n:'EQ',m:.6,st:'two'}]]]);
 state['mx/6/3'].n='Filter';await events.change();
 assert.equal(sent.length,1);assert.equal(errors.length,1);
});

test('a second FL project acquires its own membership after the host reset',async()=>{
 let id='first';const joins=[];
 const room={state:()=>({}),join:async()=>{joins.push(id);return {};},onOps(){},sendOps(){}};
 const ui=installFlLive({getProjectId:()=>id,getRoom:()=>room,isFlProject:()=>true,$:()=>null});
 ui.sync();await Promise.resolve();ui.sync();
 id='second';ui.sync();await Promise.resolve();
 assert.deepEqual(joins,['first','second']);assert.equal(ui.room.joined,true);
});

// ---- an effect's bypass lamp follows what the room confirmed (QA run 2026-12-20, B9) ----
import {FlPendingWrites} from './fl-room.js';
const KEY='fx/5/0/enabled';
test('a bypass is pending until the server echoes it; FL Studio keeping another state overrules it',()=>{
 const writes=new FlPendingWrites();
 writes.sent(KEY,['EQ',0],['EQ',1]);
 assert.equal(writes.pending(KEY),true);
 // The page's own optimistic write says nothing.
 assert.deepEqual(writes.room({ops:[[KEY,['EQ',0]]],own:true,local:true},{[KEY]:['EQ',0]}),[]);
 assert.equal(writes.pending(KEY),true);
 // The echo: the room holds it.
 assert.deepEqual(writes.room({ops:[[KEY,['EQ',0]]],own:true},{[KEY]:['EQ',0]}).map(r=>r.outcome),['confirmed']);
 assert.equal(writes.pending(KEY),false);
 // FL Studio publishes that the effect is still on: the lamp follows the room and the person is told.
 assert.deepEqual(writes.room({ops:[[KEY,['EQ',1]]],own:false},{[KEY]:['EQ',1]}),[{key:KEY,outcome:'overruled',value:['EQ',1],previous:['EQ',1]}]);
 // After that the key is nobody's pending write: a later change from FL is just a change.
 assert.deepEqual(writes.room({ops:[[KEY,['EQ',0]]],own:false},{[KEY]:['EQ',0]}),[]);
});
test('another member confirming the same value is not an overrule; a reconnect that lost the write is',()=>{
 const writes=new FlPendingWrites();
 writes.sent(KEY,['EQ',0],['EQ',1]);
 assert.deepEqual(writes.room({ops:[[KEY,['EQ',0]]],own:false},{[KEY]:['EQ',0]}),[]);
 assert.equal(writes.pending(KEY),false);
 writes.sent(KEY,['EQ',0],['EQ',1]);
 assert.deepEqual(writes.room({reset:true},{[KEY]:['EQ',1]}).map(r=>r.outcome),['overruled']);
 writes.sent(KEY,['EQ',0],['EQ',1]);
 assert.deepEqual(writes.room({reset:true},{[KEY]:['EQ',0]}),[]);
});
test('an unconfirmed bypass expires with the value to put back; a confirmed or newer one does not',()=>{
 const writes=new FlPendingWrites();
 writes.sent(KEY,['EQ',0],['EQ',1]);
 assert.deepEqual(writes.expire(KEY,['EQ',0])?.previous,['EQ',1]);
 assert.equal(writes.expire(KEY,['EQ',0]),null);
 writes.sent(KEY,['EQ',0],['EQ',1]);writes.room({ops:[[KEY,['EQ',0]]],own:true},{});
 assert.equal(writes.expire(KEY,['EQ',0]),null);
 // A second click before the first timer: the first timer must not revert the second write.
 writes.sent(KEY,['EQ',0],['EQ',1]);writes.sent(KEY,['EQ',1],['EQ',0]);
 assert.equal(writes.expire(KEY,['EQ',0]),null);assert.equal(writes.pending(KEY),true);
});
test('the lamp is dimmed while pending, is put back with a toast when the room never confirms, and follows FL Studio',async()=>{
 const state={'mx/5/1':{n:'EQ',m:1}},sent=[],toasts=[],timers=[];let ops=null;
 const room={state:()=>state,join:async()=>({}),onOps(cb){ops=cb;return()=>{};},sendOps:batch=>{sent.push(batch);for(const [key,value]of batch)state[key]=value;return true;}};
 const buttons=new Map();
 const host={innerHTML:'',querySelector:()=>null,querySelectorAll(selector){
  if(selector!=='[data-fl-bypass]')return[];
  const button={dataset:{flBypass:'1'}};buttons.set('led',button);return[button];}};
 const ui=installFlLive({getRoom:()=>room,isFlProject:()=>true,$:s=>s==='#effect-rack'?host:null,esc:String,toast:m=>toasts.push(m),fail:e=>{throw e;},menu(){},
  later:(fn,ms)=>{timers.push({fn,ms});},confirmMs:6000,onRoomChange:()=>ui.renderEffects(row)});
 const row={kind:'flInsert',fl:{insert:5}};
 ui.sync();await Promise.resolve();await Promise.resolve();
 ui.renderEffects(row);
 assert.match(host.innerHTML,/aria-pressed="true"/);assert.doesNotMatch(host.innerHTML,/data-pending/);
 buttons.get('led').onclick();
 assert.deepEqual(sent,[[['fx/5/0/enabled',['EQ',0]]]]);
 assert.match(host.innerHTML,/data-pending="1"/,'dimmed until the room confirms');
 // The server echoes it: the lamp shows bypassed, undimmed.
 ops([['fx/5/0/enabled',['EQ',0]]],{own:true});
 assert.doesNotMatch(host.innerHTML,/data-pending/);assert.match(host.innerHTML,/aria-pressed="false"/);
 // FL Studio did not take it and publishes its own state: the lamp follows, with a word.
 state['fx/5/0/enabled']=['EQ',1];ops([['fx/5/0/enabled',['EQ',1]]],{own:false,from:'mac-1'});
 assert.match(host.innerHTML,/aria-pressed="true"/);assert.deepEqual(toasts,['FL Studio kept the effect on.']);
 timers.find(timer=>timer.ms===6000).fn();
 assert.equal(sent.length,1,'a confirmed write is not reverted when its timer fires');
 // A click the room never echoes is put back after the wait.
 timers.length=0;toasts.length=0;
 buttons.get('led').onclick();
 timers.find(timer=>timer.ms===6000).fn();
 assert.deepEqual(sent.at(-1),[['fx/5/0/enabled',['EQ',1]]]);
 assert.match(toasts[0],/EQ was not bypassed: the live room did not confirm it/);
 assert.match(host.innerHTML,/aria-pressed="true"/);assert.doesNotMatch(host.innerHTML,/data-pending/);
});
