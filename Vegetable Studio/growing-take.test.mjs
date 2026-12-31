// A note take makes its pattern, and the pattern's clip, longer for as long as it is played.
import test from 'node:test';
import assert from 'node:assert/strict';
import {ClipsFollowPattern,MAX_TAKE_BARS,growingTake,ownTakeClip,patternIsEmpty,takeBars} from './growing-take.js';
import {NoteRecorder} from './note-recorder.js';

const pattern=(bars=2,extra={})=>({id:'one',bars,notes:{},steps:{},...extra}),clip=(start,length,extra={})=>({id:`clip-${start}`,patternId:'one',start,length,...extra});

test('in the song the take begins where the playhead is in the clip, and that clip grows',()=>{
 const p=pattern(2),project={clips:[clip(16,8)]};
 assert.deepEqual(growingTake(project,p,{mode:'song',beat:16}),{startBeat:0,clipId:'clip-16'});assert.deepEqual(growingTake(project,p,{mode:'song',beat:18}),{startBeat:2,clipId:'clip-16'});
 assert.deepEqual(growingTake(project,p,{mode:'song',beat:24}),{startBeat:8,clipId:'clip-16'},'right behind the clip: it goes on');
 for(const beat of [16,18,24])assert.equal(ownTakeClip(project,p,{beat}),null);
});
test('a pattern that is used elsewhere is not made longer: the take gets its own pattern and clip at the playhead',()=>{
 const p=pattern(2),own=(clips,beat,of=p)=>ownTakeClip({clips},of,{beat});
 assert.deepEqual(own([clip(0,8),clip(8,8)],9),{start:8,pattern:true},'twice in the song: both clips would grow into each other');
 assert.deepEqual(own([clip(0,8)],70),{start:68,pattern:true},'far behind its clip: it would get 18 bars');assert.deepEqual(own([clip(32,8)],0),{start:0,pattern:true},'before its clip');
 assert.deepEqual(own([clip(0,32)],0),{start:0,pattern:true},'a clip that repeats the pattern');assert.deepEqual(own([clip(0,8,{cloudRaw:{offsetMs:500}})],0),{start:0,pattern:true},'a cut clip');
 for(const clips of [[clip(0,8),clip(8,8)],[clip(0,32)]])assert.equal(growingTake({clips},p,{beat:0}),null);
 assert.equal(ownTakeClip({clips:[]},p,{mode:'pattern',beat:0}),null,'only in the song');
});
test('the notes of the owner\'s take: two bars of pattern, five bars played, nothing folded back',()=>{
 const p=pattern(2),grow=growingTake({clips:[clip(0,8)]},p,{mode:'song',beat:0}),recorder=new NoteRecorder();recorder.start({startBeat:grow.startBeat,patternLengthBeats:8,loop:!grow});
 const starts=[0,4,8,12,16,19];for(const beat of starts){recorder.noteOn(60,.8,beat);recorder.noteOff(60,beat+.5);}
 assert.deepEqual(recorder.stop(20).map(note=>note.start),starts,'the last note stays in bar 5');
 assert.equal(takeBars(19,2),5);
});
test('pattern mode: a loop that already plays is overdubbed; started by Record, the pattern grows from where it stands',()=>{
 assert.equal(growingTake({clips:[]},pattern(1),{mode:'pattern',beat:2,playing:true}),null);assert.deepEqual(growingTake({clips:[clip(0,4)]},pattern(1),{mode:'pattern',beat:0}),{startBeat:0,clipId:null});
});
test('an empty pattern without a clip is used itself, one with notes is not',()=>{
 assert.deepEqual(ownTakeClip({clips:[]},pattern(1),{beat:9}),{start:8,pattern:false});assert.deepEqual(ownTakeClip({clips:[]},pattern(1,{notes:{a:[{start:0}]}}),{beat:9}),{start:8,pattern:true});
 assert.equal(patternIsEmpty(pattern(1,{steps:{a:{3:true}}})),false);
});
test('a new bar comes just before the take reaches it, never fewer than before, 64 at the most',()=>{
 assert.deepEqual([0,3.7,3.8,7.9,8].map(beat=>takeBars(beat,1)),[1,1,2,3,3]);assert.equal(takeBars(1,4),4);assert.equal(takeBars(4000,1),MAX_TAKE_BARS);
});
test('while the longer pattern is saved its clip stays long: Freestyle answers with the pattern first, the clip later',()=>{
 let now=0;const follow=new ClipsFollowPattern({now:()=>now}),of=(bars,length)=>({patterns:[pattern(bars)],clips:[clip(0,length)]}),length=(shown,saved)=>follow.length(shown.clips[0],shown,saved);
 assert.equal(length(of(1,4),of(1,4)),4);assert.equal(length(of(4,4),of(1,4)),16,'on its way');assert.equal(length(of(4,4),of(4,4)),16,'pattern saved, clip not yet');assert.equal(length(of(4,16),of(4,16)),16);
 assert.equal(length(of(4,4),of(4,4)),4,'later a person may cut the clip to one bar');
 assert.equal(length(of(8,4),of(4,4)),4,'a clip that did not show the whole pattern stays as it is');
 assert.equal(length(of(2,4),of(1,4)),8);now=20000;assert.equal(length(of(2,4),of(2,4)),4,'no longer than Freestyle needs');
});
