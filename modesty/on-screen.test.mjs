/** What the mouse, Undo and Export work with while earlier edits are still being saved: what is on screen. */
import test from 'node:test';import assert from 'node:assert/strict';
import {projectDifference,ProjectLayers,ShownSteps,changeRange} from './project-layers.js';import {takeTurn,redrawStep,pickCopy} from './audacity-turns.js';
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
/** Duplicate as the workspace does it; Freestyle gives every copy a name of its own, `refuse` turns one down. */
function copies(){
 const t=rig(clip('x',0));let n=0,made=0;t.w.selectedClip='x';const pick=()=>t.layers.standIn(t.w.selectedClip),now=()=>pick()?.start??null;t.now=now;
 t.copy=({refuse=false,wait=null}={})=>{const shown=pick(),id='pending-copy-'+(++n),put=p=>{const from=t.layers.find(shown,p);p.audioClips.push({...structuredClone(from),id,cloudId:null,pending:true,start:from.start+from.length});};
  return takeTurn(t.w,'Duplicate',async()=>{await wait;if(refuse)throw new Error('no');const from=t.layers.find(shown,t.real);t.real=project(...t.real.audioClips,clip('s'+(++made),from.start+from.length));t.w.step.recorded=true;},{show:put,from:shown.id,step:'range'});};
 return t;
}
test('copies made right after each other lie behind each other, and each is selected at once',async()=>{
 const t=copies();let go;const wait=new Promise(done=>go=done),all=[t.copy({wait})];assert.equal(t.seen(),'0 4');assert.equal(t.now(),4);
 all.push(t.copy(),t.copy());assert.equal(t.seen(),'0 4 8 12');assert.equal(t.now(),12);go();await Promise.all(all);
 assert.equal(t.seen(),'0 4 8 12');assert.deepEqual(t.real.audioClips.map(row=>[row.id,row.start]),[['x',0],['s1',4],['s2',8],['s3',12]]);assert.equal(t.layers.standIn(t.w.selectedClip).id,'s3');
});
test('the clip a copy was made of is selected again after Undo, and the copy after Redo',async()=>{
 const t=copies();await Promise.all([t.copy(),t.copy()]);assert.equal(t.now(),8);
 for(const [direction,start]of [['undo',4],['undo',0],['redo',4],['redo',8]]){const step=t.w.steps.take(direction);pickCopy(t.w,step,direction);const off=t.layers.lay(step[direction]),before=t.real;assert.equal(t.now(),start,direction);
  t.real=direction==='undo'?project(...before.audioClips.slice(0,-1)):project(...before.audioClips,clip('r'+start,start));redrawStep(t.w,step,direction,before);off();t.w.selectedClip=t.layers.known(t.w.selectedClip);assert.equal(t.now(),start,direction+', saved');}
});
test('another clip that was selected meanwhile stays selected',async()=>{
 const t=copies();t.real=project(clip('x',0),clip('y',40));const made=t.copy();t.w.selectedClip='y';await made;assert.equal(t.now(),40);const step=t.w.steps.take('undo');pickCopy(t.w,step,'undo');assert.equal(t.now(),40);
});
test('a copy that is refused gives the selection back, also when copies of it were waiting',async()=>{
 const t=copies(),all=[t.copy({refuse:true}),t.copy({refuse:true}),t.copy({refuse:true})];assert.equal(t.now(),12);for(const one of all)await assert.rejects(one);assert.equal(t.seen(),'0');assert.equal(t.now(),0);
});
test('a copy that is made while its Undo and Redo still wait stays selected, though it has another id in the picture',()=>{
 const t=rig(clip('x',0)),copy={...clip('mine',4),cloudId:null,pending:true},shown=t.layers.add(p=>{p.audioClips.push(copy);});
 const undo=t.layers.lay(shown.undo),redo=t.layers.lay(shown.redo);t.real=project(clip('x',0),clip('theirs',4));shown.end();
 assert.equal(t.seen(),'0 4');for(const id of ['mine','theirs'])assert.equal(t.layers.standIn(id)?.start,4,id);assert.equal(t.layers.standIn('other'),null);
 undo();redo();assert.equal(t.layers.standIn('mine').id,'theirs');
});
test('a copy whose Redo still waits is taken away by the next Undo, which knows it by the id it has in Freestyle',()=>{
 const t=rig(clip('x',0)),copy={...clip('pending-copy-1',4),cloudId:null,pending:true},shown=t.layers.add(p=>{p.audioClips.push(copy);});
 t.real=project(clip('x',0),clip('theirs',4));const before=t.layers.asItIs();shown.end();
 const first=t.layers.lay(shown.undo),again=t.layers.lay(shown.redo);assert.equal(t.seen(),'0 4');
 const step=projectDifference(before,project(clip('x',0))),last=t.layers.lay(step);assert.equal(t.seen(),'0');
 t.real=project(clip('x',0));first();assert.equal(t.seen(),'0','the first Undo is done, the Redo waits');t.real=project(clip('x',0),clip('theirs',4));again();assert.equal(t.seen(),'0');t.real=project(clip('x',0));last();assert.equal(t.seen(),'0');
});
