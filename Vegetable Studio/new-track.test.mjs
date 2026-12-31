/** A new track works from the click, also in the first seconds of a new project: Mute and Solo while it is still being saved, a track
 * added before the project has its first take, and an audio engine that is still loading. The real functions of all six views. */
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const views=['Vegetable Studio','Trashlab','Disabelton','Illogic Amateur','Illogic Amateur Classic','Street Band'],url=(view,name)=>new URL(`../${encodeURIComponent(view)}/${name}`,import.meta.url),source=view=>readFileSync(url(view,'app.js'),'utf8');
const cut=(text,start,end)=>{const from=text.indexOf(start);assert.ok(from>=0,start);const to=text.indexOf(end,from+1);assert.ok(to>0,end);return text.slice(from,to+end.length);};
const tick=()=>new Promise(resolve=>setImmediate(resolve));

for(const view of views)test(`${view}: Mute on a track that is still being saved is saved right behind it, and is its own Undo step`,async()=>{
 const text=source(view),{createMixerGestures}=await import(url(view,'mixer-gestures.js')),queue=[],sent=[],steps=[],mixerHistoryPending=new Map();let saved=null;
 const key=change=>JSON.stringify([change.target.kind,change.target.id,change.control]);
 const names={
  laneToSend:()=>saved,mixerHistoryPending,mixerChangeKey:key,mixerQueue:{optimistic:()=>null,set:(target,control,value,options)=>{sent.push([target.id,control,value,options.before]);return Promise.resolve({value});}},
  engine:{session:{rawProject:{lanes:[{id:'lane-1',name:'LABS',muted:false,solo:true}]}},patternHistory:{mark:()=>'place',expectCascade(){}}},
  mixerGestures:createMixerGestures({act:(run,options)=>new Promise((done,fail)=>queue.push({run:()=>run().then(done,fail),hide:options.hide})),keyOf:key,show:changes=>{for(const change of changes)mixerHistoryPending.set(key(change),change.value);},clear:changes=>{for(const change of changes)mixerHistoryPending.delete(key(change));}}),
  retainMixerHistory:(saving,step)=>steps.push([step.target.id,step.control,step.before,step.after]),mixerRowKey:(kind,id)=>kind+id,mixerStepLabel:(kind,name)=>kind+name,MIXER_CONTROL_LABELS:{mute:'Mute'},mixerCascade:()=>null,sendLiveMixerFinal(){},mixerScope:()=>null,clientLog(){}};
 const code="const SWITCH_FIELDS={mute:'muted',solo:'soloed'};"+cut(text,'function newTrackSwitch(','\n}\n')+cut(text,'function mixNewTrack(','\n}\n');
 const {press,shown}=new Function(...Object.keys(names),code+'return{press:mixNewTrack,shown:newTrackSwitch};')(...Object.values(names));
 assert.equal(shown('local-1','mute'),null);const first=press('local-1','mute',true);assert.equal(shown('local-1','mute'),true,'lit from the click');assert.deepEqual(sent,[],'there is nothing to send it to yet');
 saved='lane-1';assert.equal(shown('local-1','mute'),true,'still lit when the track is saved');await queue.shift().run();await first;assert.deepEqual(sent,[['lane-1','mute',true,false]]);assert.deepEqual(steps,[['lane-1','mute',false,true]]);assert.equal(shown('local-1','solo'),true,'afterwards the saved value shows');
 saved=null;sent.length=steps.length=0;const undone=press('local-2','mute',true),end=queue[0].hide();assert.equal(shown('local-2','mute'),false,'Undo at once: dark again');saved='lane-1';await queue.shift().run();await undone;end();assert.deepEqual(steps,[['lane-1','mute',false,true]],'the Undo behind it has its step');
 saved=null;const lost=press('local-3','mute',true);const refused=assert.rejects(lost,{name:'AbortError'});await queue.shift().run();await refused;assert.equal(shown('local-3','mute'),null,'the track was not saved: nothing is left over');
});

for(const view of views)test(`${view}: what is added to a new project waits for its first take`,async()=>{
 const text=source(view),run=async(trackIds,waits=[])=>{
  let now=0;const engine={ready:true,projectId:'p',session:{get trackId(){return trackIds.length>1?trackIds.shift():trackIds[0];}}};
  const names={engine,performance:{now:()=>now},cloudQueueTimeoutMs:180000,cloudBlockerReasons:()=>[],cloudBlockerSince:new Map(),clientLog(){},setTimeout:(poll,ms)=>{now+=ms;setImmediate(poll);}};
  const wait=new Function(...Object.keys(names),'let cloudQueueWaits=[];'+cut(text,'const FIRST_TAKE_MS=','\n')+cut(text,'function waitForCloudIdle(','\n}\n')+'return waitForCloudIdle;')(...Object.values(names));await wait('new track');return now;
 };
 assert.equal(await run(['take']),0,'an open project: at once');assert.equal(await run(['','','','take']),120);assert.ok(await run([''])<=15040,'a project that never gets one is not blocked');
});

