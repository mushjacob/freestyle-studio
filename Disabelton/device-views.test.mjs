// A device on the screen shows the settings of its plug-in together with the other windows, and leaves them when it is read anew.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DeviceParamSession} from './abl-dev-params.js';
import {createKnobTurns} from './knob-turns.js';
import {applyPresetChoice} from './abl-dev-presets.js';

function device(){
 const turns=createKnobTurns(),watcher={parameters:[]};turns.view({key:'p',controller:watcher});let hold=null;
 const session=new DeviceParamSession({plugin:{index:0,instance_id:'one'},turns,load:async()=>{const wait=hold;hold=null;await wait;const controller={parameters:[]};controller.leaveViews=turns.view({key:'p',controller});return controller;}});
 return{session,views:()=>turns.others(watcher).length,later:()=>{let go;hold=new Promise(done=>go=done);return go;}};
}
test('read anew twenty times it is one view, and none when it is closed',async()=>{
 const d=device();for(let i=0;i<20;i++)await d.session.load({force:true});assert.equal(d.views(),1);d.session.close();assert.equal(d.views(),0);
});
test('two reads at once, and one that ends after the device was closed, leave nothing behind',async()=>{
 const d=device(),go=d.later(),slow=d.session.load(),quick=d.session.load({force:true});await quick;assert.equal(d.views(),1);go();await slow;assert.equal(d.views(),1);
 const late=d.later(),last=d.session.load({force:true});d.session.close();late();assert.equal(await last,null);assert.equal(d.views(),0);
});
test('a knob turned while another change is being confirmed is saved, and its Undo step knows how to write it',async()=>{
 const steps=[],sent=[],row={index:3,id:'time',name:'Time',stale:true},controller={parameters:[row],historyPreviewValues:null,parameterWriteValue:()=>undefined,parameterControl:(item,{shown=false}={})=>item.stale&&!shown?null:{form:'physical',value:350},liveParameter(){},queueParameter:async(plugin,index,value)=>{sent.push([index,value]);}};
 const session=new DeviceParamSession({plugin:{index:0,instance_id:'one'},turns:createKnobTurns(),load:async()=>controller,record:step=>{steps.push([step.form,step.before,step.after]);}});
 await session.load();await session.commit(3,135,{before:350});assert.deepEqual(sent,[[3,135]]);assert.deepEqual(steps,[['physical',350,135]]);
});
test('Undo and Redo of a program, again and again, leave no view behind, also when they are refused',async()=>{
 const turns=createKnobTurns(),watcher={parameters:[]};turns.view({key:'p',controller:watcher});let now=1;
 const read=()=>{const controller={parameters:[],snapshot:{current_program_index:now},program:async(plugin,to)=>{now=to;}};controller.leaveViews=turns.view({key:'p',controller});return controller;},shown=read();
 const step=await applyPresetChoice({controller:shown,plugin:{index:0},laneId:'l',choices:{kind:'program',current:1},value:2,reload:async()=>read()});
 for(let i=0;i<20;i++){await step.undo();assert.equal(now,1);await step.redo();assert.equal(now,2);}assert.equal(turns.others(watcher).length,1,'the device on the screen');
 now=7;await assert.rejects(step.undo(),/changed elsewhere/);assert.equal(turns.others(watcher).length,1);
});
