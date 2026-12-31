/** Record and Stop pressed while the last take is still being saved. */
import test from 'node:test';import assert from 'node:assert/strict';
import {AudacityRecordingView,planRecordTarget} from './audacity-recording-view.js';
const tick=()=>new Promise(done=>setTimeout(done,0));
function setup(){
 let clock=0,free=null;const starts=[],stops=[],tracks=[{index:0,laneId:'l',clips:[],channel:{type:'audio'}}];
 const engine={ready:true,projectId:'p',playing:false,recorder:new EventTarget(),startRecording:async options=>{starts.push(options);return{laneId:'l'};},
  // Freestyle has the take when `has` is called, its clip is in the project when `lands` is.
  stopRecording(){let has,lands;const saving=new Promise(done=>{has=done;}),landed=new Promise(done=>{lands=done;});free=saving;stops.push({has:sec=>{engine.lastTake={laneId:'l',startSec:starts.at(-1).startSec,durationSec:sec};free=null;has();},lands});return(async()=>{await saving;await landed;return{clipId:null};})();},
  recordingReady:()=>free};
 const view=new AudacityRecordingView({engine,tracks,selectedTracks:new Set([0]),seconds:value=>value,root:null},{now:()=>clock,raf:()=>1,cancelRaf(){}});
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
