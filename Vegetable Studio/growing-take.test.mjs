// A note take makes its pattern, and the pattern's clip, longer for as long as it is played.
import test from 'node:test';
import assert from 'node:assert/strict';
import {ClipsFollowPattern,MAX_TAKE_BARS,TakePlace,growingTake,ownTakeClip,patternIsEmpty,takeBars,takeLoop} from './growing-take.js';
import {growPatternForNotes} from './pattern-length.js';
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

// The song's loop during a take.
const clock=(beat,loop,bpm=120)=>({beat,bpm,playing:true,loopEnabled:!!loop,loopStartSec:(loop?.[0]??0)*60/bpm,loopEndSec:(loop?.[1]??0)*60/bpm});
/** Plays `beats` (song positions in the order they come) as short notes; what the pattern gets. */
function play({raw,grow,beats,loop,held=.5}){
 const place=new TakePlace({raw,startBeat:grow.startBeat}),recorder=new NoteRecorder();recorder.start({startBeat:grow.startBeat,maxBeat:MAX_TAKE_BARS*4});
 const to=beat=>{const ended=place.move(beat,clock(beat,loop));if(ended!==null)recorder.cut(ended);return place.beat;};
 for(const beat of beats){recorder.noteOn(60,.8,to(beat),place.at);recorder.noteOff(60,to(beat+held));}
 return{notes:recorder.stop(place.beat),place};
}
test('a two bar loop over the clip, two passes: the notes of the second pass are where they were played',()=>{
 const p=pattern(2),project={clips:[clip(0,8)]},loop=takeLoop(clock(0,[0,8]),0),grow=growingTake(project,p,{beat:0,loop});assert.deepEqual(grow,{startBeat:0,clipId:'clip-0'});
 const {notes,place}=play({raw:0,grow,loop:[0,8],beats:[0,2,4,6,.25,2.25,4.25,6.25]});
 assert.deepEqual(notes.map(note=>note.start),[0,.25,2,2.25,4,4.25,6,6.25]);assert.ok(notes.every(note=>Math.abs(note.duration-.5)<1e-9),JSON.stringify(notes));
 assert.equal(takeBars(place.reach,2,{end:8}),2,'no third bar while the loop goes round in two');assert.equal(takeBars(7.9,2),3);
});
test('the loop is longer than the clip: the pattern grows to the end of the loop, then goes round',()=>{
 const p=pattern(1),loop=takeLoop(clock(0,[0,16]),0),grow=growingTake({clips:[clip(0,4)]},p,{beat:0,loop}),{notes,place}=play({raw:0,grow,loop:[0,16],beats:[0,6,14,1,7,15]});
 assert.deepEqual(notes.map(note=>note.start),[0,1,6,7,14,15]);assert.equal(takeBars(place.reach,1,{end:16}),4);
});
test('Record in the middle of a loop: the take\'s own clip begins where the loop does, so that the next pass has room',()=>{
 const p=pattern(1,{notes:{a:[{start:0}]}}),loop=takeLoop(clock(9,[4,20]),9);
 assert.deepEqual(ownTakeClip({clips:[]},p,{beat:9,loop}),{start:4,pattern:true});assert.deepEqual(ownTakeClip({clips:[clip(8,4)]},p,{beat:9,loop}),{start:4,pattern:true},'its clip begins inside the loop');
 const grow=growingTake({clips:[clip(4,4)]},p,{beat:9,loop});assert.deepEqual(grow,{startBeat:5,clipId:'clip-4'});
 assert.deepEqual(play({raw:9,grow,loop:[4,20],beats:[9,19,4,8.5]}).notes.map(note=>note.start),[0,4.5,5,15]);
 assert.equal(takeLoop(clock(24,[4,20]),24),null,'behind the loop it never comes round');assert.equal(takeLoop(clock(2,null),2),null);
 assert.deepEqual(ownTakeClip({clips:[]},p,{beat:2,loop:{start:4,end:20}}),{start:0,pattern:true},'started before the loop');
});
test('a note held while the loop starts again ends with the loop; a clock that runs past its end is folded back',()=>{
 const place=new TakePlace({raw:0}),recorder=new NoteRecorder();recorder.start({maxBeat:256});const to=beat=>{const ended=place.move(beat,clock(beat,[0,8]));if(ended!==null)recorder.cut(ended);return place.beat;};
 recorder.noteOn(60,.8,to(7),place.at);to(7.9);assert.ok(Math.abs(to(8.1)-8.1)<1e-9);assert.ok(Math.abs(place.at-.1)<1e-9);recorder.noteOff(60,to(1));
 assert.deepEqual(recorder.stop(place.beat),[{pitch:60,start:7,duration:1,velocity:.8}]);
});
test('the loop is switched on during the take, and off again',()=>{
 const place=new TakePlace({raw:0});place.move(12,clock(12,null));place.move(15.9,clock(15.9,[8,16]));assert.equal(place.move(8.1,clock(8.1,[8,16])),16);assert.ok(Math.abs(place.at-8.1)<1e-9);
 place.move(15.9,clock(15.9,null));place.move(17,clock(17,null));assert.equal(place.at,17);assert.ok(place.beat>24);
 const still=new TakePlace({raw:4});still.move(6,clock(6));still.move(5.95,clock(5.95));assert.equal(still.at,2,'a clock that trembles does not go back');
});
test('a take ends at bar 64: what comes later is refused, nothing goes past the end',()=>{
 const recorder=new NoteRecorder();recorder.start({maxBeat:256});
 assert.equal(recorder.noteOn(60,.8,255,255),true);recorder.noteOff(60,270);assert.equal(recorder.noteOn(62,.8,256,256),false);assert.equal(recorder.noteOn(62,.8,255.999,255.999),false);
 const notes=recorder.stop(270);assert.deepEqual(notes.map(({start,duration})=>[start,duration]),[[255,1]]);
 const p=pattern(1);assert.equal(growPatternForNotes(p,notes),true);assert.equal(p.bars,64);assert.equal(growPatternForNotes(p,[{start:269,duration:1}]),false);assert.equal(p.bars,64);
 const round=new TakePlace({raw:0,round:256});round.move(258,clock(258,[0,8]));assert.equal(round.at,2,'a pattern that plays by itself starts again');
});
