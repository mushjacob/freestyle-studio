// The clip that follows its pattern's length, and the tempo a microphone take must not change.
import test from 'node:test';
import assert from 'node:assert/strict';
import {withoutObservedSavedState} from './cloud-history-observed.js';
import {AGAIN_MS,clipMs,clipShows,historyFree,saveClipLengths,tempoToKeep} from './clip-follow.js';

test('the tempo changed between the two saves: the same clip at the new tempo is still the whole pattern',()=>{
 const row={durationMs:2034};assert.equal(clipShows(row,4,118),true);assert.equal(clipShows(row,4,120),false);assert.equal(clipMs(16,118),8136);assert.equal(clipShows({durationMs:2000},4,120),true);
 for(const other of [{durationMs:1500},{durationMs:2000,windowMs:2000},{durationMs:2000,offsetMs:10},{durationMs:2000,repeatCount:2}])assert.equal(clipShows(other,4,120),false,'a clip somebody cut or repeated keeps its length');
 assert.equal(clipShows(undefined,4,120),false);
});
test('the clip follows after the microphone take is saved, not never',async()=>{
 let time=0,waits=0;const history={externalPending:{}},options={now:()=>time,sleep:async ms=>{time+=ms;if(++waits===30)history.externalPending=null;}};
 assert.equal(await historyFree(history,()=>true,options),true);assert.equal(waits,30);
 history.externalPending={};let left=5;assert.equal(await historyFree(history,()=>--left>0,{now:()=>time,sleep:async ms=>{time+=ms;}}),false,'the project was closed');
 assert.equal(await historyFree(history,()=>true,{limitMs:1000,now:()=>time,sleep:async ms=>{time+=ms;}}),false);assert.equal(await historyFree({},()=>true),true);
});
test('a voice alone may set the tempo of a new project; notes keep theirs',()=>{
 const empty={bpm:120,patterns:[{notes:{},steps:{}}]},raw={bpmSource:'default'};
 assert.equal(tempoToKeep(raw,empty),null);assert.equal(tempoToKeep(raw,empty,{notes:true}),120);
 assert.equal(tempoToKeep(raw,{bpm:120,patterns:[{notes:{a:[{start:0}]}}]}),120);assert.equal(tempoToKeep(raw,{bpm:90,patterns:[{notes:{},steps:{kick:{0:true}}}]}),90);
 for(const bpmSource of ['set','backing',undefined])assert.equal(tempoToKeep({bpmSource},empty,{notes:true}),null);
});
/** Freestyle's side: one clip of 2000 ms at 120. `refuse(kind,number)` answers with an error for that read or write. */
function saved({refuse=()=>null,bpm=120,rows=[{id:'a',durationMs:2000}]}={}){
 const state={bpm,placements:rows,writes:0,reads:0,waits:[]},fail=(status,more={})=>Object.assign(new Error('refused'),{status,explicitRejection:status<500,...more});state.fail=fail;
 state.options={bpm:120,sleep:async ms=>{state.waits.push(ms);},read:async()=>{const error=refuse('read',++state.reads,state);if(error)throw error;return structuredClone({bpm:state.bpm,placements:state.placements});},
  write:async({row,ms})=>{const error=refuse('write',++state.writes,state);if(error&&!error.applied)throw error;state.placements.find(entry=>entry.id===row.id).durationMs=ms;if(error)throw error;}};return state;
}
const four=[{placementId:'a',from:4,to:16}];
test('too many requests: a length that was saved stays a step of Undo, also when the read after it is refused',async()=>{
 const one=saved({refuse:(kind,number,state)=>kind==='read'&&number>1?state.fail(429,{code:'rate_limited'}):null});
 assert.deepEqual(await saveClipLengths(four,'to',one.options),{clips:1,side:'to'});assert.equal(one.placements[0].durationMs,8000);assert.equal(one.writes,1);assert.deepEqual(one.waits,AGAIN_MS);
});
test('a refused write goes out again on the project as it is then: 429 after the pause Freestyle asks for, 412 at the new tempo',async()=>{
 const many=saved({refuse:(kind,number,state)=>kind==='write'&&number===1?state.fail(429,{retryAfterSec:2}):null});await saveClipLengths(four,'to',many.options);assert.equal(many.placements[0].durationMs,8000);assert.equal(many.writes,2);assert.deepEqual(many.waits,[2000]);
 const moved=saved({refuse:(kind,number,state)=>{if(kind!=='write'||number>1)return null;Object.assign(state,{bpm:118});state.placements[0].durationMs=2034;return state.fail(412);}});await saveClipLengths(four,'to',moved.options);assert.equal(moved.placements[0].durationMs,8136);
});
test('what an error says: nothing was sent, or it is not known',async()=>{
 const error=async state=>{try{await saveClipLengths(four,'to',state.options);}catch(caught){return[caught.dispatched,caught.operationUncertain,state.writes];}return null;};
 assert.deepEqual(await error(saved({rows:[{id:'a',durationMs:3000}]})),[false,false,0],'somebody else changed it');assert.deepEqual(await error(saved({refuse:(kind,number,state)=>kind==='read'?state.fail(500):null})),[false,false,0]);
 assert.deepEqual(await error(saved({refuse:(kind,number,state)=>kind==='write'?state.fail(422):null})),[false,false,1]);assert.deepEqual(await error(saved({refuse:(kind,number,state)=>kind==='write'?state.fail(504,{applied:true}):null})),[undefined,true,1]);
 const two=saved({rows:[{id:'a',durationMs:2000},{id:'b',durationMs:2000}],refuse:(kind,number,state)=>kind==='write'&&number===2?state.fail(422):null});let half=null;try{await saveClipLengths([...four,{placementId:'b',from:4,to:16}],'to',two.options);}catch(caught){half=caught.operationUncertain;}assert.equal(half,true,'one of two');
});
test('that the tempo counts as chosen now is no change of the project for Undo, another tempo is',()=>{
 const seen=raw=>JSON.stringify(withoutObservedSavedState(raw));assert.equal(seen({bpm:120,bpmSource:'default'}),seen({bpm:120,bpmSource:'set'}));assert.notEqual(seen({bpm:120,bpmSource:'default'}),seen({bpm:118,bpmSource:'set'}));
});
test('the clip follows after the longer pattern is saved, not beside it',async()=>{
 let waits=0;const history={externalPending:null},unsaved=()=>waits<3;assert.equal(await historyFree(history,()=>true,{unsaved,sleep:async()=>{waits++;}}),true);assert.equal(waits,3);
 assert.equal(await historyFree(history,()=>waits<5,{unsaved:()=>true,sleep:async()=>{waits++;}}),false,'the project was left');
});
