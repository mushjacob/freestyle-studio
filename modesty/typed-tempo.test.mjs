/** A tempo typed into the toolbar: the save writes the tempo and then each pattern clip at its new place. Freestyle stores whole milliseconds;
 * at most tempos a beat is none, so the clip was refused ("has the wrong type") and the save stopped after the tempo. */
import test from 'node:test';import assert from 'node:assert/strict';
import {CloudSession,normalizeCloudProject} from './cloud-session.js';
const placement=(id,extra={})=>({id,patternId:'beat',laneId:'drums',name:'Pattern 1',busId:'master',startMs:4000,durationMs:2000,loopDurationMs:2000,loopPhaseMs:0,offsetMs:0,repeatCount:1,windowMs:null,muted:false,soloed:false,displayOrder:1,sourceBusOverrides:{},...extra});
function rig(one){
 const raw={id:'p1',title:'T',bpm:120,bpmSource:'set',lanes:[{id:'drums',name:'drums',kind:'pattern'}],clips:[],patterns:[{id:'beat',name:'Pattern 1',bars:1,lengthTicks:384,pattern:{events:[],sources:[]}}],placements:[placement('one',one)]};
 const session=new CloudSession({call:async()=>({})}),sent=[];Object.assign(session,{projectId:'p1',trackId:'t',rawProject:raw,project:normalizeCloudProject(raw,{},{projectId:'p1',trackId:'t'}),action:async(name,args)=>{sent.push([name,structuredClone(args)]);return{ok:true};},refresh:async()=>{}});return{session,sent};
}
test('a typed tempo is saved with its pattern clips, in whole milliseconds',async()=>{
 for(const bpm of[97,118,140,173.5,60]){
  const {session,sent}=rig(),next=structuredClone(session.project);next.bpm=bpm;await session.applyProject(session.project,next);assert.deepEqual(sent.map(([name])=>name),['set_project_tempo','update_pattern_placement']);
  const body=sent[1][1].placement;assert.equal(body.startMs,Math.round(8*60000/bpm));for(const key of['startMs','durationMs','loopDurationMs','offsetMs','loopPhaseMs','windowMs'])assert.ok(!Object.hasOwn(body,key)||Number.isInteger(body[key]),key+' at '+bpm+': '+body[key]);
 }
});
test('a moved clip without a trim window sends none',async()=>{
 const {session,sent}=rig(),next=structuredClone(session.project);next.clips[0].start+=1;await session.applyProject(session.project,next);assert.deepEqual([sent[0][1].placement.startMs,Object.hasOwn(sent[0][1].placement,'windowMs')],[4500,false]);
});
test('a trim window is sent, and so is taking it away',async()=>{
 const trimmed=rig({windowMs:1000}),next=structuredClone(trimmed.session.project);next.clips[0].start+=1;await trimmed.session.applyProject(trimmed.session.project,next);assert.equal(trimmed.sent[0][1].placement.windowMs>0,true);
 const open=rig({windowMs:1000}),whole=structuredClone(open.session.project);whole.clips[0].cloudRaw.windowMs=null;whole.clips[0].length=4;await open.session.applyProject(open.session.project,whole);assert.equal(open.sent[0][1].placement.windowMs,null);
});
test('the audio engine\'s older tempo does not replace the saved one',()=>{
 const {session}=rig();session.rawProject.bpm=session.project.bpm=97;session.adoptTransport({is_playing:false,position_seconds:0,bpm:120},{source:'live'});assert.equal(session.project.bpm,97);
 delete session.rawProject.bpm;session.adoptTransport({is_playing:false,position_seconds:0,bpm:110},{source:'live'});assert.equal(session.project.bpm,110);
});

