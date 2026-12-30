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
 test(`${what}: a pattern that really moved meanwhile is still noticed`,async()=>{
  for(const change of [{startMs:500},{laneId:'other'},{patternId:'other'}]){const history=create(saved=>Object.assign(saved.placements[0],change));await history.undo();await assert.rejects(history.redo(),/Unrelated saved content changed/);}
 });
}