for(const view of views)test(`${view}: an engine that is still loading is asked again before a new track counts as unconfirmed`,async()=>{
 const text=source(view),loop=cut(text,' for(const until=Date.now()+NATIVE_TRACK_MS','\n   }'),run=async(states,ms=20000)=>{
  let reads=0,now=0;const state=kind=>({studioApi:true,projectId:'p',session:{projectId:'p',ok:true,fullyLoaded:kind!=='loading',instrument_restore:{settled:true,pending:0,failed:0}},tracks:{ok:true,live:true,runtime_ids_available:true,tracks:kind==='loading'?[]:[{id:3,db_track_id:'lane-1',restore_failed:kind==='failed'}]}}),session={rawState:null,refresh:async()=>{session.rawState=state(states[Math.min(reads++,states.length-1)]);return{cloud:{rawState:session.rawState}};}};
  const names={engine:{session},assert(){},scope:{projectId:'p'},laneId:'lane-1',NATIVE_TRACK_MS:ms,Date:{now:()=>now},setTimeout:(done,wait)=>{now+=wait;setImmediate(done);}};
  await new Function(...Object.keys(names),'return(async()=>{'+loop+'})();')(...Object.values(names));return reads;
 };
 assert.equal(await run(['ready']),1);assert.equal(await run(['loading','loading','ready']),3);await assert.rejects(run(['failed']),/unconfirmed/,'a plug-in that failed is reported at once');await assert.rejects(run(['loading'],2000),/unconfirmed/);
});

const row=(id,start,extra={})=>({id,patternId:'p1',track:0,start,length:4,...extra}),model=(clips,extra={})=>({id:'p',name:'P',bpm:140,patterns:[{id:'p1',name:'Pattern 1',length:4,steps:{},notes:[]}],channels:[],clips,audioClips:[],trackNames:[],mutedTracks:[],cloud:{projectId:'p',timelineLaneIds:['l'],rawProject:{id:'p'},rawState:{}},...extra});
for(const view of views)test(`${view}: an edit that Freestyle refuses because the project moved on is sent again, also when more was edited meanwhile`,async()=>{
 globalThis.document||={body:{classList:{add(){},remove(){},toggle(){}}}};const {CloudEngine}=await import(url(view,'cloud-engine.js')),copy=value=>structuredClone(value);
 const run=async({refusals,theirs=null,later=true,error={}})=>{
  const base=model([row('a',0),row('b',8)]),mine=model([row('a',4),row('b',8)]),more=model([row('a',4),row('b',12)]),sent=[],refused=[];
  const session=Object.assign(new EventTarget(),{project:copy(base),projectId:'p',trackId:null,contextVersion:1,lastApplyIdMap:{patterns:{},placements:{}},refresh:async()=>{session.project=copy(theirs||{...base,name:'Moved on '+sent.length});},
   applyProject:async(from,to)=>{sent.push(to.clips.map(clip=>clip.start));if(later&&sent.length===1)engine.pending=copy(more);if(sent.length<=refusals)throw Object.assign(new Error('moved on'),{status:412,...error});session.project=copy({...to,name:from.name});}});
  const engine=Object.assign(Object.create(CloudEngine.prototype),{ready:true,projectId:'p',loadVersion:1,editSeq:1,pending:copy(mine),snapshot:copy(base),_interacting:false,session,accept(saved){this.snapshot=copy(saved);this.localBase=null;},onStatus(){},onEditSettled(){},settleSaveWaiters(){},onEditRejected:problem=>refused.push(problem.message),
   patternHistory:{captureEdit:()=>({}),record(){},invalidate(){},adoptAfterRefusal(){},context:()=>null,blocked:null}});
  await engine.flushBatch().catch(()=>{});return{sent,refused,engine};
 };
 const kept=await run({refusals:2});assert.deepEqual(kept.sent,[[4,8],[4,8],[4,8]]);assert.deepEqual(kept.refused,[]);assert.equal(kept.engine.snapshot.clips[0].start,4,'the first edit is saved');assert.equal(kept.engine.pending.clips[1].start,12,'the one behind it waits for its turn');assert.equal(kept.engine.localBase.clips[0].start,4);
 const moved=await run({refusals:1,theirs:model([row('a',16),row('b',8)])});assert.equal(moved.sent.length,1,'somebody else moved this clip: nothing is overwritten');assert.equal(moved.refused.length,1);
 const unsure=await run({refusals:1,error:{operationUncertain:true}});assert.equal(unsure.sent.length,1,'an unknown result is never repeated');
});

