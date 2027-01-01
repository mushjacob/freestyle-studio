/** A tempo typed by hand is saved in two parts: the tempo, then the pattern clips, which stay on their beats. The Freestyle page writes the same clips
 * at that moment. When ours are refused for it, the view reads, compares and writes what is left; it does not say "Not saved". */
import test from 'node:test';import assert from 'node:assert/strict';
import {followTempoPlacements} from '../Disabelton/abl-tempo-follow.js';
const views=['Vegetable Studio','Trashlab','Disabelton','Illogic Amateur','Illogic Amateur Classic','Street Band'],kits=new Map();
for(const view of views)kits.set(view,Object.assign({},...await Promise.all(['cloud-edit-rebase.js','cloud-session.js','cloud-engine.js'].map(name=>import(new URL(`../${encodeURIComponent(view)}/${name}`,import.meta.url))))));
const row=(id,extra={})=>({id,patternId:'beat',laneId:'drums',name:'Pattern 1',busId:'master',startMs:0,durationMs:2000,loopDurationMs:2000,loopPhaseMs:0,offsetMs:0,repeatCount:1,windowMs:null,muted:false,soloed:false,gain:1,displayOrder:1,notes:[],sourceBusOverrides:{},timingBpm:null,createdAt:'2027-01-01T00:00:00Z',updatedAt:'2027-01-01T00:00:00Z',...extra});
const followed=(bpm,extra={})=>({durationMs:Math.round(240000/bpm),loopDurationMs:Math.round(240000/bpm),timingBpm:bpm,updatedAt:'2027-01-01T00:00:09Z',...extra});
const project=(view,{bpm=120,one={},two={},name='Pattern 1'}={})=>{const raw={id:'p1',title:'T',bpm,bpmSource:'set',lanes:[{id:'vocal',name:'vocal',kind:'audio',trackType:'vocal'},{id:'drums',name:'drums',kind:'pattern'}],clips:[{id:'take',laneId:'vocal',name:'take',startMs:3000,durationSec:7,sourceDurationSec:7,audioOffsetSec:0,audioSourceId:'s'}],patterns:[{id:'beat',name,bars:1,lengthTicks:384,pattern:{events:[],sources:[]}}],placements:[row('one',one),row('two',{startMs:5000,displayOrder:2,...two})],timelineRevision:'r1'};return kits.get(view).normalizeCloudProject(raw,{studioApi:true},{projectId:'p1',trackId:'vocal'});};
const typed=(base,bpm,follow)=>{const next=structuredClone(base);if(follow)followTempoPlacements(next,base.bpm,bpm);next.bpm=bpm;return next;};
for(const view of views){
 const {restOfTempoEdit,serializeCloudPlacement,CloudEngine}=kits.get(view),writes=(from,to)=>to.clips.filter(clip=>JSON.stringify(serializeCloudPlacement(clip,to))!==JSON.stringify(serializeCloudPlacement(from.clips.find(row=>row.id===clip.id),from))).map(clip=>[clip.cloudId??clip.id,serializeCloudPlacement(clip,to)]);
 for(const follow of[false,true])test(`${view}: the clips the page has written keep their new lengths and go to their beats (${follow?'lengths written by the view too':'places only'})`,()=>{
  for(const bpm of[97,140,118]){
   const base=project(view),next=typed(base,bpm,follow),start=Math.round(10*60000/bpm);
   for(const page of[followed(bpm),{}]){const fresh=project(view,{bpm,one:page,two:page}),rest=restOfTempoEdit(base,next,fresh);assert.ok(rest,bpm+'');const left=writes(fresh,rest).filter(([,body])=>body.startMs>0);assert.deepEqual(left.map(([id,body])=>[id,body.startMs]),[['two',start]],'at '+bpm);if(page.durationMs||follow)assert.ok(Math.abs(left[0][1].durationMs-page.durationMs)<=1||follow,'length');assert.equal(rest.bpm,bpm);}
   const there=project(view,{bpm,one:followed(bpm),two:followed(bpm,{startMs:start})}),rest=restOfTempoEdit(base,next,there);assert.deepEqual(writes(there,rest),[],'the page has done all of it');
  }
 });
 test(`${view}: what somebody else did is not written over, and other edits are not repeated this way`,()=>{
  const base=project(view),next=typed(base,97);
  for(const two of[{startMs:5500},followed(97,{startMs:7000}),followed(97,{startMs:5100,muted:true})]){const fresh=project(view,{bpm:97,one:followed(97),two});assert.deepEqual(writes(fresh,restOfTempoEdit(base,next,fresh)),[],JSON.stringify(two));}
  const renamed=project(view,{bpm:97,one:followed(97),two:followed(97,{name:'Other',durationMs:4000,loopDurationMs:4000})}),left=writes(renamed,restOfTempoEdit(base,next,renamed));assert.deepEqual(left.map(([id,body])=>[id,body.name,body.durationMs]),[['two','Other',4000]],'only its place');
  assert.equal(restOfTempoEdit(base,next,project(view,{bpm:120})),null,'the tempo is not saved');const more=typed(base,97);more.patterns[0].name='Beat';assert.equal(restOfTempoEdit(base,more,project(view,{bpm:97})),null);const muted=typed(base,97);muted.clips[0].cloudRaw.muted=true;assert.equal(restOfTempoEdit(base,muted,project(view,{bpm:97})),null);
  const moved=typed(base,97);moved.clips.pop();assert.equal(restOfTempoEdit(base,moved,project(view,{bpm:97})),null);assert.equal(restOfTempoEdit(base,structuredClone(base),base),null);
 });
 test(`${view}: a second tempo right after the first, when the view has not seen the new lengths yet`,()=>{
  const base=project(view,{bpm:97}),next=typed(base,140,true);next.patterns[0].cloudStepPiano=[{channelId:'kick',sourceId:'kick',entries:[]}];const fresh=project(view,{bpm:140,one:followed(97),two:followed(97)}),left=writes(fresh,restOfTempoEdit(base,next,fresh));
  assert.deepEqual(left.map(([id,body])=>[id,body.startMs,body.durationMs]),[['two',Math.round(5000*97/140),2474]],'the lengths are the page\'s, the outdated ones are not written');
 });
 test(`${view}: after a new tempo the project is read again`,async()=>{
  const {CloudEngine}=kits.get(view),asked=[],session=Object.assign(new EventTarget(),{call:async()=>({})});let engine;try{engine=new CloudEngine({session});}catch{engine=null;}
  assert.ok(engine);engine.readTakeAgain=after=>{asked.push([...after]);};session.dispatchEvent(new CustomEvent('action',{detail:{name:'rename_track'}}));assert.equal(asked.length,0);session.dispatchEvent(new CustomEvent('action',{detail:{name:'set_project_tempo'}}));assert.deepEqual(asked,[[1200,3000]]);
 });
 test(`${view}: a clip refused after the tempo was saved is written again, after anything else it is not`,async()=>{
  const base=project(view),next=typed(base,97),fresh=project(view,{bpm:97,one:followed(97),two:followed(97)}),run=(requests,error={status:412})=>{const session={projectId:'p1',trackId:'vocal',contextVersion:1,rawProject:fresh.cloud?.rawProject,refresh:async()=>{session.project=fresh;}},history={blocked:null,context:()=>({projectId:'p1'}),captureEdit:()=>({kind:'x'}),adoptAfterRefusal(){}},engine=Object.assign(Object.create(CloudEngine.prototype),{ready:true,projectId:'p1',loadVersion:1,session,patternHistory:history,pending:null});return engine.retryAfterTimelineConflict(Object.assign(new Error('refused'),error),{base,next,requests});};
  const tempo={name:'set_project_tempo'},again=await run([tempo]);assert.equal(again.base.bpm,97);assert.deepEqual(writes(again.base,again.next).map(([id])=>id),['two']);
  assert.equal(await run([tempo,{name:'update_pattern_placement'}]),null);assert.equal(await run([{name:'rename_track'}]),null);assert.equal(await run([tempo],{status:412,operationUncertain:true}),null);assert.equal(await run([tempo],{status:500}),null);
 });
}
