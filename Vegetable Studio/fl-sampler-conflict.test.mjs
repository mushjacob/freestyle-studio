import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeCloudProject,serializeCloudPattern} from './cloud-session.js';
import {CloudEngine} from './cloud-engine.js';
import {editTargetsUnchanged,rebaseQueuedEdits} from './cloud-edit-rebase.js';
import {syncProjectStepPiano} from './step-piano.js';
import {growPatternForNotes} from './pattern-length.js';
import {movePianoGesture} from './piano-gesture.js';
import {flSamplerNoteOps} from './fl-sampler-notes.js';

function fixture({remove=false,extra=false,alreadyProjected=false}={}){
 function view(fresh){
  const projected=fresh||alreadyProjected;
  const sourceId=projected?'sample:synthetic#5':'b9b81121-0000-4300-8000-123456789012';
  const source={id:sourceId,kind:'sample',rackId:'fl:0',name:'Kick',rootPitch:60,dawRef:{daw:'fl',channel:0}};
  const hit={id:projected?'fl:0:s-1234abcd':'1234abcd',type:'sample',sourceId,tick:216,startTick:216,durationTick:48,
    pitch:62,note:62,velocity:.8,...(projected?{pan:42}: {})};
  const steps=[0,4,8,12];
  if(fresh&&extra)steps.push(14);
  const events=[...steps.map(i=>({id:'fl:0:step-'+i,type:'sample',sourceId,tick:i*24,startTick:i*24,velocity:.8})),hit];
  const dto={id:'p',name:'Pattern 1',ppq:96,bars:1,lengthTicks:384,pattern:{
   version:1,importSource:{format:'flp',patternId:1,shape:'fl-v2'},sources:[source],events}};
  const raw={id:'room',patterns:[dto],placements:[],clips:[],lanes:[],dawView:{daw:'fl'},timelineRevision:fresh?8:7};
  // CloudEngine's edit snapshot is a JSON clone, before opening the Piano.
  return JSON.parse(JSON.stringify(normalizeCloudProject(raw,{studioApi:true},{projectId:'room'})));
 }
 const base=view(false),fresh=view(true),next=syncProjectStepPiano(structuredClone(base));
 const notes=Object.values(next.patterns[0].notes)[0],index=notes.findIndex(n=>n.id===(alreadyProjected?'fl:0:s-1234abcd':'1234abcd'));
 if(remove)notes.splice(index,1);
 else {
  [notes[index]]=movePianoGesture([notes[index]],{deltaBeats:2,deltaPitch:-2});
  growPatternForNotes(next.patterns[0],[notes[index]]);
 }
 let reads=0;
 const engine={ready:true,projectId:'room',loadVersion:1,session:{projectId:'room',trackId:null,contextVersion:1,
    refresh:async()=>{reads++;engine.session.project=fresh;}},
    patternHistory:{captureEdit:(from,to)=>({from,to})}};
 const retry=(error={},requests=[])=>CloudEngine.prototype.retryAfterTimelineConflict.call(engine,{status:412,...error},{base,next,requests});
 return {engine,base,fresh,next,retry,reads:()=>reads};
}

test('first pitched Kick move after a 412 uses the projected event and latest score without a reload',async()=>{
 const {base,next,fresh,retry,reads}=fixture({extra:true});
 const original=structuredClone(fresh);
 assert.equal(editTargetsUnchanged(base,next,fresh).ok,false);
 const result=await retry();
 assert.ok(result);
 assert.equal(reads(),1);
 assert.deepEqual(fresh,original);
 assert.deepEqual(result.base,fresh);
 assert.equal(result.historyPlan.from,fresh);
 assert.equal(result.historyPlan.to,result.next);
 const before=serializeCloudPattern(result.base.patterns[0],result.base);
 const after=serializeCloudPattern(result.next.patterns[0],result.next);
 const event=after.pattern.events.find(e=>e.durationTick!=null);
 assert.equal(event.id,'fl:0:s-1234abcd');
 assert.equal(event.sourceId,'sample:synthetic#5');
 assert.equal(event.pan,42);
 assert.equal(event.startTick,408);
 assert.equal(after.lengthTicks,768);
 assert.equal(event.note,60);
 assert.deepEqual(after.pattern.events.filter(e=>e.durationTick==null),before.pattern.events.filter(e=>e.durationTick==null));
 assert.equal(after.pattern.events.length,6);
 const key='pn/1/0/s-1234abcd',live={t:216,l:48,k:62,v:.8,pan:42};
 assert.deepEqual(flSamplerNoteOps({ppq:96,[key]:live},before,after),[[key,{...live,t:408,k:60}]]);
});

