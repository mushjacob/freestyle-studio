/** A copy of an audio clip: always one step of Undo, and with the volume curve that was drawn on the clip. */
import test from 'node:test';import assert from 'node:assert/strict';
import {AudacityRangeEdits} from './audacity-range-view.js';
const point=(timeSec,value)=>({timeSec,value,curve:'linear',tension:0}),clip={id:'one',cloudId:'one',offsetKnown:true};
const curve=more=>({id:'e',clipId:'one',revision:3,persisted:true,target:{kind:'clip_gain'},valueType:'continuous',defaultValue:.25,points:[point(0,0),point(2,.25)],...more});
function rig({state={status:'pending'},listed=curve(),write=()=>({ok:true})}={}){
 const calls=[],sent=[],warnings=[],session={rawProject:{clips:[{id:'one',startMs:1000,durationSec:2,audioOffsetSec:.5}]},call:async(name,args)=>{calls.push([name,args]);return name==='list_automation'?{envelopes:listed?[listed]:[]}:write();}};
 const w={selection:{start:0,end:0},getProject:()=>({cloud:{projectId:'p'}}),engine:{session,onStatus(){}},envelopeView:{waveformState:()=>state,reload:async()=>{}}};
 const edits=Object.assign(Object.create(AudacityRangeEdits.prototype),{w,past:new Map(),future:new Map(),captureContext:()=>({projectId:'p'}),assertContext(){},warn:text=>warnings.push(text),historyOps:async(entry,direction)=>{sent.push([direction,entry.forwardOps]);return true;}});
 return{edits,calls,sent,warnings,steps:()=>edits.stack(edits.past,'p')};
}
test('the waveform is not here yet: the copy is a step of its own all the same',async()=>{
 const t=rig({listed:curve({persisted:false})});await t.edits.duplicate(clip);
 assert.equal(t.steps().length,1);assert.equal(t.steps()[0].label,'Duplicate');const [op]=t.sent[0][1];assert.deepEqual([op.op,op.source_id,op.start_ms,op.duration_sec,op.audio_offset_sec],['insert','one',3000,2,.5]);assert.deepEqual(t.calls.map(([name])=>name),['list_automation'],'no curve was drawn: none is written');
});
test('a drawn curve is written to the copy, as a new one',async()=>{
 for(const state of [{status:'ready',envelope:curve()},{status:'pending'}]){
  const t=rig({state});await t.edits.duplicate(clip);const made=t.sent[0][1][0].id,[name,args]=t.calls.at(-1);assert.notEqual(name,'list_automation');
  assert.equal(args.target?.clip_id??args.target?.clipId??args.clip_id,made);assert.deepEqual(args.points.map(row=>[row.timeSec,row.value]),[[0,0],[2,.25]]);assert.equal(args.envelope_id,undefined);assert.equal(t.steps().length,1);
 }
});
test('the curve cannot be saved: the copy stays, with its Undo, and it is said',async()=>{
 const t=rig({write:()=>{throw new Error('No.');}});await t.edits.duplicate(clip);assert.equal(t.steps().length,1);assert.match(t.warnings[0],/without its volume curve \(No\.\)/);
});
test('Freestyle gave the copy its curve already: that is no failure, and the curve is read',async()=>{
 const t=rig({write:()=>{throw Object.assign(new Error('There is one.'),{code:'automation_exists',status:409});}});let reads=0;t.edits.w.envelopeView.reload=async()=>{reads+=1;};
 await t.edits.duplicate(clip);assert.deepEqual(t.warnings,[]);assert.equal(reads,1);assert.equal(t.steps().length,1);
});
test('another conflict is still said',async()=>{
 const t=rig({write:()=>{throw Object.assign(new Error('Changed.'),{code:'revision_conflict',status:409});}});await t.edits.duplicate(clip);assert.match(t.warnings[0],/without its volume curve/);
});
