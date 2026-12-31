/** A take that Freestyle saves slowly must not keep anything else from being saved or undone, and its own Undo step comes later. */
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const views=['Vegetable Studio','Trashlab','Disabelton','Illogic Amateur','Illogic Amateur Classic','Street Band'],kits=new Map();
for(const view of views){
 const from=name=>import(new URL(`../${encodeURIComponent(view)}/${name}`,import.meta.url)),parts=await Promise.all(['slow-takes.js',['Vegetable Studio','Disabelton'].includes(view)?'recording-take-history.js':'cloud-recording-persistence.js','cloud-pattern-history.js','cloud-audio-import-history.js','cloud-session.js'].map(from));kits.set(view,Object.assign({},...parts));
}
const lane=(id,extra={})=>({id,name:id,kind:'audio',trackType:'vocal',...extra}),clip=(id,laneId='vocal',extra={})=>({id,laneId,name:id,startMs:2000,durationSec:4,audioOffsetSec:0,...extra});
function rig(view='Vegetable Studio'){
 const {createSlowTakes,RecordingTakeHistory,CloudPatternHistory,AudioImportHistoryController,normalizeCloudProject}=kits.get(view);
 const raw={id:'p1',title:'T',bpm:120,lanes:[lane('vocal')],clips:[clip('old','vocal',{startMs:0,durationSec:1})],patterns:[],placements:[],counts:{lanes:1,clips:1,patterns:0,placements:0},timelineRevision:'1',_studioApi:{projectId:'p1',etag:'"1"'}};let n=1;
 const engine={projectId:'p1',ready:true,loadVersion:1,session:{projectId:'p1',trackId:'t',contextVersion:1,rawState:{studioApi:true},addEventListener(){}},flush:async()=>{}},history=new CloudPatternHistory({engine});engine.patternHistory=history;
 const read=()=>{raw.counts.clips=raw.clips.length;raw.counts.lanes=raw.lanes.length;raw._studioApi.etag=`"${++n}"`;engine.session.rawProject=structuredClone(raw);engine.project=normalizeCloudProject(structuredClone(raw),{studioApi:true},{projectId:'p1',trackId:'t'});engine.session.project=engine.project;history.observe(engine.project);};read();
 const call=async(name,args)=>{assert.equal(name,'apply_clip_batch');const op=args.ops[0];if(op.op==='remove'){const gone=raw.clips.find(item=>item.id===op.id);raw.clips=raw.clips.filter(item=>item!==gone);raw.gone=undefined;call.gone=gone;return{ok:true,project_id:'p1',applied:true,applied_ops:1,undo:{inverse_ops:[{op:'restore',id:op.id,...op.expected}]}};}raw.clips.push(call.gone);return{ok:true,project_id:'p1',applied:true,applied_ops:1,undo:{inverse_ops:[]}};};
 const scope=()=>({projectId:engine.projectId,trackId:'t',loadVersion:1,contextVersion:1});
 const take=async()=>{const own=new RecordingTakeHistory({history:()=>history,getProject:()=>engine.project,createController:async()=>new AudioImportHistoryController({before:engine.project,getProject:()=>engine.project,getScope:scope,read:async()=>read(),call})});await own.prepare();assert.equal(own.beginNow(),true);return own;};
 const step=label=>history.recordExternalStep({kind:'mixer',label,undo:async()=>{},redo:async()=>{}}),names=()=>history.entries.map(entry=>entry.kind==='audio_import'?'take':history.externalEntries.get(entry.externalId).label);
 const undone=async()=>{await history.applyExternalStep('undo',history.entries[history.index-1],history.capture());};
 let timer=null;const slow=createSlowTakes({top:()=>[history.entries[history.index-1]??null,history.index],later:run=>(timer=run),cancel(){timer=null;}});
 return{raw,engine,history,read,take,step,names,slow,late:()=>timer?.(),undone,scope,clips:()=>raw.clips.map(row=>row.id)};
}
test('while a take is being saved the Undo list is kept for a moment only, then other edits go on',async()=>{
 const r=rig();r.step('before');const own=await r.take(),item=r.slow.watch(own);assert.equal(r.history.busy,true);assert.equal(r.step('early'),false);
 r.late();assert.equal(r.history.busy,false);assert.equal(r.history.blocked,null);assert.equal(r.step('fader'),true);
 // It lands, on a track of its own: neither is a change from outside.
 r.raw.lanes.push(lane('new'));r.read();r.raw.clips.push(clip('take','new'));r.read();assert.equal(r.history.blocked,null);assert.equal(r.history.snapshot().canUndo,true);
 assert.equal((await r.slow.land(item,'take')).undoable,true);assert.deepEqual(r.names(),['before','take','fader']);assert.equal(r.history.index,3);assert.equal(r.slow.any,false);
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
for(const view of views)test(`${view}: Undo pressed while the take is the last thing done: its clip goes at once and it is removed when it is there`,async()=>{
 const r=rig(view);r.step('before');const own=await r.take();let hidden=0;const item=r.slow.watch(own,()=>hidden++);assert.equal(r.slow.press('undo'),false,'the list is still kept: the press waits');
 r.late();assert.equal(r.slow.press('redo'),false);assert.equal(r.slow.press('undo'),true);assert.equal(hidden,1);assert.equal(r.slow.press('undo'),false,'the next press is for the step before it');
 r.raw.clips.push(clip('take'));r.read();const done=await r.slow.land(item,'take');assert.deepEqual([done.undoable,done.undone],[true,true]);assert.deepEqual(r.clips(),['old']);
 assert.deepEqual(r.names(),['before','take']);assert.equal(r.history.index,1);assert.equal(r.history.blocked,null);assert.equal(r.slow.any,false);
 await r.history.applyAudioImport('redo',r.history.entries[1],r.history.capture());assert.deepEqual(r.clips(),['old','take'],'Redo brings it back');
 const t=rig(view),second=t.slow.watch(await t.take());t.late();t.slow.press('undo');assert.equal(t.slow.press('redo'),true);t.raw.clips.push(clip('take'));t.read();assert.equal((await t.slow.land(second,'take')).undone,false);assert.deepEqual(t.clips(),['old','take']);
 const u=rig(view),third=u.slow.watch(await u.take());u.late();u.step('fader');assert.equal(u.slow.press('undo'),false,'the fader was last');u.slow.drop(third);assert.equal(u.slow.any,false);
});
for(const view of views)test(`${view}: what was done after that Undo stays: only the take goes`,async()=>{
 const r=rig(view);r.step('before');const item=r.slow.watch(await r.take());r.late();r.slow.press('undo');
 // Another clip is moved just before the take lands.
 const moved=r.history.beginExternalStep({kind:'clip',label:'move'});r.raw.clips[0].startMs=500;r.read();r.history.finishExternalStep(moved,{undo:async()=>{},redo:async()=>{}});assert.deepEqual(r.names(),['before','move']);
 r.raw.clips.push(clip('take'));r.read();const done=await r.slow.land(item,'take');assert.deepEqual([done.undoable,done.undone],[true,true]);
 assert.deepEqual(r.raw.clips,[clip('old','vocal',{startMs:500,durationSec:1})]);assert.deepEqual(r.names(),['before','move'],'something new was done: there is no Redo');assert.equal(r.history.index,2);assert.equal(r.history.blocked,null);
});
for(const view of views)test(`${view}: Redo keeps the order when the step before the take was undone too`,async()=>{
 const r=rig(view);r.step('before');const item=r.slow.watch(await r.take());r.late();r.slow.press('undo');await r.undone();assert.equal(r.history.index,0);
 r.raw.clips.push(clip('take'));r.read();await r.slow.land(item,'take');assert.deepEqual(r.names(),['before','take']);assert.equal(r.history.index,0);assert.deepEqual(r.clips(),['old']);
});
test('a take that was undone and stays after all is told',async()=>{
 const {undoneTakeNotice}=kits.get('Vegetable Studio'),r=rig(),own=await r.take(),item=r.slow.watch(own);r.late();r.slow.press('undo');r.raw.clips.push(clip('take'));r.read();
 r.history.busyFor=r.history.beginExternalStep({kind:'other',label:'other'});const done=await own.commit('take',{undone:()=>true,limitMs:60});assert.deepEqual([done.undoable,done.undone],[false,true]);
 assert.match(undoneTakeNotice(done,false),/still on its track .* Delete it there/);assert.equal(r.slow.drop(item),true);assert.match(undoneTakeNotice(null,true),/If it still appears/);
 assert.equal(undoneTakeNotice({undoable:true,undone:true},false),null);assert.equal(undoneTakeNotice({undoable:true,undone:false},false),null);assert.equal(rig().slow.drop(null),false);
});
test('the wait for a take ends when another project is opened',async()=>{
 const r=rig(),own=await r.take();r.slow.watch(own);r.late();r.engine.session.projectId=r.engine.projectId='p2';assert.equal((await own.commit('take',{limitMs:5000})).elsewhere,true);
});
test('a take that never lands neither blocks nor claims to be saved',async()=>{
 const r=rig();r.step('before');const own=await r.take(),item=r.slow.watch(own);r.late();r.slow.drop(item);own.abort(new Error('Freestyle has not finished saving this take.'),{saved:true});
 assert.equal(r.history.blocked,null);assert.deepEqual(r.names(),['before']);r.raw.clips.push(clip('take'));r.read();assert.equal(r.history.blocked,null,'and when it comes after all, older steps still work');
 for(const view of views){
  const app=readFileSync(new URL(`../${encodeURIComponent(view)}/app.js`,import.meta.url),'utf8');assert.ok(app.includes('Freestyle has not finished saving this take yet.'),view);
  for(const part of ['slowTakes.watch(','slowTakes.land(','slowTakes.drop(','slowTakes.press(','||slowTakes.any)return null'])assert.ok(app.includes(part),view+' '+part);
 }
});
for(const view of views)test(`${view}: Undo of a take that Freestyle refuses because the project keeps moving on leaves the Undo list usable`,async()=>{
 const r=rig(view);r.step('before');const item=r.slow.watch(await r.take());r.late();r.raw.clips.push(clip('take'));r.read();await r.slow.land(item,'take');
 const entry=r.history.entries[1],controller=r.history.externalEntries.get(entry.externalId),call=controller.call;let sent=0;controller.pause=async()=>{};controller.call=async()=>{sent++;throw Object.assign(new Error('The project timeline changed since that revision; nothing was applied.'),{status:412,explicitRejection:true});};
 await assert.rejects(r.history.applyAudioImport('undo',entry,r.history.capture()));assert.ok(sent>=5);assert.equal(r.history.blocked,null);assert.equal(r.history.index,2);assert.deepEqual(r.clips(),['old','take']);
 controller.call=call;await r.history.applyAudioImport('undo',entry,r.history.capture());assert.deepEqual(r.clips(),['old']);assert.equal(r.history.index,1);
});
test('a step is sent again only when nothing was written',async()=>{
 const {onMovingRevision,changedPaths}=await import('./moving-revision.js'),run=async(errors,options={})=>{let sent=0,again=0;const result=await onMovingRevision(async()=>{const error=errors[sent++];if(error)throw Object.assign(new Error('x'),error);return'done';},async()=>{again++;},{pause:async()=>{},...options}).catch(error=>error);return[result?.message||result,sent,again,result?.historyTransient===true];};
 assert.deepEqual(await run([]),['done',1,0,false]);assert.deepEqual(await run([{status:412},{status:412}]),['done',3,2,false]);assert.deepEqual(await run([{status:409}]),['x',1,0,false]);assert.deepEqual(await run([{status:502}]),['x',1,0,false]);assert.deepEqual(await run([{status:412,operationUncertain:true}]),['x',1,0,false]);assert.deepEqual(await run(Array(9).fill({status:412})),['x',6,5,true]);
 assert.deepEqual(changedPaths({a:1,b:{c:[1,2]}},{a:1,b:{c:[1,3]},d:0}),['/b/c/1','/d']);
});
