/** Undo in a large project (studio-api-adapter.js completeProject, cloud-placement-history.js): getProject holds at most 40 lanes,
 * 50 patterns and 100 placements and its counts stop one above that. With the lists read to the end, the counts have to say so
 * too: Undo compares them, and refused to bring a deleted region back. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {completeProject} from './studio-api-adapter.js';
import {placementProtectedProject,placementCreationBody} from './cloud-placement-history.js';

const rows=(kind,count)=>Array.from({length:count},(_,index)=>({id:`${kind}-${index}`}));
const lists=()=>({lanes:rows('lane',42),clips:rows('clip',7),patterns:rows('pattern',63),placements:rows('placement',122)});
const project=()=>({id:'p1',counts:{lanes:41,clips:7,patterns:51,placements:101},truncated:{lanes:true,patterns:true,placements:true,saves:true},lanes:rows('lane',40),clips:rows('clip',7),patterns:rows('pattern',50),placements:rows('placement',100)});

test('the counts of a large project are those of its complete lists',()=>{
 const whole=completeProject(project(),lists());
 assert.deepEqual(whole.counts,{lanes:42,clips:7,patterns:63,placements:122});assert.equal(whole.placements.length,122);
 assert.deepEqual(whole.truncated,{lanes:false,clips:false,patterns:false,placements:false,saves:true},'what was not read stays as it was');
});
test('nothing is made up: a total that Freestyle did not send stays away',()=>{
 const raw=project();raw.counts={placements:101,saves:3};assert.deepEqual(completeProject(raw,lists()).counts,{placements:122,saves:3});
 delete raw.counts;assert.equal('counts' in completeProject(raw,lists()),false);
});
test('a region of a large project can be kept for Undo',()=>{
 const saved={cloud:{projectId:'p1',rawProject:{...project(),...lists(),truncated:{}}}};
 assert.throws(()=>placementProtectedProject(saved,'placement-5'),/counts/,'the capped totals were the refusal');
 const raw=project();saved.cloud.rawProject=completeProject({...raw,truncated:{lanes:true,patterns:true,placements:true}},lists());
 const kept=placementProtectedProject(saved,'placement-5');assert.equal(kept.placements.length,121);assert.equal(kept.counts.placements,121);
});
test('gain and tempo of a region do not stand in the way unless a new region cannot carry them',()=>{
 const row={id:'a',patternId:'p',laneId:'l',name:'Pattern 1',busId:'master',startMs:0,offsetMs:0,durationMs:2000,repeatCount:1,windowMs:null,loopDurationMs:2000,muted:false,soloed:false,loopPhaseMs:0,sourceBusOverrides:{}};
 const body=extra=>placementCreationBody({canonical:{...row,...extra}});
 const plain=body({});
 assert.deepEqual(body({gain:1,timingBpm:null}),plain);assert.deepEqual(body({gain:null}),plain);
 assert.throws(()=>body({gain:.5}));assert.throws(()=>body({timingBpm:140}));
});