test('first pitched Kick deletion keeps the four original rack steps',async()=>{
 const {retry}=fixture({remove:true});
 const result=await retry();
 assert.ok(result);
 const dto=serializeCloudPattern(result.next.patterns[0],result.next);
 assert.deepEqual(dto.pattern.events.map(e=>e.tick),[0,96,192,288]);
});

test('a note drawn behind a save that FL has saved under other ids goes onto its version',()=>{
 const {base,fresh}=fixture({extra:true}),local=structuredClone(base),notes=Object.values(local.patterns[0].notes)[0];notes.push({id:'mine',start:1,duration:.5,pitch:64,velocity:.8});
 const merged=rebaseQueuedEdits(local,base,fresh),{pattern}=serializeCloudPattern(merged.patterns[0],merged);
 assert.deepEqual(pattern.sources.map(source=>source.id),['sample:synthetic#5']);assert.deepEqual(pattern.events.filter(event=>event.durationTick==null).map(event=>event.tick),[0,96,192,288,336]);
 assert.deepEqual(pattern.events.filter(event=>event.durationTick!=null).map(event=>[event.id,event.sourceId,event.startTick,event.note,event.pan]),[['fl:0:s-1234abcd','sample:synthetic#5',216,62,42],['mine','sample:synthetic#5',96,64,undefined]]);
 notes.find(note=>note.id==='1234abcd').pitch=50;assert.equal(serializeCloudPattern(rebaseQueuedEdits(local,base,fresh).patterns[0],merged).pattern.events.find(event=>event.id==='fl:0:s-1234abcd').note,50);
});

test('reject changed, ambiguous or missing targets and scope changes',async()=>{
 for(const mutate of [
  ({fresh})=>{Object.values(fresh.patterns[0].notes)[0][0].start=2;},
  ({fresh})=>{fresh.patterns[0].cloudRaw.pattern.events.at(-1).velocity=.5;},
  ({fresh})=>{fresh.patterns[0].cloudRaw.pattern.sources[0].dawRef.channel=1;},
  ({fresh})=>{fresh.patterns[0].cloudRaw.pattern.importSource.patternId=2;},
  ({fresh})=>{fresh.patterns[0].cloudRaw.pattern.events.push({...fresh.patterns[0].cloudRaw.pattern.events.at(-1),id:'1234abcd'});},
  ({fresh})=>{Object.values(fresh.patterns[0].notes)[0].length=0;},
  ({next})=>{Object.values(next.patterns[0].steps)[0][2]=true;},
  ({next})=>{next.title='different';},
  ({engine,fresh})=>{engine.session.refresh=async()=>{engine.session.project=fresh;engine.loadVersion++;};},
  ({engine,fresh})=>{engine.session.refresh=async()=>{engine.session.project=fresh;engine.pending={};};},
 ]){
  const data=fixture();mutate(data);
  assert.equal(await data.retry(),null,String(mutate));
 }
 const data=fixture();
 assert.equal(await data.retry({operationUncertain:true}),null);
 assert.equal(await data.retry({operationCommitted:true}),null);
 assert.equal(await data.retry({},[{}]),null);
 assert.equal(data.reads(),0);
});

