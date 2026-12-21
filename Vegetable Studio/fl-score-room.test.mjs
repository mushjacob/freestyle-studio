import test from 'node:test';
import assert from 'node:assert/strict';
import {scorePlan,paintScore} from './fl-score-room.js';
import {flStretchSupported} from './fl-time-stretch.js';

const project=()=>({
 cloud:{rawProject:{dawView:{daw:'fl',patterns:[{number:2,patternId:'a'}]}}},
 channels:[{id:'c',patternId:'a',cloudSource:{rackId:'fl:1'}}],
 bpm:120,patterns:[{id:'a',steps:{c:[true,false,false]},notes:{c:[]}}],
 clips:[{id:'old',patternId:'a',start:4,length:2,track:2}]
});
test('tempo drags do not rewrite tick anchored placements',()=>{
 const a=project(),b=project();b.bpm=128;
 assert.deepEqual(scorePlan(a,b,{tempo:120}).ops,[['tempo',128]]);
 assert.deepEqual(scorePlan(a,b,{tempo:128}).ops,[]);
 b.clips[0].start=5;assert.equal(scorePlan(a,b,{tempo:120}),null);
});
test('grid merges another step without turning the click into a piano note',()=>{
 const a=project(),b=project();b.patterns[0].steps.c[2]=true;
 assert.deepEqual(scorePlan(a,b,{'ch/1/g/2':'11'}).ops,[['ch/1/g/2','111']]);
 b.channels[0].volume=.25;assert.equal(scorePlan(a,b,{}),null);
});
test('create in the room with browser ids and actual PPQ',()=>{
 const a=project(),b=project();b.patterns[0].notes.c.push({id:'n',start:.5,pitch:62,duration:1,velocity:.8});
 b.clips.push({id:'new',patternId:'a',start:2,length:3,track:0});
 const plan=scorePlan(a,b,{ppq:192},()=>123);
 assert.deepEqual(plan.ops,[['pn/2/1/w-123',{t:96,k:62,l:192,v:.8}],['pl/1/w-123',{p:2,s:384,l:576}]]);
 assert.equal(paintScore(a,plan.ops,{}, {ppq:192}),true);
 assert.equal(a.clips[1].length,3);assert.equal(a.patterns[0].notes.c[0].pitch,62);
 assert.equal(paintScore(a,[['pn/2/1/w-123',null],['pl/1/w-123',null],['ch/1/g/2','011'],['tempo',{x:1}]],{},{}),true);
 assert.deepEqual(a.patterns[0].steps.c,[false,true,true]);assert.equal(a.bpm,120);
 assert.equal(a.clips.length,1);assert.equal(a.patterns[0].notes.c.length,0);
});
test('moves preserve the trim and refuse ambiguous ids',()=>{
 const a=project(),b=project();b.clips[0].track=1;b.clips[0].start=3;
 const value={p:2,s:384,l:192,o:7,m:1};
 assert.deepEqual(scorePlan(a,b,{'pl/3/z':value}).ops,[['pl/3/z',null],['pl/2/z',{...value,s:288}]]);
 assert.equal(scorePlan(a,b,{'pl/3/z':value,'pl/3/y':value}),null);
});
test('highest pattern including deleted numbers and audio clip kind',()=>{
 const a=project(),b=project();b.patterns.push({id:'new',name:'Guitar',bars:1,steps:{},notes:{}});
 assert.deepEqual(scorePlan(a,b,{'pat/10/del':1}).ops,[['pat/11/name','Guitar']]);
 assert.equal(flStretchSupported({'ch/1/kind':'audio_clip'},1),true);
});

test('rack hits projected by the piano renderer never create a second note or prevent a tempo edit',()=>{
 const a=project(),b=project();
 const p=b.patterns[0];
 p.cloudStepPiano=[{channelId:'c',entries:[]}];
 p.notes.c.push({id:'temp',pitch:60,start:0,duration:.25,velocity:.8,_stepPiano:{id:'temp',index:0}});
 b.bpm=140;
 assert.deepEqual(scorePlan(a,b,{tempo:120}).ops,[['tempo',140]]);
 b.bpm=120;p.steps.c[1]=true;
 assert.deepEqual(scorePlan(a,b,{'ch/1/g/2':'1'}).ops,[['ch/1/g/2','11']]);
});
