/** Undo of a clip edit is sent for the saved state the view knows. When something else was saved meanwhile, Freestyle refuses it (412) and carries
 * nothing out: the step reads the clips and is sent again, for the state it has just read. What it did not read stays known as older.
 * In the seconds after a take the clip itself is completed too: six decimals with its first edit, then its source and exact length. */
import test from 'node:test';import assert from 'node:assert/strict';
const views=['Vegetable Studio','Trashlab','Disabelton','Illogic Amateur','Illogic Amateur Classic','Street Band'],kits=new Map();
for(const view of views)kits.set(view,Object.assign({},...await Promise.all(['cloud-pattern-history.js','cloud-session.js','cloud-audio-history.js'].map(name=>import(new URL(`../${encodeURIComponent(view)}/${name}`,import.meta.url))))));
const clip=(id,startMs)=>({id,laneId:'vocal',name:id,startMs,durationSec:7,sourceDurationSec:7,audioOffsetSec:0,audioSourceId:null});
const capability={ok:true,actions:[{name:'trim_clip',argumentSchema:{type:'object',properties:{track_id:{type:'string'},clip_id:{type:'string'},start_ms:{type:'integer','x-unit':'milliseconds'},duration_sec:{type:'number','x-unit':'seconds'},audio_offset_sec:{type:'number','x-unit':'seconds into the source'}},required:['track_id','clip_id']}}]};
function rig(view,length=7){
 const {CloudPatternHistory,CloudSession,normalizeCloudProject,audioHistorySide}=kits.get(view);let n=1;
 const raw={id:'p1',title:'T',bpm:120,bpmSource:'set',lanes:[{id:'vocal',name:'vocal',kind:'audio',trackType:'vocal'}],clips:[{...clip('take',0),durationSec:length,sourceDurationSec:length}],patterns:[{id:'beat',name:'Pattern 1',bars:1,lengthTicks:384,pattern:{events:[],sources:[]}}],placements:[],timelineRevision:'r1',_studioApi:{projectId:'p1',etag:'"r1"'}};
 const sent=[],before=[],reads=[],stored=value=>Math.round(value*1e6)/1e6,session=Object.assign(new EventTarget(),{projectId:'p1',trackId:'vocal',contextVersion:1,rawState:{studioApi:true},sameTrack:id=>id==='vocal',projectClipTimingWrites:CloudSession.prototype.projectClipTimingWrites,
  call:async name=>{if(name!=='get_project')return capability;const other=reads.shift();if(other){other(raw);raw.timelineRevision='r'+ ++n;}return structuredClone(raw);},
  action:async(name,args,options)=>{const other=before.shift();if(other){other(raw);raw.timelineRevision='r'+ ++n;}sent.push(options.ifMatch??null);
   if(options.ifMatch!==undefined&&options.ifMatch!==JSON.stringify(raw.timelineRevision))throw Object.assign(new Error('The project timeline changed since that revision.'),{status:412,code:'timeline_revision_conflict'});
   Object.assign(raw.clips.find(row=>row.id===args.clip_id),{startMs:args.start_ms,durationSec:stored(args.duration_sec),audioOffsetSec:stored(args.audio_offset_sec)});raw.timelineRevision='r'+ ++n;return{ok:true,applied:true,applied_ops:1,timelineRevision:raw.timelineRevision};}});
 const engine={projectId:'p1',ready:true,loadVersion:1,session,flush:async()=>{},accept(project){this.project=project;}},history=new CloudPatternHistory({engine});engine.patternHistory=history;history.pause=async()=>{};
 const show=()=>{session.rawProject=structuredClone(raw);engine.project=session.project=normalizeCloudProject(session.rawProject,session.rawState,{projectId:'p1',trackId:'vocal'});history.observe(engine.project);};
 // A take moved from 0 to 2000 ms.
 show();const first=audioHistorySide(engine.project,'take');raw.clips[0].startMs=2000;raw.timelineRevision='r'+ ++n;session.rawProject=structuredClone(raw);engine.project=session.project=normalizeCloudProject(session.rawProject,session.rawState,{projectId:'p1',trackId:'vocal'});
 history.recordExternalStep({kind:'mixer',label:'move',undo:async()=>{},redo:async()=>{}});history.entries[0]={kind:'audio',clipId:'take',laneId:'vocal',before:first,after:audioHistorySide(engine.project,'take')};
 return{raw,engine,session,history,sent,before,reads,show,known:()=>session.rawProject.timelineRevision,start:()=>raw.clips.find(row=>row.id==='take').startMs};
}
for(const view of views){
 test(`${view}: nothing else was saved: one request, taken over from its receipt`,async()=>{
  const r=rig(view);await r.history.apply('undo');assert.deepEqual(r.sent,['"r2"']);assert.equal(r.start(),0);assert.equal(r.known(),'r3');
  await r.history.apply('redo');assert.deepEqual(r.sent,['"r2"','"r3"']);assert.equal(r.start(),2000);assert.equal(r.history.blocked,null);
 });
 test(`${view}: something else was saved at that moment: the step is sent again for the state it read`,async()=>{
  const r=rig(view);r.before.push(raw=>{raw.patterns[0].name='Beat';});await r.history.apply('undo');
  assert.deepEqual(r.sent,['"r2"','"r3"']);assert.equal(r.start(),0);assert.equal(r.history.blocked,null);assert.equal(r.history.index,0);
  await r.history.apply('redo');assert.equal(r.start(),2000);assert.equal(r.history.blocked,null);
 });
 test(`${view}: the pattern it did not read is not taken for the new state`,async()=>{
  const r=rig(view);r.before.push(raw=>{raw.patterns[0].name='Beat';});await r.history.apply('undo');assert.equal(r.session.rawProject.patterns[0].name,'Pattern 1');assert.equal(r.known(),'r2','an edit of the pattern sent for r2 is refused, not written over the other one');
 });
 test(`${view}: a clip that somebody else moved stays where it is`,async()=>{
  const r=rig(view);r.before.push(raw=>{raw.clips[0].startMs=500;});await assert.rejects(r.history.apply('undo'),/changed after this edit/);assert.equal(r.sent.length,1);assert.equal(r.start(),500);assert.ok(r.history.blocked);
 });
 const LONG=11.457395833333333,finish=raw=>{Object.assign(raw.clips[0],{audioSourceId:'src_1',durationSec:11.457395,sourceDurationSec:11.457395});};
 test(`${view}: a take with more decimals than Freestyle keeps: Undo and Redo of its edits`,async()=>{
  const r=rig(view,LONG);for(let round=0;round<2;round++){await r.history.apply('undo');assert.equal(r.history.blocked,null);assert.equal(r.start(),0);assert.equal(r.raw.clips[0].durationSec,11.457396);await r.history.apply('redo');assert.equal(r.history.blocked,null);assert.equal(r.start(),2000);}
 });
 test(`${view}: the clip is completed at any moment of the step`,async()=>{
  for(const at of['sending','confirming','reading','between']){
   const r=rig(view,LONG);if(at==='sending')r.before.push(finish);if(at==='confirming')r.reads.push(finish);if(at==='reading'){r.before.push(()=>{});r.reads.push(finish);}
   await r.history.apply('undo');assert.equal(r.history.blocked,null,at);assert.equal(r.start(),0,at);if(at==='between'){finish(r.raw);r.raw.timelineRevision='r90';}
   await r.history.apply('redo');assert.equal(r.history.blocked,null,at);assert.equal(r.start(),2000,at);assert.equal(r.raw.clips[0].audioSourceId,'src_1',at);await r.history.apply('undo');assert.equal(r.history.blocked,null,at);assert.equal(r.start(),0,at);
  }
 });
 test(`${view}: what somebody else did to the clip at that moment is no completion`,async()=>{
  for(const other of[raw=>{raw.clips[0].name='Other';},raw=>{raw.clips[0].startMs+=1;},raw=>{raw.clips[0].durationSec=9;},raw=>{finish(raw);raw.clips[0].muted=true;}]){const r=rig(view,LONG);r.reads.push(other);await assert.rejects(r.history.apply('undo'),/has not confirmed it/);assert.ok(r.history.blocked);}
 });
}