for(const view of views)test(`${view}: an edit that still waits does not take back what is saved meanwhile`,async()=>{
 const {CloudEngine}=await import(url(view,'cloud-engine.js')),copy=value=>structuredClone(value),base=model([row('a',0),row('b',8)]),mine=model([row('a',4),row('b',8)]),theirs=model([row('a',0),row('b',16)],{bpm:120});
 const make=extra=>{const shown=[],engine=Object.assign(Object.create(CloudEngine.prototype),{ready:true,projectId:'p',snapshot:copy(base),pending:copy(mine),localBase:null,rebaseIds:null,patternHistory:{observe(){}},onProject:project=>shown.push(project),...extra});return{engine,shown};};
 const waits=make();waits.engine.accept(copy(theirs));assert.deepEqual(waits.engine.pending.clips.map(clip=>clip.start),[4,16],'its own clip only');assert.equal(waits.engine.pending.bpm,120);assert.deepEqual(waits.shown.at(-1).clips.map(clip=>clip.start),[4,16],'the edit stays on screen');assert.equal(waits.engine.localBase,null);
 const behind=make({sending:copy(mine),pending:model([row('a',4),row('b',8),row('c',24)])});behind.engine.accept(copy(theirs));assert.equal(behind.engine.pending.clips[1].start,8,'behind an edit on its way: it stays on that one');assert.deepEqual(behind.shown.at(-1).clips.map(clip=>clip.id),['a','b','c']);
 const clash=make();clash.engine.accept(model([row('b',8)]));assert.deepEqual(clash.engine.localBase.clips.map(clip=>clip.start),[0,8],'its target is gone: the save compares it with the right project and says so');
 const other=make();other.engine.accept({...copy(theirs),id:'q',cloud:{...theirs.cloud,projectId:'q'}});assert.equal(other.shown.at(-1).clips[0].start,0,'another project');
});

for(const view of views)test(`${view}: what Freestyle puts into a new project does not lock Undo, a change of what was there does`,async()=>{
 const {onlyAddedRows,STARTER_MS,CloudPatternHistory}=await import(url(view,'cloud-pattern-history.js'));
 const before={patterns:[{id:'p1',name:'Pattern 1'}],outside:{bpm:120,clips:[{id:'a',start:0}],channels:[]}},added={patterns:[{id:'p1',name:'Pattern 1'}],outside:{bpm:120,clips:[{id:'a',start:0},{id:'b',start:4}],channels:[{id:'c',name:'LABS'}]}};
 assert.equal(onlyAddedRows(before,added),true);assert.equal(onlyAddedRows(before,before),false,'nothing was added');assert.equal(onlyAddedRows(added,before),false,'something is gone');
 const moved=structuredClone(added);moved.outside.clips[0].start=8;assert.equal(onlyAddedRows(before,moved),false,'a clip that was there moved');
 const arrival=(next,age)=>{const history=Object.assign(Object.create(CloudPatternHistory.prototype),{baseline:structuredClone(before),openedAt:Date.now()-age});return[history.starterArrival(next),history.baseline.outside.clips.length];};
 assert.deepEqual(arrival(added,1000),[true,2],'taken over as the new starting point');assert.deepEqual(arrival(moved,1000),[false,1]);assert.deepEqual(arrival(added,STARTER_MS+1000),[false,1],'later it is somebody\'s edit');
});

for(const view of views)test(`${view}: Freestyle finishes a take while its copy is being saved: the take's Undo step stays`,async()=>{
 const {finishedMeanwhile}=await import(url(view,'cloud-pattern-history.js')),raw=extra=>({id:'a',laneId:'l',startMs:0,durationSec:3.13,audioSourceId:null,...extra}),row=extra=>({id:'a',start:0,cloudRaw:raw(extra)});
 const before={patterns:[{id:'p',pattern:{sources:[{id:'plugin:labs',kind:'plugin'}]}}],outside:{clips:[],audioClips:[row()],channels:[]},savedMetadata:{key:null,scale:null,counts:{clips:1}}};
 const next=structuredClone(before);next.outside.audioClips=[row({audioSourceId:'src'}),{id:'b',start:6,cloudRaw:raw({id:'b'})}];Object.assign(next.savedMetadata,{key:'C',scale:'major',counts:{clips:2}});next.patterns[0].pattern.sources[0].laneId='l';
 const own=finishedMeanwhile(before,next);assert.equal(own.baseline.savedMetadata.key,'C');assert.equal(own.baseline.savedMetadata.scale,'major');assert.equal(own.baseline.outside.audioClips[0].cloudRaw.audioSourceId,'src');assert.equal(own.baseline.patterns[0].pattern.sources[0].laneId,'l');
 assert.deepEqual([own.baseline.outside.audioClips.length,own.baseline.savedMetadata.counts.clips],[1,1],'the copy is left to be judged');assert.equal(before.savedMetadata.key,null,'the old state is not touched');
 const edited=structuredClone(before);edited.outside.audioClips[0].start=8;edited.savedMetadata.key='C';assert.equal(finishedMeanwhile(before,edited).baseline.outside.audioClips[0].start,0,'a move is not taken over');
 const changed=structuredClone(before);changed.outside.audioClips[0].start=8;assert.equal(finishedMeanwhile(before,changed),null);
});
