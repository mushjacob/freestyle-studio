// Undo of a trim, a move or a split compares the project with what the edit left. What Freestyle works out by itself is nobody's edit.
import test from 'node:test';
import assert from 'node:assert/strict';
import {sameHistoryState} from './audacity-import-history.js';
import {sameClipboardState} from './audacity-clipboard.js';
import {AudacityGeometryHistory} from './audacity-geometry-history.js';

const curve=(clipId,end,more={})=>({id:null,clipId,persisted:false,revision:0,target:{kind:'clip_gain'},points:[{timeSec:0,value:.25,curve:'linear'},{timeSec:end,value:.25,curve:'linear'}],...more});
const state=(durationSec,...envelopes)=>({project:{id:'p',lanes:[{id:'l'}],clips:[{id:'c',laneId:'l',startMs:0,durationSec,audioOffsetSec:0,audioSourceId:'s',sourceDurationSec:2.34}],placements:[]},placements:[],envelopes});
const same=(now,then)=>[sameHistoryState(now,then,{ids:['c']}),sameHistoryState(now,then),sameClipboardState(then,now)];
test('the curve nobody drew ends where the clip ends: trimmed and waited, the trim can be undone',()=>{
 assert.deepEqual(same(state(1.64,curve('c',1.64)),state(1.64,curve('c',2.34))),[true,true,true]);
 assert.deepEqual(same(state(1.64,curve('c',1.64)),state(1.64)),[true,true,true],'a clip that had none yet');
});
test('a drawn curve that changed, came or went is an edit, and so is another length',()=>{
 const drawn=(value,end=2.34)=>curve('c',end,{id:'e',persisted:true,points:[{timeSec:0,value,curve:'linear'},{timeSec:end,value:.25,curve:'linear'}]});
 assert.deepEqual(same(state(1.64,drawn(.1)),state(1.64,drawn(.1))),[true,true,true]);
 assert.deepEqual(same(state(1.64,drawn(.1)),state(1.64,drawn(.2))),[false,false,false]);
 assert.deepEqual(same(state(1.64,drawn(.1)),state(1.64,curve('c',2.34))),[false,false,false]);
 assert.deepEqual(same(state(1.64,curve('c',1.64)),state(1.64,drawn(.1))),[false,false,false]);
 assert.deepEqual(same(state(1.5,curve('c',1.5)),state(1.64,curve('c',2.34))),[false,false,false]);
});
test('a take trimmed before its source arrived: the source brings its own length, the trim can be undone, another length cannot pass',()=>{
 const take=(durationSec,more)=>{const s=state(durationSec,curve('c',durationSec));Object.assign(s.project.clips[0],more);return s;};
 const waiting={audioSourceId:null,sourceDurationSec:2.082},arrived={audioSourceId:'s',sourceDurationSec:1.3854};
 assert.deepEqual(same(take(1.3854,arrived),take(1.3854,waiting)),[true,true,true]);
 assert.deepEqual(same(take(1.3854,arrived),take(2.082,waiting)),[false,false,false]);
 assert.deepEqual(same(take(1.3854,arrived),take(1.3854,{audioSourceId:'s',sourceDurationSec:2.082})),[false,false,false],'the source did not arrive now');
});
test('a clip is moved right after the mixer was used: a level read back rounded is not in its way, another clip or the tempo is',async()=>{
 const context={projectId:'p'},history=new AudacityGeometryHistory({engine:{},clipboard:{context:()=>context,assertContext(){}}}),sent=[],kinds=[];
 Object.assign(history,{baseline:async()=>structuredClone(state(2)),execute:async record=>{sent.push(...record.operations);}});history.w.recordOwnedHistory=kind=>kinds.push(kind);
 const project=(start,more={},level={})=>({id:'p',bpm:120,clips:[],channels:[{id:'l',laneId:'l',name:'LABS',volume:.6299999952316284,pan:0,mute:false,...level}],audioClips:[{id:'c',cloudId:'c',laneId:'l',track:0,start,length:4,offset:0,offsetKnown:true}],...more});
 assert.equal(await history.commit(project(0),project(4,{},{volume:.63,pan:.41,mute:true})),true);assert.deepEqual(sent.map(row=>[row.op,row.id,row.start_ms,row.duration_sec]),[['update','c',2000,2]]);assert.deepEqual(kinds,['geometry']);
 for(const more of [{bpm:121},{channels:[]},{clips:[{id:'x'}]}])await assert.rejects(history.commit(project(0),project(4,more)),/separately from other project edits/);assert.equal(sent.length,1);
});