test('one refused PATCH gets one conditional retry with a fresh timeline and a matching history baseline',async t=>{
 const prior=globalThis.document;
 globalThis.document={body:{classList:{add(){},remove(){}}}};
 t.after(()=>{if(prior===undefined)delete globalThis.document;else globalThis.document=prior;});
 const {engine,base,next,fresh,reads}=fixture();
 const writes=[],history=[];
 Object.assign(engine,{
  snapshot:base,pending:next,editSeq:1,onStatus(){},settleSaveWaiters(){},accept(){},onEditSettled(){},
  retryAfterTimelineConflict:CloudEngine.prototype.retryAfterTimelineConflict,
 });
 Object.assign(engine.session,{
  addEventListener(){},removeEventListener(){},
  async applyProject(before,after){
   writes.push([before.cloud.rawProject.timelineRevision,serializeCloudPattern(after.patterns[0],after)]);
   if(writes.length===1)throw Object.assign(new Error('timeline changed'),{status:412,explicitRejection:true});
   engine.session.project=after;
  }
 });
 engine.patternHistory.record=plan=>history.push(plan);
 await CloudEngine.prototype.flushBatch.call(engine);
 assert.deepEqual(writes.map(([revision])=>revision),[7,8]);
 assert.deepEqual(writes.map(([,dto])=>dto.pattern.events.find(event=>event.durationTick!=null).id),['1234abcd','fl:0:s-1234abcd']);
 assert.equal(reads(),1);
 assert.equal(history.length,1);
 assert.equal(history[0].from,fresh);
 assert.equal(engine.savedSeq,1);
});

test('a second pitched edit survives a room revision after the first move was projected',async()=>{
 for(const remove of [true,false]){
  const {base,next,fresh,retry}=fixture({alreadyProjected:true,extra:true,remove});
  assert.equal(editTargetsUnchanged(base,next,fresh).ok,false);
  const result=await retry();
  assert.ok(result);
  const before=serializeCloudPattern(result.base.patterns[0],result.base);
  const after=serializeCloudPattern(result.next.patterns[0],result.next);
  const key='pn/1/0/s-1234abcd',live={t:216,l:48,k:62,v:.8,pan:42};
  assert.deepEqual(flSamplerNoteOps({ppq:96,[key]:live},before,after),[[key,remove?null:{...live,t:408,k:60}]]);
  assert.deepEqual(after.pattern.events.filter(e=>e.durationTick==null).map(e=>e.tick),[0,96,192,288,336]);
 }
 const changed=fixture({alreadyProjected:true,extra:true,remove:true});
 changed.fresh.patterns[0].cloudRaw.pattern.events.at(-1).velocity=.5;
 assert.equal(await changed.retry(),null);
});

// ---- Channel Rack steps the room's bridge saved first (QA run 2026-12-20, B2: false "Not saved" on rapid clicks) ----
import {rebaseRackStepEdit} from './cloud-edit-rebase.js';
function stepFixture({freshSteps=[0,4,8,12],click=[[6,.8]]}={}){
 const sourceId='sample:synthetic#5',source={id:sourceId,kind:'sample',rackId:'fl:0',name:'Kick',rootPitch:60,dawRef:{daw:'fl',channel:0}};
 const view=(steps,revision)=>{
  const events=steps.map(i=>({id:'fl:0:step-'+i,type:'sample',sourceId,tick:i*24,startTick:i*24,velocity:.8}));
  const dto={id:'p',name:'Pattern 1',ppq:96,bars:1,lengthTicks:384,pattern:{version:1,importSource:{format:'flp',patternId:1,shape:'fl-v2'},sources:[source],events}};
  return JSON.parse(JSON.stringify(normalizeCloudProject({id:'room',patterns:[dto],placements:[],clips:[],lanes:[],dawView:{daw:'fl'},timelineRevision:revision},{studioApi:true},{projectId:'room'})));
 };
 const base=view([0,4,8,12],7),fresh=view(freshSteps,8),next=structuredClone(base);
 for(const [step,value] of click)next.patterns[0].steps[sourceId][step]=value;
 return {base,next,fresh,sourceId,view};
}
const lit=(project,sourceId)=>project.patterns[0].steps[sourceId].flatMap((value,step)=>value===false?[]:[step]);

