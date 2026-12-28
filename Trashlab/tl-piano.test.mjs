import test from 'node:test';
import assert from 'node:assert/strict';
import {resolvePiano,pianoGridBeats,cellStart,drawnLength,regionForNotes,draftDifference,randomizeVelocity,setSelectionVelocity,selectionVelocity} from './tl-piano-model.js';

const audio={id:'a',laneId:'A',type:'audio'},piano={id:'k',laneId:'K',type:'instrument'},row={id:'src',laneId:'K',type:'instrument',patternSource:true};
const base={laneIds:['A','K'],channels:[audio,piano]};

test('an instrument track without a region is an empty grid on its own instrument, whatever channel was selected before',()=>{
 const view=resolvePiano({...base,patterns:[{id:'empty'}],focus:{row:1},selectedChannelId:'a'});
 assert.equal(view.state,'draft');assert.equal(view.channel.id,'k');assert.equal(view.laneId,'K');
});
test('a new region without notes still writes to its track’s instrument, never to the audio track',()=>{
 const clip={id:'c',patternId:'p',track:1,start:0,length:4},view=resolvePiano({...base,clips:[clip],patterns:[{id:'p',cloudSources:{}}],focus:{patternId:'p'},selectedChannelId:'a'});
 assert.equal(view.state,'region');assert.equal(view.clip,clip);assert.equal(view.channel.id,'k');
});
test('with nothing chosen the first instrument track opens; an audio track says so',()=>{
 assert.equal(resolvePiano({...base,patterns:[]}).row,1);
 const view=resolvePiano({...base,patterns:[],focus:{row:0}});assert.equal(view.state,'audio');assert.equal(view.channel,null);
});
test('the selected region wins, then the one on screen, then the one at the playhead',()=>{
 const clips=[{id:'c1',patternId:'p',track:1,start:0,length:4},{id:'c2',patternId:'q',track:1,start:8,length:4}],patterns=[{id:'p'},{id:'q'}],at=extra=>resolvePiano({...base,clips,patterns,focus:{row:1},...extra}).clip.id;
 assert.equal(at({beat:9}),'c2');assert.equal(at({beat:9,clipId:'c1'}),'c1');assert.equal(at({beat:9,clipId:'c1',selectedClipId:'c2'}),'c2');
});
test('a row picked in a drum pattern stays the edited row',()=>{
 const kick={id:'kick',type:'sample',patternSource:true},snare={id:'snare',type:'sample',patternSource:true},pattern={id:'p',cloudSources:{kick:1,snare:2}};
 assert.equal(resolvePiano({laneIds:['K'],channels:[piano,kick,snare],patterns:[pattern],focus:{patternId:'p'},selectedChannelId:'snare'}).channel.id,'snare');
});
test('clicks land in the cell under the pointer and a drag sets the length in whole cells',()=>{
 assert.equal(pianoGridBeats(318),.5);assert.equal(pianoGridBeats(636),.25);assert.equal(pianoGridBeats(80),2);
 assert.equal(cellStart(1.49,.5),1);assert.equal(cellStart(1.5,.5),1.5);assert.equal(cellStart(1.37,0),1.37);
 assert.equal(drawnLength(1,1.1,.5),.5);assert.equal(drawnLength(1,2.2,.5),1.5);assert.equal(drawnLength(1,.2,.5),.5);
});
test('the first note makes a whole-bar region around itself; edits made while it saves are kept',()=>{
 const plan=regionForNotes([{id:'n',pitch:60,start:9.5,duration:.5,velocity:.8}]);
 assert.deepEqual([plan.start,plan.bars,plan.notes[0].start],[8,1,1.5]);
 const now=[{id:'n',pitch:60,start:9.5,duration:.5,velocity:.8}];assert.equal(draftDifference(plan.notes,now,8),null);
 const more=draftDifference(plan.notes,[...now,{id:'m',pitch:62,start:10,duration:.5,velocity:.8},{id:'e',pitch:62,start:2,duration:.5,velocity:.8}],8);
 assert.deepEqual(more.notes.map(note=>note.start),[1.5,2]);assert.deepEqual(more.earlier.map(note=>note.start),[2]);
});
test('velocity tools stay inside 1–127',()=>{
 const notes=[{velocity:1},{velocity:.5}];assert.equal(selectionVelocity([]),null);
 assert.ok(randomizeVelocity(notes,()=>1).every(note=>note.velocity<=1));assert.ok(randomizeVelocity([{velocity:.01}],()=>0)[0].velocity>=1/127);
 assert.equal(selectionVelocity(setSelectionVelocity([{velocity:.5}],100)),100);
});
