/** Undo and Redo of an imported file and of a new track: when Freestyle puts a track back it numbers the rows of the
 * patterns on the timeline again. That is not an edit by someone else, and Undo has to go on working after it. */
import test from 'node:test';import assert from 'node:assert/strict';
import {AudioImportHistoryController} from './cloud-audio-import-history.js';
import {LaneCreateHistoryController} from './cloud-lane-create-history.js';
const lane=(id,extra={})=>({id,name:id,kind:'audio',trackType:'vocal',...extra}),clip={id:'clip-new',laneId:'lane-new',name:'Short.wav',startMs:8625,durationSec:4,audioOffsetSec:0};
const project=()=>({id:'p1',title:'New',lanes:[lane('labs',{kind:'instrument',trackType:'instrument'})],clips:[],patterns:[{id:'pat',name:'Pattern 1',pattern:{sources:[]}}],placements:[{id:'place',patternId:'pat',laneId:'labs',startMs:0,durationMs:2000,displayOrder:1001,updatedAt:'a'}],counts:{lanes:1,clips:0,patterns:1,placements:1},_studioApi:{projectId:'p1',etag:'"1"'}});
const counted=raw=>{for(const key of ['lanes','clips','patterns','placements'])raw.counts[key]=raw[key].length;return raw;};
const service=(withClip,onRestore=()=>{})=>{
 let saved=project(),n=1;const before=structuredClone(saved),put=()=>{saved.lanes.push(lane('lane-new'));if(withClip)saved.clips.push(structuredClone(clip));counted(saved);saved._studioApi.etag=`"${++n}"`;};put();
 const call=async name=>{
  if(name==='delete_lane'){saved.lanes=saved.lanes.filter(l=>l.id!=='lane-new');saved.clips=[];counted(saved);saved._studioApi.etag=`"${++n}"`;return{ok:true,laneId:'lane-new',deletedClipIds:withClip?['clip-new']:[]};}
  assert.equal(name,'restore_lane');put();saved.placements[0].displayOrder++;saved.placements[0].updatedAt=`b${n}`;onRestore(saved);return{ok:true,laneId:'lane-new'};
 };
 return{before,after:structuredClone(saved),getProject:()=>saved,getScope:()=>({projectId:'p1',trackId:'labs'}),read:async()=>saved,call};
};
const make={
 'an imported file':onRestore=>{const s=service(true,onRestore);return new AudioImportHistoryController({...s,clipId:'clip-new'});},
 'a new track':onRestore=>{const s=service(false,onRestore);return new LaneCreateHistoryController({...s,laneId:'lane-new'});},
};
for(const [what,create]of Object.entries(make)){
 test(`${what}: undo, redo, undo and redo again`,async()=>{
  const history=create();
  assert.equal((await history.undo()).status,'undone');assert.equal((await history.redo()).status,'committed');
  assert.equal((await history.undo()).status,'undone');assert.equal((await history.redo()).status,'committed');
 });
 test(`${what}: what somebody else saves meanwhile is noticed, and the step is done all the same`,async()=>{
  for(const change of [{startMs:500},{laneId:'other'},{patternId:'other'}]){const history=create(saved=>Object.assign(saved.placements[0],change));assert.deepEqual((await history.undo()).others,[]);const done=await history.redo();assert.equal(done.status,'committed');assert.deepEqual(done.others,['/placements/0/'+Object.keys(change)[0]]);}
 });
 test(`${what}: a project that moves on again and again only delays the step; when it does not end, nothing was applied`,async()=>{
  const refused=()=>Object.assign(new Error('The project timeline changed since that revision; nothing was applied.'),{status:412,explicitRejection:true}),history=create(),call=history.call,waits=[];history.pause=async ms=>{waits.push(ms);};
  let left=4,sent=0;const keys=new Set();history.call=async(name,args,headers)=>{sent++;keys.add(headers.idempotencyKey);if(left-->0)throw refused();return call(name,args,headers);};
  assert.equal((await history.undo()).status,'undone');assert.equal(sent,5);assert.equal(keys.size,5,'every try has its own key');assert.ok(waits.length===3&&waits.every((ms,at)=>!at||ms>waits[at-1]));
  left=Infinity;await assert.rejects(history.redo(),error=>error.historyTransient===true&&error.operationUncertain===false);assert.equal(history.snapshot().status,'undone');left=0;assert.equal((await history.redo()).status,'committed','it can be pressed again');
 });
}
test('what others save while a file or a track is on its way does not cost the Undo step',async()=>{
 for(const withClip of [true,false]){
  const s=service(withClip),other={id:'place-2',patternId:'pat',laneId:'labs',startMs:4000,durationMs:2000,displayOrder:1002,updatedAt:'c'};
  s.getProject().placements.push(other);s.getProject().lanes.push(lane('theirs'));s.getProject().patterns[0].name='Renamed';counted(s.getProject());s.after=structuredClone(s.getProject());
  const history=withClip?new AudioImportHistoryController({...s,clipId:'clip-new'}):new LaneCreateHistoryController({...s,laneId:'lane-new'});
  assert.equal((await history.undo()).status,'undone');const left=s.getProject();
  assert.deepEqual([left.lanes.map(l=>l.id),left.clips.length,left.placements.length,left.patterns[0].name],[['labs','theirs'],0,2,'Renamed']);assert.equal((await history.redo()).status,'committed');
 }
});