test('a step the bridge already saved is not an edit conflict: the retry has nothing left to write',()=>{
 const {base,next,fresh,sourceId}=stepFixture({freshSteps:[0,4,6,8,12]});
 assert.equal(editTargetsUnchanged(base,next,fresh).ok,false,'the saved pattern row moved, which used to refuse the save');
 const rebased=rebaseRackStepEdit(base,next,fresh);
 assert.deepEqual(rebased,fresh,'nothing to write');
 assert.deepEqual(lit(rebased,sourceId),[0,4,6,8,12]);
});
test('a click the bridge has not saved yet is put onto the fresh pattern, beside what changed there',()=>{
 // Clicked 6 on and 12 off; meanwhile step 14 arrived from FL Studio and the bridge saved the 6.
 const {base,next,fresh,sourceId}=stepFixture({freshSteps:[0,4,6,8,12,14],click:[[6,.8],[12,false]]});
 const rebased=rebaseRackStepEdit(base,next,fresh);
 assert.deepEqual(lit(rebased,sourceId),[0,4,6,8,14]);
 assert.equal(rebased.cloud.rawProject.timelineRevision,8);
 assert.deepEqual(lit(fresh,sourceId),[0,4,6,8,12,14],'the fresh read is not touched');
});
test('only a pure step edit of patterns and channels that still exist is rebased this way',()=>{
 const none=stepFixture({click:[]});assert.equal(rebaseRackStepEdit(none.base,none.next,none.fresh),null,'no step changed');
 const named=stepFixture();named.next.patterns[0].name='Renamed';assert.equal(rebaseRackStepEdit(named.base,named.next,named.fresh),null);
 const tempo=stepFixture();tempo.next.bpm=99;assert.equal(rebaseRackStepEdit(tempo.base,tempo.next,tempo.fresh),null);
 const gone=stepFixture();gone.fresh.patterns=[];assert.equal(rebaseRackStepEdit(gone.base,gone.next,gone.fresh),null);
 const channel=stepFixture();channel.fresh.patterns[0].steps={};assert.equal(rebaseRackStepEdit(channel.base,channel.next,channel.fresh),null);
 const other=stepFixture();other.fresh.id='elsewhere';assert.equal(rebaseRackStepEdit(other.base,other.next,other.fresh),null);
});
test('rapid clicks: a refused step save is merged on a fresh read and counts as saved, also with a click queued behind it',async t=>{
 const prior=globalThis.document;
 globalThis.document={body:{classList:{add(){},remove(){}}}};
 t.after(()=>{if(prior===undefined)delete globalThis.document;else globalThis.document=prior;});
 const {base,next,sourceId,view}=stepFixture();
 // The bridge saves this page's own clicks one after the other: each read shows one more of them.
 const reads=[view([0,4,6,8,12],8),view([0,4,6,8,12],9)];
 const writes=[],rejected=[];let read=0;
 const engine={ready:true,projectId:'room',loadVersion:1,snapshot:base,pending:next,editSeq:1,onStatus(){},settleSaveWaiters(){},accept(){},onEditSettled(){},
  onEditRejected:error=>rejected.push(error),retryAfterTimelineConflict:CloudEngine.prototype.retryAfterTimelineConflict,
  patternHistory:{captureEdit:(from,to)=>({from,to}),record(){}},
  session:{projectId:'room',trackId:null,contextVersion:1,addEventListener(){},removeEventListener(){},
   refresh:async()=>{engine.session.project=reads[Math.min(read++,reads.length-1)];
    // A second click lands while the first save is being retried.
    if(read===1){const queued=structuredClone(next);queued.patterns[0].steps[sourceId][10]=.8;engine.pending=queued;}},
   async applyProject(before,after){
    writes.push([before.cloud.rawProject.timelineRevision,lit(after,sourceId).join()]);
    if(writes.length===1)throw Object.assign(new Error('timeline changed'),{status:412,explicitRejection:true});
    engine.session.project=after;
   }}};
 await CloudEngine.prototype.flushBatch.call(engine);
 assert.deepEqual(writes,[[7,'0,4,6,8,12'],[8,'0,4,6,8,12']],'the retry carries the fresh revision and the merged steps');
 assert.equal(engine.savedSeq,1);assert.deepEqual(rejected,[]);
 assert.ok(engine.pending,'the queued click is still queued, not dropped');
});
test('the preview sound of a note drawn during a save is not a write: the refused save is still sent again; a real write is not',async t=>{
 const prior=globalThis.document;
 globalThis.document={body:{classList:{add(){},remove(){}}}};
 t.after(()=>{if(prior===undefined)delete globalThis.document;else globalThis.document=prior;});
 for(const [name,times]of[['preview_pattern_sample',2],['rename_track',1]]){
  const {base,next,view}=stepFixture(),recorded=[];let writes=0,listen=null;
  const engine={ready:true,projectId:'room',loadVersion:1,snapshot:base,pending:next,editSeq:1,onStatus(){},settleSaveWaiters(){},accept(){},onEditSettled(){},onEditRejected(){},
   retryAfterTimelineConflict:CloudEngine.prototype.retryAfterTimelineConflict,patternHistory:{captureEdit:(from,to)=>({from,to}),record:(plan,project,requests)=>recorded.push(requests),invalidate(){}},
   session:{projectId:'room',trackId:null,contextVersion:1,addEventListener:(_,run)=>{listen=run;},removeEventListener(){},refresh:async()=>{engine.session.project=view([0,4,6,8,12],8);},
    async applyProject(before,after){writes++;listen({detail:{name,args:{},result:{}}});if(writes===1)throw Object.assign(new Error('timeline changed'),{status:412,explicitRejection:true});engine.session.project=after;}}};
  const done=CloudEngine.prototype.flushBatch.call(engine);if(times===2){await done;assert.deepEqual(recorded,[[]],'Undo does not see the sound either');}else await assert.rejects(done);
  assert.equal(writes,times,name);
 }
});
test('a step retry refused again is read and merged again; any other edit keeps its single retry',async t=>{
 const prior=globalThis.document;
 globalThis.document={body:{classList:{add(){},remove(){}}}};
 t.after(()=>{if(prior===undefined)delete globalThis.document;else globalThis.document=prior;});
 const {base,next,sourceId,view}=stepFixture({click:[[6,.8],[10,.8]]});
 const reads=[view([0,4,6,8,12],8),view([0,4,6,8,12,14],9)],writes=[];let read=0;
 const engine={ready:true,projectId:'room',loadVersion:1,snapshot:base,pending:next,editSeq:1,onStatus(){},settleSaveWaiters(){},accept(){},onEditSettled(){},
  retryAfterTimelineConflict:CloudEngine.prototype.retryAfterTimelineConflict,patternHistory:{captureEdit:(from,to)=>({from,to}),record(){}},
  session:{projectId:'room',trackId:null,contextVersion:1,addEventListener(){},removeEventListener(){},refresh:async()=>{engine.session.project=reads[read++];},
   async applyProject(before,after){
    writes.push([before.cloud.rawProject.timelineRevision,lit(after,sourceId).join()]);
    if(writes.length<3)throw Object.assign(new Error('timeline changed'),{status:412,explicitRejection:true});
    engine.session.project=after;
   }}};
 await CloudEngine.prototype.flushBatch.call(engine);
 assert.deepEqual(writes,[[7,'0,4,6,8,10,12'],[8,'0,4,6,8,10,12'],[9,'0,4,6,8,10,12,14']]);
 assert.equal(engine.savedSeq,1);
});
