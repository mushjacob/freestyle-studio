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
