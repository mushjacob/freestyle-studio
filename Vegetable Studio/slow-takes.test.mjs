/** A take that Freestyle saves slowly must not keep anything else from being saved or undone, and its own Undo step comes later. */
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {createSlowTakes} from './slow-takes.js';import {RecordingTakeHistory} from './recording-take-history.js';import {CloudPatternHistory} from './cloud-pattern-history.js';
import {AudioImportHistoryController} from './cloud-audio-import-history.js';import {normalizeCloudProject} from './cloud-session.js';
const lane=(id,extra={})=>({id,name:id,kind:'audio',trackType:'vocal',...extra}),clip=(id,laneId='vocal',extra={})=>({id,laneId,name:id,startMs:2000,durationSec:4,audioOffsetSec:0,...extra});
function rig(){
 const raw={id:'p1',title:'T',bpm:120,lanes:[lane('vocal')],clips:[clip('old','vocal',{startMs:0,durationSec:1})],patterns:[],placements:[],counts:{lanes:1,clips:1,patterns:0,placements:0},timelineRevision:'1',_studioApi:{projectId:'p1',etag:'"1"'}};let n=1;
 const engine={projectId:'p1',ready:true,loadVersion:1,session:{projectId:'p1',trackId:'t',contextVersion:1,rawState:{studioApi:true},addEventListener(){}},flush:async()=>{}},history=new CloudPatternHistory({engine});engine.patternHistory=history;
 const read=()=>{raw.counts.clips=raw.clips.length;raw.counts.lanes=raw.lanes.length;raw._studioApi.etag=`"${++n}"`;engine.session.rawProject=structuredClone(raw);engine.project=normalizeCloudProject(structuredClone(raw),{studioApi:true},{projectId:'p1',trackId:'t'});engine.session.project=engine.project;history.observe(engine.project);};read();
 const call=async(name,args)=>{assert.equal(name,'apply_clip_batch');const op=args.ops[0];if(op.op==='remove'){const gone=raw.clips.find(item=>item.id===op.id);raw.clips=raw.clips.filter(item=>item!==gone);raw.gone=undefined;call.gone=gone;return{ok:true,project_id:'p1',applied:true,applied_ops:1,undo:{inverse_ops:[{op:'restore',id:op.id,...op.expected}]}};}raw.clips.push(call.gone);return{ok:true,project_id:'p1',applied:true,applied_ops:1,undo:{inverse_ops:[]}};};
 const scope=()=>({projectId:engine.projectId,trackId:'t',loadVersion:1,contextVersion:1});
 const take=async()=>{const own=new RecordingTakeHistory({history:()=>history,getProject:()=>engine.project,createController:async()=>new AudioImportHistoryController({before:engine.project,getProject:()=>engine.project,getScope:scope,read:async()=>read(),call})});await own.prepare();assert.equal(own.beginNow(),true);return own;};
 const step=label=>history.recordExternalStep({kind:'mixer',label,undo:async()=>{},redo:async()=>{}}),names=()=>history.entries.map(entry=>entry.kind==='audio_import'?'take':history.externalEntries.get(entry.externalId).label);
 let timer=null,undone=0;const slow=createSlowTakes({top:()=>[history.entries[history.index-1]??null],undo:()=>undone++,later:run=>(timer=run),cancel(){timer=null;}});
 return{raw,engine,history,read,take,step,names,slow,late:()=>timer?.(),undone:()=>undone,scope};
}
test('while a take is being saved the Undo list is kept for a moment only, then other edits go on',async()=>{
 const r=rig();r.step('before');const own=await r.take(),item=r.slow.watch(own);assert.equal(r.history.busy,true);assert.equal(r.step('early'),false);
 r.late();assert.equal(r.history.busy,false);assert.equal(r.history.blocked,null);assert.equal(r.step('fader'),true);
 // It lands, on a track of its own: neither is a change from outside.
 r.raw.lanes.push(lane('new'));r.read();r.raw.clips.push(clip('take','new'));r.read();assert.equal(r.history.blocked,null);assert.equal(r.history.snapshot().canUndo,true);
 assert.equal((await r.slow.land(item,'take')).undoable,true);assert.deepEqual(r.names(),['before','take','fader']);assert.equal(r.history.index,3);assert.equal(r.slow.any,false);assert.equal(r.undone(),0);
});
test('it is undone and redone in its place like any other step',async()=>{
 const r=rig(),own=await r.take(),item=r.slow.watch(own);r.late();r.raw.clips.push(clip('take'));r.read();await r.slow.land(item,'take');
 await r.history.applyAudioImport('undo',r.history.entries[0],r.history.capture());assert.deepEqual(r.raw.clips.map(row=>row.id),['old']);assert.equal(r.history.index,0);
 await r.history.applyAudioImport('redo',r.history.entries[0],r.history.capture());assert.equal(r.raw.clips.length,2);assert.equal(r.history.blocked,null);
});
test('a take that is saved in time is an ordinary step, and what else changed still counts as an outside change',async()=>{
 const r=rig();r.step('before');const own=await r.take(),item=r.slow.watch(own);r.raw.clips.push(clip('take'));r.read();assert.equal((await r.slow.land(item,'take')).undoable,true);assert.deepEqual(r.names(),['before','take']);r.late();assert.equal(r.slow.any,false);
 const t=rig();t.step('before');const later=await t.take();t.slow.watch(later);t.late();t.raw.clips[0].startMs=9000;t.read();assert.ok(t.history.blocked,'somebody moved another clip');
});
test('Undo pressed while the take is the last thing done: its clip goes at once and it is undone when it is there; Redo takes that back',async()=>{
 const r=rig();r.step('before');const own=await r.take();let hidden=0;const item=r.slow.watch(own,()=>hidden++);assert.equal(r.slow.press('undo'),false,'the list is still kept: the press waits');
 r.late();assert.equal(r.slow.press('redo'),false);assert.equal(r.slow.press('undo'),true);assert.equal(hidden,1);assert.equal(r.slow.press('undo'),false,'the next press is for the step before it');
 r.raw.clips.push(clip('take'));r.read();await r.slow.land(item,'take');assert.deepEqual(r.names(),['before','take']);assert.equal(r.undone(),1);
 const t=rig(),second=t.slow.watch(await t.take());t.late();t.slow.press('undo');assert.equal(t.slow.press('redo'),true);t.raw.clips.push(clip('take'));t.read();await t.slow.land(second,'take');assert.equal(t.undone(),0);
 const u=rig(),third=u.slow.watch(await u.take());u.late();u.step('fader');assert.equal(u.slow.press('undo'),false,'the fader was last');u.slow.drop(third);assert.equal(u.slow.any,false);
});
test('a take that never lands neither blocks nor claims to be saved',async()=>{
 const r=rig();r.step('before');const own=await r.take(),item=r.slow.watch(own);r.late();r.slow.drop(item);own.abort(new Error('Freestyle has not finished saving this take.'),{saved:true});
 assert.equal(r.history.blocked,null);assert.deepEqual(r.names(),['before']);r.raw.clips.push(clip('take'));r.read();assert.equal(r.history.blocked,null,'and when it comes after all, older steps still work');
 for(const view of ['Vegetable Studio','Trashlab','Disabelton','Illogic Amateur','Illogic Amateur Classic','Street Band']){
  const app=readFileSync(new URL(`../${encodeURIComponent(view)}/app.js`,import.meta.url),'utf8');assert.ok(app.includes('Freestyle has not finished saving this take yet.'),view);
  if(view!=='Disabelton')for(const part of ['slowTakes.watch(','slowTakes.land(','slowTakes.drop(','slowTakes.press(','||slowTakes.any)return null'])assert.ok(app.includes(part),view+' '+part);
 }
});