// One request for the tempo and its pattern clips (one-step-tempo.js), where Freestyle knows it.
const answer=(rows,bpm)=>({ok:true,bpm,previousBpm:120,placementsMode:'keep_beat',placements:rows.map(row=>({...row,startMs:Math.round(row.startMs*120/bpm),durationMs:Math.round(row.durationMs*120/bpm),loopDurationMs:Math.round(row.loopDurationMs*120/bpm),timingBpm:bpm})),timelineRevision:'r8'});
function both(reply){
 const raw={id:'p1',title:'T',bpm:120,bpmSource:'set',lanes:[{id:'drums',name:'drums',kind:'pattern'}],clips:[],patterns:[{id:'beat',name:'Pattern 1',bars:1,lengthTicks:384,pattern:{events:[],sources:[]}}],placements:[placement('one'),placement('two',{startMs:9000,displayOrder:2})]};
 const session=new CloudSession({call:async()=>({})}),sent=[];Object.assign(session,{projectId:'p1',trackId:'t',rawProject:raw,project:normalizeCloudProject(raw,{},{projectId:'p1',trackId:'t'}),refresh:async()=>{},action:async(name,args)=>{sent.push(name==='set_project_tempo'?[name,structuredClone(args)]:[name,args.placement_id,args.placement.startMs,args.placement.durationMs]);return name==='set_project_tempo'?reply(raw.placements,args):{ok:true};}});return{session,sent};
}
test('where Freestyle saves the clips with the tempo, only a clip that was moved too is written',async()=>{
 const {session,sent}=both((rows,{bpm})=>answer(rows,bpm)),next=structuredClone(session.project);next.bpm=97;await session.applyProject(session.project,next);assert.deepEqual(sent,[['set_project_tempo',{bpm:97,placements:'keep_beat'}]]);
 const moved=both((rows,{bpm})=>answer(rows,bpm)),other=structuredClone(moved.session.project);other.bpm=97;other.clips[0].start+=4;await moved.session.applyProject(moved.session.project,other);assert.deepEqual(moved.sent.slice(1),[['update_pattern_placement','one',Math.round(12*60000/97),Math.round(4*60000/97)]]);
});
test('where it does not know the request, the clips are written as before',async()=>{
 const clips=[['one',Math.round(8*60000/97)],['two',Math.round(18*60000/97)]],written=sent=>sent.filter(([name])=>name==='update_pattern_placement').map(([,id,start])=>[id,start]),tempos=sent=>sent.filter(([name])=>name==='set_project_tempo').map(([,args])=>args);
 const silent=both(()=>({ok:true,bpm:97})),next=structuredClone(silent.session.project);next.bpm=97;await silent.session.applyProject(silent.session.project,next);assert.deepEqual(written(silent.sent),clips);assert.equal(tempos(silent.sent).length,1);
 const strict=both((rows,args)=>{if(args.placements)throw Object.assign(new Error('unknown field'),{status:400});return{ok:true};});
 for(const count of[2,3]){const again=structuredClone(strict.session.project);again.bpm=97;await strict.session.applyProject(strict.session.project,again);assert.equal(tempos(strict.sent).length,count);}assert.deepEqual(tempos(strict.sent),[{bpm:97,placements:'keep_beat'},{bpm:97},{bpm:97}]);
});
test('the request passes the adapter, and its new timeline revision guards the next clip',async()=>{
 const fs=await import('node:fs'),{StudioApiAdapter}=await import('./studio-api-adapter.js'),{StudioApiClient,StudioApiResponse}=await import('./studio-api-client.js'),spec=JSON.parse(fs.readFileSync(new URL('./docs/studio-openapi.json',import.meta.url),'utf8')),{generateStudioManifest}=await import('./studio-api-client.js'),manifest=await generateStudioManifest(spec,{hash:false});
 const [call]=await new StudioApiAdapter({},{spec}).resolve('set_project_tempo',{project_id:'p1',bpm:97,placements:'keep_beat'});assert.equal(call.operationId,'setProjectTempo');assert.deepEqual(call.body,{bpm:97,placements:'keep_beat'});
 const tempo={path:{project_id:'p1'},body:call.body},guard=reply=>{const client=new StudioApiClient({transport:async()=>new StudioApiResponse(200,reply,{ETag:'"4"'}),manifest});client.seedEtag('updatePatternPlacement','"r7"',{path:{project_id:'p1',placement_id:'one'}});return client.call('setProjectTempo',tempo).then(()=>[client.etagFor('updatePatternPlacement',{path:{project_id:'p1',placement_id:'one'}}),client.etagFor('setProjectTempo',tempo)]);};
 assert.deepEqual(await guard({ok:true,timelineRevision:'r8',response:{placementsMode:'keep_beat'}}),['"r8"','"4"']);assert.deepEqual(await guard({ok:true,bpm:97}),['"r7"','"4"']);
});
test('an answer that got lost is asked for by the transport, with the same key, and never by a second request',async()=>{
 const fs=await import('node:fs'),{repeatable}=await import('./repeat-writes.js'),spec=JSON.parse(fs.readFileSync(new URL('./docs/studio-openapi.json',import.meta.url),'utf8')),operation=Object.values(spec.paths).flatMap(path=>Object.values(path)).find(item=>item?.operationId==='setProjectTempo');
 const parameters=(operation.parameters||[]).map(item=>item.$ref?item.$ref.slice(2).split('/').reduce((value,key)=>value[key],spec):item);assert.deepEqual(repeatable({...operation,method:'PUT',parameters},'setProjectTempo'),[429,500,502,503,504]);
 const {session,sent}=both(()=>{throw Object.assign(new Error('no answer'),{status:502});}),next=structuredClone(session.project);next.bpm=97;await assert.rejects(session.applyProject(session.project,next));assert.equal(sent.length,1);
});
