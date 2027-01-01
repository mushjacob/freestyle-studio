import test from 'node:test';
import assert from 'node:assert/strict';
import {carryFinished,carryKey,finishedClip,finishedClips,finishingChange} from './finished-clips.js';
import {finishedMeanwhile,savedLater} from './cloud-pattern-history.js';

const take=(extra={})=>({id:'take-1',laneId:'lane-1',startMs:0,durationSec:3.387,sourceDurationSec:3.387,audioSourceId:null,...extra}),done=extra=>take({durationSec:3.386667,sourceDurationSec:3.386667,audioSourceId:'src-1',...extra});

test('a clip is finished when it gets its source and its exact length, nothing else',()=>{
 assert.equal(finishedClip(take(),done()),true);assert.equal(finishedClip(take(),done({durationSec:2})),false);assert.equal(finishedClip(done(),done({audioSourceId:'src-2'})),false);assert.equal(finishedClip(take(),take()),false);assert.equal(finishedClip(take(),done({id:'other'})),false);assert.equal(finishedClip(undefined,done()),false);
 assert.deepEqual([...finishedClips({clips:[take(),take({id:'b'})]},{clips:[done(),take({id:'b'})]}).keys()],['take-1']);
 assert.equal(finishingChange('cloudRaw/audioSourceId',null,'src-1'),true);assert.equal(finishingChange('length',6.774,6.773334),true);assert.equal(finishingChange('start',0,4),false);assert.equal(finishingChange('name','A','B'),false);
});
test('the exact length can come first and the source later',()=>{
 const rounded=take(),exact=take({durationSec:3.386667,sourceDurationSec:3.386667});assert.equal(finishedClip(rounded,exact),true);assert.equal(finishedClip(exact,done()),true);assert.equal(finishedClip(rounded,take({durationSec:3})),false,'trimmed');
 const row=take();carryFinished(row,new Map([['take-1',{from:rounded,to:exact}]]));assert.deepEqual([row.durationSec,row.audioSourceId],[3.386667,null]);carryFinished(row,new Map([['take-1',{from:exact,to:done()}]]));assert.equal(row.audioSourceId,'src-1');
});
test('the source can come first and the exact length later',()=>{
 const named=take({durationSec:5.131,sourceDurationSec:5.131,audioSourceId:'src-1'}),exact=take({durationSec:5.130667,sourceDurationSec:5.130667,audioSourceId:'src-1'});
 assert.equal(finishedClip(named,exact),true);assert.equal(finishedClip(named,named),false);assert.equal(finishedClip(named,{...exact,audioSourceId:'src-2'}),false,'another recording');assert.equal(finishedClip(named,{...exact,durationSec:4}),false,'trimmed');
 const view=raw=>({outside:{audioClips:[{cloudId:raw.id,start:0,length:raw.durationSec*2,cloudRaw:raw}]},patterns:[]});assert.deepEqual([...savedLater(view(named),view(exact)).clips.keys()],['take-1']);
 const entry={clipId:'take-1',before:{clipId:'take-1',geometry:{start_ms:0,duration_sec:5.131},metadata:{id:'take-1',sourceDurationSec:5.131,audioSourceId:'src-1'}},row:{...named},trimmed:{...named,durationSec:2}};
 carryFinished(entry,new Map([['take-1',{from:named,to:exact}]]));assert.equal(entry.before.geometry.duration_sec,5.130667);assert.equal(entry.before.metadata.sourceDurationSec,5.130667);assert.equal(entry.row.durationSec,5.130667);assert.equal(entry.trimmed.durationSec,2);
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
test('Undo of a longer pattern whose clip followed it works when the take beside it was finished meanwhile; not when somebody else changed something',async()=>{
 const {CloudPatternHistory}=await import('./cloud-pattern-history.js'),{normalizeCloudProject}=await import('./cloud-session.js');
 const project=({clip=take(),ms=6000,title='P'}={})=>normalizeCloudProject({id:'p',title,bpm:120,lanes:[{id:'lane-1',name:'Vocal',kind:'audio'},{id:'lane-l',name:'LABS',kind:'instrument'}],clips:[clip],patterns:[{id:'a',name:'a',bars:3,ppq:96,pattern:{sources:[{id:'kick',kind:'sample',name:'Kick',audioFileId:'f',volume:.8}],events:[]}}],placements:[{id:'c',patternId:'a',laneId:'lane-l',name:'a',startMs:0,durationMs:ms,loopDurationMs:ms,repeatCount:1,offsetMs:0,loopPhaseMs:0,windowMs:null,sourceBusOverrides:{}}]});
 const after=next=>{const history=new CloudPatternHistory({engine:{session:{},project:project()}});history.context=()=>({projectId:'p',trackId:'t',contextVersion:1});history.observe(project());history.entries=[];history.engine.project=project(next);return history.adoptFollowDrift({strict:false});};
 assert.equal(after({ms:2000}),true);assert.equal(after({ms:2000,clip:done()}),true,'the take got its source and exact length');assert.equal(after({ms:2000,title:'Other'}),false);assert.equal(after({ms:2000,clip:done({startMs:500})}),false);
});
test('a take trimmed before its source arrived: the source says the trimmed length, and Undo keeps working',()=>{
 const view=raw=>({outside:{audioClips:[{id:raw.id,cloudId:raw.id,start:0,length:raw.durationSec*2,sourceLength:raw.sourceDurationSec*2,cloudRaw:raw}]},patterns:[]}),trimmed=take({durationSec:1.2}),with1=more=>done({durationSec:1.2,...more}),short=with1({sourceDurationSec:1.2});
 assert.deepEqual([...savedLater(view(trimmed),view(short)).clips.keys()],['take-1']);assert.deepEqual(finishedMeanwhile(view(trimmed),view(short)).baseline,view(short));
 assert.equal(finishedClip(with1(),short),true,'a second later');assert.equal(finishedClip(short,with1()),true,'and put right again');
 assert.equal(finishedClip(trimmed,with1({sourceDurationSec:5})),false,'another recording was put in');assert.equal(finishedClip(with1(),with1({audioSourceId:'src-2',sourceDurationSec:1.2})),false,'another source');
 assert.equal(savedLater(view(trimmed),view(with1({sourceDurationSec:5}))),null);assert.equal(savedLater(view(trimmed),view(done({sourceDurationSec:1.2}))),null,'the trim was taken back elsewhere');
});
