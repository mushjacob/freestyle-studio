/** Record and Stop pressed while the last take is still being saved. */
import test from 'node:test';import assert from 'node:assert/strict';
import {AudacityRecordingView,planRecordTarget} from './audacity-recording-view.js';
const tick=()=>new Promise(done=>setTimeout(done,0));
function setup({limits=[],errors=[]}={}){
 let clock=0,free=null;const starts=[],stops=[],tracks=[{index:0,laneId:'l',clips:[],channel:{type:'audio'}}];
 const engine={ready:true,projectId:'p',playing:false,recorder:new EventTarget(),startRecording:async options=>{starts.push(options);return{laneId:'l'};},
  // Freestyle has the take when `has` is called, its clip is in the project when `lands` is.
  stopRecording(){let has,lands;const saving=new Promise(done=>{has=done;}),landed=new Promise(done=>{lands=done;});let fails;const failing=new Promise((_,no)=>{fails=no;});free=saving;stops.push({has:sec=>{engine.lastTake={laneId:'l',startSec:starts.at(-1).startSec,durationSec:sec};free=null;has();},lands,fails:()=>{free=null;fails(new Error('Not saved.'));has();}});return(async()=>{await Promise.race([saving,failing]);await landed;return{clipId:null};})();},
  recordingReady:()=>free};
 const view=new AudacityRecordingView({engine,tracks,selectedTracks:new Set([0]),seconds:value=>value,root:null},{now:()=>clock,raf:()=>1,cancelRaf(){},later:fn=>{limits.push(fn);return 0;},onError:error=>errors.push(error.message)});
 return{view,engine,tracks,starts,stops,later:ms=>{clock+=ms;}};
}
test('Record right after Stop: the next take starts as soon as Freestyle has the last one, behind it',async()=>{
 const t=setup();await t.view.toggle();t.later(2000);const first=t.view.stop();const second=t.view.toggle();await tick();assert.equal(t.starts.length,1);assert.ok(t.view.next);assert.ok(t.view.ending,'Stop ends the wait');
 t.stops[0].has(1.93);await second;assert.deepEqual(t.starts.map(x=>x.startSec),[0,1.93]);assert.equal(t.view.take.phase,'recording');assert.equal(t.view.earlier.size,1,'the first one stays drawn');
 t.stops[0].lands();await first;assert.equal(t.view.earlier.size,0);assert.equal(t.view.take.phase,'recording','the take that runs is left alone');
});
test('a second press takes the wish back; another project ends it',async()=>{
 const t=setup();await t.view.toggle();t.view.stop();const wait=t.view.toggle();await tick();await t.view.toggle();t.stops[0].has(1);assert.equal(await wait,null);assert.equal(t.starts.length,1);assert.equal(t.view.next,null);
 const o=setup();await o.view.toggle();o.view.stop();const other=o.view.toggle();await tick();o.engine.projectId='q';o.stops[0].has(1);assert.equal(await other,null);assert.equal(o.starts.length,1);
});
test('Stop never begins a take',async()=>{
 const t=setup();await t.view.toggle({end:true});assert.equal(t.starts.length,0);await t.view.toggle();assert.ok(t.view.ending);t.view.toggle({end:true});await tick();assert.equal(t.stops.length,1);
 t.view.state({state:'stopped'});assert.equal(t.view.ending,false);await t.view.toggle({end:true});assert.equal(t.starts.length,1);
});
test('a take begins behind one whose clip is not in the project yet, on the same track only',()=>{
 const tracks=[{index:0,laneId:'l',clips:[{start:0,length:1}]}],plan=landing=>planRecordTarget({tracks,selectedTracks:new Set([0]),landing}).startSec;
 assert.equal(plan([]),1);assert.equal(plan([{laneId:'l',endSec:2.5}]),2.5);assert.equal(plan([{laneId:'x',endSec:9}]),1);
});
test('a take that waits is given up when the view is left, when the last take fails, and after a while',async()=>{
 const left=setup();await left.view.toggle();left.view.stop();const hidden=left.view.toggle();await tick();await left.view.toggle({end:true});left.stops[0].has(1);assert.equal(await hidden,null);assert.equal(left.starts.length,1,'the microphone stays off in a hidden view');
 const bad=setup();await bad.view.toggle();const failed=bad.view.stop().catch(error=>error.message),wait=bad.view.toggle();await tick();bad.stops[0].fails();assert.equal(await failed,'Not saved.');assert.equal(await wait,null);assert.equal(bad.starts.length,1);assert.equal(bad.view.next,null);
 const limits=[],errors=[],slow=setup({limits,errors});await slow.view.toggle();slow.view.stop();const late=slow.view.toggle();await tick();limits.at(-1)();assert.equal(await late,null);assert.match(errors[0],/still being saved/);slow.stops[0].has(1);await tick();assert.equal(slow.starts.length,1);
});
test('Stop while the browser is still asked about its microphones starts nothing',async()=>{
 const t=setup();let answer;t.view.microphoneReady=()=>new Promise(done=>{answer=done;});const press=t.view.toggle();await tick();await t.view.toggle({end:true});answer(true);assert.equal(await press,null);assert.equal(t.starts.length,0);
});
test('a take begins at the cursor, and never inside the audio the track has',()=>{
 const tracks=[{index:0,laneId:'l',clips:[{start:0,length:1}]},{index:1,laneId:'e',clips:[]}],plan=(index,cursorSec)=>planRecordTarget({tracks,selectedTracks:new Set([index]),cursorSec});
 assert.deepEqual([plan(0,3).startSec,plan(0,.4).startSec,plan(1,2.46).startSec,plan(1,0).startSec],[3,1,2.46,0]);assert.equal(plan(1,2.46).laneId,'e');
});
test('no audio track is chosen: the next take goes on behind the last one, on the track that one made, at once and later',()=>{
 const labs={index:1,laneId:'i',clips:[],channel:{type:'instrument'}},plan=(tracks,more)=>planRecordTarget({tracks,focusedTrack:1,...more});
 assert.deepEqual(plan([labs]),{newTrack:true,startSec:0},'the first one makes a track');
 assert.deepEqual(plan([labs],{own:'v',landing:[{laneId:'v',endSec:1.7}]}),{newTrack:false,laneId:'v',trackIndex:null,startSec:1.7},'its track is not in the project yet');
 assert.deepEqual(plan([labs,{index:2,laneId:'v',clips:[{start:0,length:1.7}]}],{own:'v'}),{newTrack:false,laneId:'v',trackIndex:2,startSec:1.7});
 assert.deepEqual(plan([labs],{own:'v'}),{newTrack:true,startSec:0},'that track was removed');assert.equal(plan([labs],{own:'v',landing:[{laneId:'v',endSec:1.7}],newTrack:true}).newTrack,true,'a new track was asked for');
 assert.equal(plan([{index:0,laneId:'a',clips:[]},labs,{index:2,laneId:'v',clips:[]}],{own:'v',selectedTracks:new Set([0])}).laneId,'a','a track was chosen since');
});
test('two takes without an audio track, the second pressed while the first is saved: Freestyle names the new track only after Stop',async()=>{
 const t=setup();Object.assign(t.tracks[0],{laneId:'i',channel:{type:'instrument'}});t.engine.hostRecording=true;t.engine.startRecording=async options=>{t.starts.push(options);return{laneId:options.laneId||null};};
 await t.view.start();t.later(2000);const stopping=t.view.stop();await tick();t.view.toggle();await tick();assert.equal(t.starts.length,1,'it waits');
 t.stops[0].has(1.9);t.engine.lastTake={laneId:'made',startSec:0,durationSec:1.9};await tick();await tick();
 assert.equal(t.starts.length,2);assert.equal(t.starts[0].laneId,null);assert.deepEqual([t.starts[1].laneId,t.starts[1].startSec],['made',1.9]);t.stops[0].lands();await stopping;
});
test('the track a take made for itself is not used again when it was muted since: a new one is made, as before',()=>{
 const labs={index:1,laneId:'i',clips:[],channel:{type:'instrument'}},plan=(row,more)=>planRecordTarget({tracks:[labs,{index:2,laneId:'v',clips:[{start:0,length:1.7}],...row}],focusedTrack:1,own:'v',...more});
 assert.equal(plan({}).laneId,'v');assert.deepEqual(plan({},{mutedTracks:[2]}),{newTrack:true,startSec:0});assert.deepEqual(plan({channel:{type:'audio',mute:true}}),{newTrack:true,startSec:0});
 assert.deepEqual(plan({},{mutedTracks:[2],landing:[{laneId:'v',endSec:1.7}]}),{newTrack:true,startSec:0},'also while its last take is still coming');assert.equal(plan({},{mutedTracks:[1]}).laneId,'v','another track is muted');
});
test('a muted track that only has the focus is left alone; a selected one is used, so Freestyle can say why it cannot',()=>{
 const tracks=[{index:0,laneId:'v',clips:[{start:0,length:1.7}]},{index:1,laneId:'i',clips:[],channel:{type:'instrument'}}],plan=more=>planRecordTarget({tracks,focusedTrack:0,...more});
 assert.equal(plan({}).laneId,'v');assert.deepEqual(plan({mutedTracks:[0]}),{newTrack:true,startSec:0},'the new track came in above, and the focus is a number');assert.equal(plan({mutedTracks:[0],selectedTracks:new Set([0])}).laneId,'v');
});
/** No audio track is chosen; Freestyle makes one for the take and names it in its answer to Stop. One take of 1.9 s, which Freestyle has; `first` ends when its clip is in the project. */
async function alone(){
 const t=setup();Object.assign(t.tracks[0],{laneId:'i',channel:{type:'instrument'}});t.engine.hostRecording=true;t.engine.startRecording=async options=>{t.starts.push(options);return{laneId:options.laneId||null};};
 const stop=t.engine.stopRecording;t.engine.stopRecording=()=>stop.call(t.engine).then(result=>({...result,laneId:'made'}));
 await t.view.start();t.later(2000);t.first=t.view.stop();await tick();t.stops[0].has(1.9);t.engine.lastTake={laneId:'made',startSec:0,durationSec:1.9};t.view.state({state:'stopped'});await tick();return t;
}
test('Record while the clip of the last take is still on its way: behind it in the same project, on a new track at the cursor in another one',async()=>{
 for(const [project,start] of [['p',['made',1.9]],['q',[null,0]]]){
  const t=await alone();t.engine.projectId=project;await t.view.toggle();assert.equal(t.starts.length,2);assert.deepEqual([t.starts[1].laneId,t.starts[1].startSec],start,project);t.stops[0].lands();await t.first;
 }
});
test('Record after the take has landed: on its track, but not in another project and not when it was muted',async()=>{
 for(const [change,start] of [[()=>{},['made',1.9]],[t=>{t.engine.projectId='q';},[null,0]],[t=>{t.view.w.getProject=()=>({mutedTracks:[1]});},[null,0]]]){
  const t=await alone();t.stops[0].lands();await t.first;t.tracks.push({index:1,laneId:'made',clips:[{start:0,length:1.9}],channel:{type:'audio'}});
  change(t);await t.view.start();assert.deepEqual([t.starts[1].laneId,t.starts[1].startSec],start);
 }
});
