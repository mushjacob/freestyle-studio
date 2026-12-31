import test from 'node:test';
import assert from 'node:assert/strict';
import {carryFinished,carryKey,finishedClip,finishedClips,finishingChange} from './finished-clips.js';
import {savedLater} from './cloud-pattern-history.js';

const take=(extra={})=>({id:'take-1',laneId:'lane-1',startMs:0,durationSec:3.387,sourceDurationSec:3.387,audioSourceId:null,...extra}),done=extra=>take({durationSec:3.386667,sourceDurationSec:3.386667,audioSourceId:'src-1',...extra});

test('a clip is finished when it gets its source and its exact length, nothing else',()=>{
 assert.equal(finishedClip(take(),done()),true);assert.equal(finishedClip(take(),done({durationSec:2})),false);assert.equal(finishedClip(done(),done({audioSourceId:'src-2'})),false);assert.equal(finishedClip(take(),take()),false);assert.equal(finishedClip(take(),done({id:'other'})),false);assert.equal(finishedClip(undefined,done()),false);
 assert.deepEqual([...finishedClips({clips:[take(),take({id:'b'})]},{clips:[done(),take({id:'b'})]}).keys()],['take-1']);
 assert.equal(finishingChange('cloudRaw/audioSourceId',null,'src-1'),true);assert.equal(finishingChange('length',6.774,6.773334),true);assert.equal(finishingChange('start',0,4),false);assert.equal(finishingChange('name','A','B'),false);
});
test('retained Undo sides carry the finished values; a trimmed length stays',()=>{
 const clips=new Map([['take-1',{from:take(),to:done()}]]),side=(row,duration)=>({clipId:'take-1',geometry:{start_ms:0,duration_sec:duration,audio_offset_sec:0},canonical:{...row,durationSec:duration},metadata:{id:'take-1',sourceDurationSec:3.387,audioSourceId:null}});
 const entry={kind:'audio',clipId:'take-1',before:side(take(),3.387),after:side(take(),1.5)};carryFinished(entry,clips);
 assert.equal(entry.before.geometry.duration_sec,3.386667);assert.equal(entry.before.canonical.durationSec,3.386667);assert.equal(entry.after.geometry.duration_sec,1.5);assert.equal(entry.after.canonical.durationSec,1.5);
 for(const at of [entry.before,entry.after]){assert.equal(at.metadata.audioSourceId,'src-1');assert.equal(at.metadata.sourceDurationSec,3.386667);assert.equal(at.canonical.audioSourceId,'src-1');}
});
test('Undo keeps working when Freestyle finishes a take, also together with a channel that gets its track',()=>{
 const view=(raw,{name='Take',laneId='lane-l'}={})=>({outside:{audioClips:[{cloudId:raw.id,name,start:0,length:raw.durationSec*2,cloudRaw:raw}]},patterns:[{id:'p',serialized:{sources:[{id:'plugin:labs',kind:'plugin',laneId}]}}]});
 const both=savedLater(view(take(),{laneId:''}),view(done()));assert.deepEqual([...both.clips.keys()],['take-1']);assert.deepEqual([...both.links],[['plugin:labs','lane-l']]);
 assert.equal(savedLater(view(take()),view(done(),{name:'Renamed'})),null);assert.equal(savedLater(view(take()),view(done({startMs:500}))),null);assert.equal(savedLater(view(take()),view(take())),null);
});
test('the key Freestyle finds in the first take is no edit; a key someone changes is',()=>{
 const view=key=>({savedMetadata:{key,scale:key&&'major'},outside:{bpm:120},patterns:[]});
 assert.ok(savedLater(view(null),view('C')));assert.ok(savedLater(view('C'),view(null)));assert.equal(savedLater(view('C'),view('D')),null);
 assert.deepEqual(carryKey({key:null,scale:null,bpm:1},{key:'C',scale:'major',bpm:2}),{key:'C',scale:'major',bpm:1});assert.deepEqual(carryKey({key:'A',scale:'minor'},{key:'C',scale:'major'}),{key:'A',scale:'minor'});
});
