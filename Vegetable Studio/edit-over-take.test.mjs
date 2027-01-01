/** An edit of a new take that is made or saved while Freestyle completes that take (source, exact length, the tempo of a new project) is put onto the
 * completed project and sent again. An edit of something that somebody else changed meanwhile is still refused. */
import test from 'node:test';import assert from 'node:assert/strict';
const views=['Vegetable Studio','Trashlab','Disabelton','Illogic Amateur','Illogic Amateur Classic','Street Band'],kits=new Map();
for(const view of views){const parts=await Promise.all(['cloud-edit-rebase.js','cloud-session.js','held-edits.js'].map(name=>import(new URL(`../${encodeURIComponent(view)}/${name}`,import.meta.url))));kits.set(view,Object.assign({},...parts));}
const clip=(extra={})=>({id:'take',laneId:'vocal',name:'Vocal 1',startMs:0,durationSec:7.723,sourceDurationSec:7.723,audioOffsetSec:0,audioSourceId:null,updatedAt:'1',...extra});
const placement=(extra={})=>({id:'one',patternId:'beat',laneId:'drums',name:'Pattern 1',busId:'master',startMs:4000,durationMs:2000,loopDurationMs:2000,loopPhaseMs:0,offsetMs:0,repeatCount:1,windowMs:null,muted:false,soloed:false,notes:[{startMs:1000}],sourceBusOverrides:{},timingBpm:null,updatedAt:'1',...extra});
const project=(view,{bpm=120,take={},one={}}={})=>{const raw={id:'p1',title:'T',bpm,bpmSource:bpm===120?'default':'set',lanes:[{id:'vocal',name:'vocal',kind:'audio',trackType:'vocal'},{id:'drums',name:'drums',kind:'pattern'}],clips:[clip(take)],patterns:[{id:'beat',name:'Pattern 1',bars:1,lengthTicks:384,pattern:{events:[],sources:[]}}],placements:[placement(one)],counts:{lanes:2,clips:1,patterns:1,placements:1},timelineRevision:'1',_studioApi:{projectId:'p1',etag:'"1"'}};return kits.get(view).normalizeCloudProject(raw,{studioApi:true},{projectId:'p1',trackId:'vocal'});};
const edit=(base,change)=>{const next=structuredClone(base);change(next);return next;},source={audioSourceId:'src',durationSec:7.7225,sourceDurationSec:7.7225,updatedAt:'2'},followed={startMs:4068,durationMs:2034,loopDurationMs:2034,timingBpm:118,notes:[{startMs:1017}],updatedAt:'2'};
for(const view of views)test(`${view}: an edit over a take that is being completed`,()=>{
 const {editTargetsUnchanged,rebaseLocalEdits}=kits.get(view),base=project(view),moveTake=edit(base,next=>{next.audioClips[0].start+=4;}),moveBeat=edit(base,next=>{next.clips[0].start+=4;}),near=(a,b)=>assert.ok(Math.abs(a-b)<.01,a+' '+b);
 for(const [name,now]of Object.entries({tempo:{bpm:118},source:{take:source},both:{bpm:118,take:source},all:{bpm:118,take:source,one:followed}})){
  const fresh=project(view,now);assert.equal(editTargetsUnchanged(base,moveTake,fresh).ok,true,'the take, '+name);const sent=rebaseLocalEdits(moveTake,base,fresh,{});assert.equal(sent.audioClips[0].start,4);assert.equal(sent.bpm,fresh.bpm);assert.equal(sent.audioClips[0].length,fresh.audioClips[0].length,'the completed length stays');
  assert.equal(editTargetsUnchanged(base,moveBeat,fresh).ok,true,'the pattern clip, '+name);const beat=rebaseLocalEdits(moveBeat,base,fresh,{});near(beat.clips[0].start,12);assert.equal(beat.clips[0].length,fresh.clips[0].length);
 }
});
for(const view of views)test(`${view}: what somebody else did to the same clip is not overwritten`,()=>{
 const {editTargetsUnchanged}=kits.get(view),base=project(view),moveTake=edit(base,next=>{next.audioClips[0].start+=4;}),moveBeat=edit(base,next=>{next.clips[0].start+=4;});
 for(const [name,take]of Object.entries({moved:{startMs:500},renamed:{name:'Other'},trimmed:{durationSec:5},'another recording':{audioSourceId:'other',durationSec:3,sourceDurationSec:3},'completed and moved':{...source,startMs:500}}))for(const bpm of[120,118])assert.equal(editTargetsUnchanged(base,moveTake,project(view,{bpm,take})).ok,false,name+' at '+bpm);
 for(const [name,one]of Object.entries({moved:{startMs:4500},longer:{durationMs:4000,loopDurationMs:4000},'followed and moved':{...followed,startMs:4100},renamed:{...followed,name:'Other'}}))for(const bpm of[120,118])assert.equal(editTargetsUnchanged(base,moveBeat,project(view,{bpm,one})).ok,false,name+' at '+bpm);
 const unique=edit(base,next=>{next.clips[0].patternId='copy';});assert.equal(editTargetsUnchanged(base,unique,project(view,{bpm:118,one:followed})).ok,false,'a copy of the pattern was made from the old content');
});
for(const view of views)test(`${view}: an edit that still waits is not taken for a move by somebody else when the tempo arrives`,()=>{
 const {movedElsewhere}=kits.get(view),at=(bpm,take=500,one={})=>project(view,{bpm,take:{startMs:take},one}),base=at(120),moveTake=edit(base,next=>{next.audioClips[0].start+=4;}),moveBeat=edit(base,next=>{next.clips[0].start+=4;});
 for(const one of[{},followed]){const saved=at(118,500,one);assert.equal(movedElsewhere(moveTake,base,base,saved),null);assert.equal(movedElsewhere(moveBeat,base,base,saved),null);}
 for(const bpm of[120,118]){assert.equal(movedElsewhere(moveTake,base,base,at(bpm,900))?.id,'take');assert.equal(movedElsewhere(moveBeat,base,base,at(bpm,500,{startMs:4500}))?.id,'one');}
});
for(const view of views)test(`${view}: the audio engine's tempo does not replace the saved one`,async()=>{
 const {CloudSession}=await import(new URL(`../${encodeURIComponent(view)}/cloud-session.js`,import.meta.url)),session=new CloudSession({call:async()=>({})});
 session.projectId='p1';session.rawProject={id:'p1',bpm:118,bpmSource:'set'};session.project={id:'p1',bpm:118};
 session.adoptTransport({is_playing:false,position_seconds:0,bpm:120},{source:'live'});assert.equal(session.project.bpm,118,'the engine has not followed yet');
 session.rawProject={id:'p1'};session.adoptTransport({is_playing:false,position_seconds:0,bpm:97},{source:'live'});assert.equal(session.project.bpm,97,'a project that comes without a tempo plays at the engine\'s');
});
