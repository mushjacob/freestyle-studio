/** What the mouse, Undo and Export work with while earlier edits are still being saved: what is on screen. */
import test from 'node:test';import assert from 'node:assert/strict';
import {ProjectLayers,ShownSteps,changeRange} from './project-layers.js';import {takeTurn,redrawStep} from './audacity-turns.js';
import {AudacityGroupMoves} from './audacity-group-move-view.js';
const clip=(id,start,length=4)=>({id,cloudId:id,start,length,offset:0,track:0,laneId:'a',cloudRaw:{}}),project=(...audioClips)=>({id:'p',bpm:120,clips:[],channels:[{id:'a',name:'Audio 1'}],audioClips,cloud:{timelineLaneIds:['a']}});
function rig(...clips){
 const t={real:project(...clips)};t.layers=new ProjectLayers({real:()=>t.real,paint(){}});
 t.w={engine:{ready:true,sampleRate:48000},rangeSupported:true,waveformSupported:true,layers:t.layers,steps:new ShownSteps(),selection:{start:0,end:4},selectedTracks:new Set([0]),getProject:()=>t.layers.project(),seconds:beats=>beats/2,xToTime:x=>x/100,
  get tracks(){return[{index:0,laneId:'a',channel:{type:'audio'},clips:t.layers.project().audioClips}];}};
 t.seen=()=>t.layers.draw(()=>t.layers.project().audioClips.map(row=>row.start).join(' '));return t;
}
test('Undo and Redo again and again show what they did, though every Redo makes a clip with another id',()=>{
 const t=rig(clip('x',0)),step={undo:{},redo:{}},first=t.real;t.real=project(clip('x',0),clip('n1',4));redrawStep(t.w,step,'redo',first);let made=1;
 for(let i=0;i<3;i++){
  let off=t.layers.lay(step.undo);assert.equal(t.seen(),'0','undo '+i);let before=t.real;t.real=project(clip('x',0));redrawStep(t.w,step,'undo',before);off();assert.equal(t.seen(),'0');
  off=t.layers.lay(step.redo);assert.equal(t.seen(),'0 4','redo '+i);before=t.real;t.real=project(clip('x',0),clip('n'+(++made),4));redrawStep(t.w,step,'redo',before);off();assert.equal(t.seen(),'0 4');
 }
});
test('a step of the effects panel or with its own picture is not drawn anew',()=>{
 const t=rig(clip('x',0)),before=project(clip('x',2));for(const step of [{chain:{},undo:1},{fixed:true,undo:1},{}]){const was={...step};redrawStep(t.w,step,'undo',before);assert.deepEqual(step,was);}
});
test('several clips are taken by the hand where they are on screen; a copy that is not read yet is like its track',()=>{
 const t=rig(clip('x',0),clip('y',4)),view=new AudacityGroupMoves(t.w);t.w.waveformView={metadata:row=>row.id==='x'?{sampleRate:44100,channelCount:1}:null};
 t.layers.add(p=>{for(const row of p.audioClips)row.start+=8;});t.w.selection={start:4,end:8};
 const ready=t.layers.draw(()=>view.preview({track:t.w.tracks[0],clip:t.w.tracks[0].clips[0],clickSec:5,selection:t.w.selection,selectedTracks:[0]}));
 assert.equal(ready.native.mode,'selection');assert.deepEqual(ready.native.moving.map(row=>row.clipId),['x','y']);assert.deepEqual(ready.native.tracks[0].clips.map(row=>[row.start_ms,row.sampleRate,row.channelCount]),[[4000,44100,1],[6000,44100,1]]);
});
test('Export waits for the edits made before it',async()=>{
 const {AudacityExportDialog}=await import('./audacity-export-view.js'),t=rig(clip('x',0)),log=[];t.w.engine.flush=async()=>log.push('flush');t.w.engine.session={trackId:'t'};
 const dialog=new AudacityExportDialog(t.w,{cloudCall:async()=>({})}),edit=takeTurn(t.w,'Cut',async()=>{await new Promise(resolve=>setTimeout(resolve,30));log.push('cut');});
 await (dialog.controller.flush??dialog.controller.options?.flush)();await edit;assert.deepEqual(log.slice(0,2),['cut','flush']);
});
test('Undo of a trim shows at once after it was saved too, though the edit changes the project in place',async()=>{
 const t=rig(clip('x',0,8)),draw=()=>t.layers.draw(()=>t.layers.project().audioClips.map(row=>row.length).join(' ')),trim=project=>{project.audioClips[0].length=4;};
 t.w.recordOwnedHistory=()=>t.w.steps.record(t.w.step);await takeTurn(t.w,'Trim',async()=>{trim(t.real);t.w.recordOwnedHistory();},{show:trim,step:'geometry'});
 assert.equal(draw(),'4');const step=t.w.steps.take('undo'),off=t.layers.lay(step.undo);assert.equal(draw(),'8');off();
 const before=t.layers.asItIs();t.real.audioClips[0].length=8;redrawStep(t.w,step,'undo',before);t.layers.lay(step.redo);assert.equal(draw(),'4');
});
