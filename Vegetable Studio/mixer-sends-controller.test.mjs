import test from 'node:test';
import assert from 'node:assert/strict';
import {createSendsController} from './mixer-sends-controller.js';
import {sendsAfter} from './mixer-sends.js';

const src={kind:'lane',id:'l1',name:'Lead'},dst={kind:'bus',id:'fx',name:'Verb'};
function rig(initial=[],options={}){
 const st={sends:initial,calls:[],steps:[]};
 const api={
  async put({laneId,busId,level,preFader}){if(st.refuse)throw new Error('refused');st.calls.push(['put',laneId,busId,level,preFader]);return{send:{laneId,busId,level,preFader}};},
  async remove({laneId,busId}){st.calls.push(['remove',laneId,busId]);return{previous:null};}};
 let ctl;ctl=createSendsController({api,getSends:()=>st.sends,applyOp:op=>{st.sends=sendsAfter(st.sends,op);},history:{context:()=>'ctx',recordExternalStep:step=>{st.steps.push(step);return true;}},...options});
 return{st,ctl};
}
test('toggle adds a post-fader 100% send as one undo step; undo removes, redo re-adds',async()=>{
 const{st,ctl}=rig();
 assert.equal((await ctl.toggle({source:src,destination:dst})).action,'added');
 assert.deepEqual(st.calls,[['put','l1','fx',1,false]]);assert.equal(st.sends.length,1);assert.equal(st.steps.length,1);assert.equal(st.steps[0].label,'Route Lead → Verb');assert.equal(st.steps[0].scope,'ctx');
 await st.steps[0].undo();assert.equal(st.sends.length,0);await st.steps[0].redo();assert.deepEqual(st.sends,[{laneId:'l1',busId:'fx',level:1,preFader:false}]);
});
test('toggle on a routed lane removes it; undo restores level and tap',async()=>{
 const{st,ctl}=rig([{laneId:'l1',busId:'fx',level:0.4,preFader:true}]);
 assert.equal((await ctl.toggle({source:src,destination:dst})).action,'removed');assert.equal(st.sends.length,0);
 await st.steps[0].undo();assert.deepEqual(st.calls.at(-1),['put','l1','fx',0.4,true]);assert.deepEqual(st.sends,[{laneId:'l1',busId:'fx',level:0.4,preFader:true}]);
});
test('level and tap changes are single guarded steps',async()=>{
 const{st,ctl}=rig([{laneId:'l1',busId:'fx',level:1,preFader:false}]);
 await ctl.setLevel({source:src,destination:dst,level:1.5});assert.deepEqual(st.calls.at(-1),['put','l1','fx',1.5,false]);
 await ctl.setPreFader({source:src,destination:dst,preFader:true});assert.deepEqual(st.calls.at(-1),['put','l1','fx',1.5,true]);assert.equal(st.steps.length,2);
 await st.steps[1].undo();assert.equal(st.sends[0].preFader,false);
 await st.steps[0].undo();assert.deepEqual(st.sends,[{laneId:'l1',busId:'fx',level:1,preFader:false}]);
 await assert.rejects(st.steps[1].redo(),{code:'studio_send_history_conflict'});// live no longer matches the state before step 1
});
test('an unchanged level writes nothing; a missing send rejects without dispatch',async()=>{
 const{st,ctl}=rig([{laneId:'l1',busId:'fx',level:1,preFader:false}]);
 assert.equal((await ctl.setLevel({source:src,destination:dst,level:1})).action,'unchanged');assert.equal(st.calls.length,0);
 const none=rig();await assert.rejects(none.ctl.setLevel({source:src,destination:dst,level:.5}),{code:'studio_send_history_conflict'});assert.equal(none.st.calls.length,0);
});
test('a stale undo dispatches nothing',async()=>{
 const{st,ctl}=rig();await ctl.toggle({source:src,destination:dst});st.sends=[];
 await assert.rejects(st.steps[0].undo(),{code:'studio_send_history_conflict',dispatched:false});assert.equal(st.calls.length,1);
});
test('changes right after each other show at once and are saved in order, each with its own place in the Undo list',async()=>{
 let open,place=0,press=0;const gate=new Promise(resolve=>{open=resolve;}),painted=[],{st,ctl}=rig([],{turn:async()=>{const mine=++place;await gate;return{number:mine,after:null};},presses:()=>press,paint:()=>painted.push(ctl?.shown().map(send=>send.level).join())});
 const all=[ctl.toggle({source:src,destination:dst}),ctl.setLevel({source:src,destination:dst,level:.5}),ctl.setPreFader({source:src,destination:dst,preFader:true})];
 assert.deepEqual(ctl.shown(),[{laneId:'l1',busId:'fx',level:.5,preFader:true}]);assert.deepEqual(painted,['1','0.5','0.5']);assert.equal(st.calls.length,0);assert.equal(ctl.busy,true);
 press=1;assert.equal(ctl.busyBefore(1),true,'an Undo pressed now waits for them');open();await Promise.all(all);
 assert.deepEqual(st.calls,[['put','l1','fx',1,false],['put','l1','fx',.5,false],['put','l1','fx',.5,true]]);assert.deepEqual(st.steps.map(step=>step.place.number),[1,2,3]);assert.equal(ctl.busy,false);
 const later=ctl.toggle({source:src,destination:dst});assert.equal(ctl.busyBefore(1),false,'what is done after the press does not hold it up');assert.deepEqual(ctl.shown(),[]);await later;assert.deepEqual(st.sends,[]);
});
test('a refused send goes back to what is saved, and its level is not written on its own',async()=>{
 const{st,ctl}=rig();st.refuse=true;const add=ctl.toggle({source:src,destination:dst}),level=ctl.setLevel({source:src,destination:dst,level:.5});assert.equal(ctl.shown()[0].level,.5);
 await assert.rejects(add,/refused/);st.refuse=false;await assert.rejects(level,{code:'studio_send_history_conflict'});assert.deepEqual(ctl.shown(),[]);assert.deepEqual(st.calls,[]);assert.equal(st.steps.length,0);
});
