/** A typed tempo is saved in one step with the pattern clips on it (one-step-tempo.js): one request, no clip is written again, and Undo and Redo
 * are the same request with the other tempo. A server that does not know the field gets what it always got. Real engine, session and history. */
import test from 'node:test';import assert from 'node:assert/strict';
const views=['Vegetable Studio','Disabelton'],at=(view,name)=>new URL(`../${encodeURIComponent(view)}/${name}`,import.meta.url),copy=value=>structuredClone(value);
globalThis.document??=Object.assign(new EventTarget(),{hidden:true,visibilityState:'hidden',body:{classList:{add(){},remove(){},toggle(){},contains:()=>false}}});
const refused=(status,message)=>Object.assign(new Error(message),{status});
const timeMap=(bpm,revision)=>({fingerprint:`f${bpm}-${revision}`,implicit:false,isConstantTempo:true,meter:[{bar:1,denominator:4,numerator:4,tick:0,ticks_per_bar:384}],meterChanges:1,patternMeters:0,ppq:96,revision,tempo:[{bpm,curve:'constant',tick:0}],tempoSegments:1});
// A server as the contract describes it. `mode`: keeps, refuses (400 for the field) or ignores it.
async function rig(t,view,{mode='keeps',bpm=120}={}){
 const [{CloudSession},{CloudEngine},{planCall},{withRepeats},{STUDIO_API_METADATA}]=await Promise.all(['cloud-session.js','cloud-engine.js','studio-api-adapter.js','repeat-writes.js','studio-api-client.js'].map(name=>import(at(view,name))));
 const follow=view==='Disabelton'?(await import(at(view,'abl-tempo-follow.js'))).followTempoPlacements:()=>0;
 const ms=(beats,tempo)=>Math.round(beats*60000/tempo),beats=new Map([['one',{start:4,length:4}],['two',{start:13.5,length:8}]]),calls=[];let revision=3,timeline=7;
 const row=(id,order)=>({id,patternId:'beat',laneId:'drums',name:'Beat',startMs:ms(beats.get(id).start,bpm),durationMs:ms(beats.get(id).length,bpm),loopDurationMs:ms(4,bpm),repeatCount:1,offsetMs:0,loopPhaseMs:0,windowMs:null,displayOrder:order,busId:'master',sourceBusOverrides:{},muted:false,soloed:false,timingBpm:bpm});
 const saved={id:'room',title:'Tempo',bpm,bpmSource:'set',timingMap:timeMap(bpm,revision),timelineRevision:String(timeline),_studioApi:{projectId:'room'},lanes:[{id:'drums',name:'Beat',kind:'pattern'},{id:'vocal',name:'Vocal',kind:'audio'}],
  clips:[{id:'take',laneId:'vocal',name:'take',startMs:3000,durationSec:5,sourceDurationSec:5,audioOffsetSec:0,audioSourceId:'src'}],
  patterns:[{id:'beat',ppq:96,bars:1,name:'Beat',pattern:{sources:[{kind:'plugin',id:'s1',name:'Kick',pluginId:'flex'}],events:[{id:'e1',type:'midi',sourceId:'s1',startTick:0,durationTick:24,note:60,velocity:.8}]}}],placements:[row('one',0),row('two',1)]};
 const answers=new Map(),waits=[],server={mode,before:null,lose:0,running:0},moved=()=>{saved.timelineRevision=String(++timeline);};
 const setTempo=(to,keep)=>{if(keep)for(const placement of saved.placements){const place=beats.get(placement.id);Object.assign(placement,{startMs:ms(place.start,to),durationMs:ms(place.length,to),loopDurationMs:ms(4,to),timingBpm:to});}saved.bpm=to;saved.timingMap=timeMap(to,++revision);if(keep)moved();};
 // As in the views: a write goes through repeat-writes.js, which asks again for an answer that got lost, with the same key.
 const repeated=withRepeats(async({idempotencyKey,ask})=>{
  if(answers.has(idempotencyKey))return server.running-->0?{status:409,data:{error:{code:'idempotency_in_progress'}},headers:{'Retry-After':'2'}}:{status:200,data:copy(answers.get(idempotencyKey)),headers:{}};
  const data=await ask(idempotencyKey);answers.set(idempotencyKey,copy(data));if(server.lose-->0)return{status:502,data:{error:{code:'studio_unreachable'}},headers:{}};return{status:200,data,headers:{}};
 },{operationOf:id=>STUDIO_API_METADATA.operations[id],createKey:()=>crypto.randomUUID(),sleep:async ms=>{waits.push(ms);}});
 const answer=async(name,args,options={})=>{
  if(name==='get_project')return copy(saved);if(name==='list_buses')return{buses:[]};
  if(name==='execute_pro_action'){planCall(name,args,options);}
  const action=args?.action??name,input=args?.arguments??args;
  if(!['set_project_tempo','update_pattern_placement','apply_placement_batch'].includes(action)&&!/placement/.test(action))throw refused(404,'Unexpected call '+action);
  calls.push({action,input:copy(input),ifMatch:options.ifMatch??null,key:options.idempotencyKey??null});server.before?.(action,input);
  if(action==='set_project_tempo'){
   if('placements' in input&&server.mode==='refuses')throw refused(400,'placements is not a field of this request.');
   if(options.ifMatch!==undefined&&options.ifMatch!==`"${revision}"`)throw refused(412,'timing_map_revision_conflict');
   const previousBpm=saved.bpm,keep=input.placements==='keep_beat'&&server.mode==='keeps';setTempo(input.bpm,keep);
   return keep?{ok:true,timelineRevision:saved.timelineRevision,response:{ok:true,bpm:input.bpm,previousBpm,timing_map_revision:revision,placementsMode:'keep_beat',placements:copy(saved.placements),automation:[],timelineRevision:saved.timelineRevision}}:{ok:true,bpm:input.bpm,timing_map_revision:revision};
  }
  if(action==='update_pattern_placement'){
   assert.equal(options.ifMatch,JSON.stringify(saved.timelineRevision),'guarded by the latest revision');
   const placement=saved.placements.find(item=>item.id===input.placement_id);Object.assign(placement,input.placement);beats.set(placement.id,{start:placement.startMs*saved.bpm/60000,length:placement.durationMs*saved.bpm/60000});moved();
   return{ok:true,project_id:'room',placement:copy(placement),timelineRevision:saved.timelineRevision,_studioApi:{projectId:'room',operationId:'updatePatternPlacement'}};
  }
  throw refused(404,'Unexpected call '+action);
 };
 const session=new CloudSession({call:async(name,args,options={})=>{
  if(args?.action!=='set_project_tempo')return answer(name,args,options);
  const result=await repeated({operationId:'setProjectTempo',...options.idempotencyKey?{idempotencyKey:options.idempotencyKey}:{},ask:idempotencyKey=>answer(name,args,{...options,idempotencyKey})});
  if(result.status>=400)throw Object.assign(refused(result.status,result.data.error.code),{code:result.data.error.code});return result.data;
 }});
 session.supportsPlacementBatch=()=>false;t.mock.method(globalThis,'fetch',async()=>new Response('{}'));
 const engine=new CloudEngine({session});t.mock.method(engine,'startMonitorEarly',()=>false);t.mock.method(engine,'prewarmMonitor',()=>{});for(const name of['onProject','onStatus','onError'])engine[name]??=()=>{};
 t.after(()=>{session.close();for(const list of[engine.takeTimers,engine.tempoTimers])for(const timer of list||[])clearTimeout(timer);});
 await engine.load('room','');
 const edit=async change=>{const next=copy(engine.project);change(next);engine.update(next);await engine.flush();},tempo=(to,also=()=>{})=>edit(next=>{follow(next,next.bpm,to);next.bpm=to;also(next);});
 return{engine,session,saved,calls,server,waits,edit,tempo,setTempo,undo:()=>engine.history('history_undo'),redo:()=>engine.history('history_redo'),history:engine.patternHistory,
  sent:()=>calls.splice(0).map(call=>call.action==='set_project_tempo'?[call.action,call.input]:[call.action,call.input.placement_id]),places:()=>saved.placements.map(placement=>[placement.startMs,placement.durationMs,placement.loopDurationMs]),shown:()=>engine.project.clips.filter(clip=>clip.patternId).map(clip=>Math.round(clip.start*100)/100)};
}
const KEEP=bpm=>['set_project_tempo',{bpm,placements:'keep_beat'}];
for(const view of views){
 test(`${view}: one request for the tempo and its pattern clips, and Undo and Redo are the same request`,async t=>{
  const r=await rig(t,view),before=copy(r.places());assert.deepEqual(r.shown(),[4,13.5]);
  await r.tempo(97);assert.deepEqual(r.sent(),[KEEP(97)]);assert.equal(r.engine.project.bpm,97);assert.deepEqual(r.shown(),[4,13.5]);assert.equal(r.history.blocked,null);assert.equal(r.history.entries.length,1);const after=copy(r.places());
  for(let turn=0;turn<3;turn++){
   await r.undo();assert.deepEqual(r.sent(),[KEEP(120)]);assert.equal(r.engine.project.bpm,120);assert.deepEqual(r.places(),before);assert.deepEqual(r.shown(),[4,13.5]);assert.equal(r.history.blocked,null);
   await r.redo();assert.deepEqual(r.sent(),[KEEP(97)]);assert.equal(r.engine.project.bpm,97);assert.deepEqual(r.places(),after);assert.equal(r.history.blocked,null);
  }
  assert.equal(r.saved.clips[0].startMs,3000,'an audio clip keeps its time');
 });
 test(`${view}: a clip moved before the new tempo can still be taken back after it`,async t=>{
  const r=await rig(t,view);await r.edit(next=>{next.clips.find(clip=>clip.cloudId==='one').start=8;});assert.equal(r.history.entries.length,1);assert.deepEqual(r.sent(),[['update_pattern_placement','one']]);
  await r.tempo(97);await r.tempo(140);assert.deepEqual(r.sent(),[KEEP(97),KEEP(140)]);assert.equal(r.history.entries.length,3);assert.deepEqual(r.shown(),[8,13.5]);
  await r.undo();await r.undo();assert.deepEqual(r.sent(),[KEEP(97),KEEP(120)]);await r.undo();assert.deepEqual(r.sent(),[['update_pattern_placement','one']]);assert.deepEqual(r.shown(),[4,13.5]);assert.equal(r.history.blocked,null);
  await r.redo();await r.redo();await r.redo();assert.deepEqual(r.shown(),[8,13.5]);assert.equal(r.engine.project.bpm,140);assert.equal(r.history.blocked,null);
 });
 test(`${view}: a clip moved in the same save is written after the tempo, the others are not`,async t=>{
  const r=await rig(t,view);await r.tempo(97,next=>{next.clips.find(clip=>clip.cloudId==='one').start=8;});
  assert.deepEqual(r.sent(),[KEEP(97),['update_pattern_placement','one']]);assert.deepEqual(r.shown(),[8,13.5]);assert.equal(r.saved.placements[0].startMs,Math.round(8*60000/97));assert.equal(r.saved.placements[0].durationMs,Math.round(4*60000/97));
 });
 test(`${view}: a server that refuses the field is asked once, and gets the clips as before`,async t=>{
  const r=await rig(t,view,{mode:'refuses'}),clips=[['update_pattern_placement','one'],['update_pattern_placement','two']];
  await r.tempo(97);assert.deepEqual(r.sent(),[KEEP(97),['set_project_tempo',{bpm:97}],...clips]);assert.deepEqual(r.shown(),[4,13.5]);
  await r.tempo(140);assert.deepEqual(r.sent(),[['set_project_tempo',{bpm:140}],...clips]);assert.deepEqual(r.shown(),[4,13.5]);
 });
 test(`${view}: a server that leaves the field out of its answer gets the clips as before, and no step that it could not take back`,async t=>{
  const r=await rig(t,view,{mode:'ignores'});await r.tempo(97);assert.deepEqual(r.sent(),[KEEP(97),['update_pattern_placement','one'],['update_pattern_placement','two']]);assert.deepEqual(r.shown(),[4,13.5]);assert.ok(!r.history.entries.some(entry=>entry.stepKind==='tempo'));
 });
 test(`${view}: a tempo the server does not take stays refused, and the field is not given up for it`,async t=>{
  const r=await rig(t,view);r.server.before=(action,input)=>{if(input.bpm===300)throw refused(400,'This tempo is not possible here.');};
  await assert.rejects(r.tempo(300),/not possible here/);r.sent();await r.tempo(97);assert.deepEqual(r.sent(),[KEEP(97)]);
 });
 test(`${view}: Undo does not write over a tempo somebody else set, and can be pressed again after a refusal`,async t=>{
  const r=await rig(t,view);await r.tempo(97);r.sent();r.setTempo(150,true);
  await assert.rejects(r.undo(),/150 BPM/);assert.deepEqual(r.sent(),[]);assert.equal(r.saved.bpm,150);
  const s=await rig(t,view);await s.tempo(97);s.sent();let once=true;s.server.before=()=>{if(once){once=false;throw refused(412,'timing_map_revision_conflict');}};
  await assert.rejects(s.undo());assert.equal(s.saved.bpm,97);assert.equal(s.history.blocked,null);s.sent();await s.undo();assert.deepEqual(s.sent(),[KEEP(120)]);assert.equal(s.engine.project.bpm,120);
 });
 test(`${view}: a clip that was slipped or trimmed in the same save keeps that`,async t=>{
  for(const [key,value]of[['offsetMs',500],['loopPhaseMs',250],['windowMs',1500],['repeatCount',2]]){
   const r=await rig(t,view);r.session.supportsPlacementPhase=()=>true;const was=copy(r.engine.project.clips.find(clip=>clip.cloudId==='one').cloudRaw);await r.tempo(97,next=>{next.clips.find(clip=>clip.cloudId==='one').cloudRaw[key]=value;});
   const write=r.calls.find(call=>call.action==='update_pattern_placement');assert.ok(write,key+' is written');assert.equal(write.input.placement_id,'one');assert.equal(r.calls.filter(call=>call.action==='update_pattern_placement').length,1);assert.notEqual(was[key],value);assert.ok(!r.history.entries.some(entry=>entry.stepKind==='tempo'),'no step that would leave it out');
   if(key==='offsetMs')assert.equal(r.saved.placements[0].offsetMs,500);
  }
 });
 test(`${view}: Undo goes back to the tempo that was replaced, also when somebody else had just set it`,async t=>{
  const r=await rig(t,view);r.setTempo(150,true);await r.tempo(97);r.sent();await r.undo();assert.deepEqual(r.sent(),[KEEP(150)]);assert.equal(r.engine.project.bpm,150);assert.deepEqual(r.shown(),[4,13.5]);await r.redo();assert.equal(r.engine.project.bpm,97);assert.equal(r.history.blocked,null);
 });
 test(`${view}: a resize in the same save keeps its repeats`,async t=>{
  const r=await rig(t,view),one=()=>r.saved.placements[0];await r.tempo(97,next=>{const clip=next.clips.find(row=>row.cloudId==='one');clip.length=8;Object.assign(clip.cloudRaw,{repeatCount:2,durationMs:Math.round(8*60000/97)});});
  assert.deepEqual(r.sent(),[KEEP(97),['update_pattern_placement','one']]);assert.equal(one().repeatCount,2);assert.equal(one().durationMs,Math.round(8*60000/97));assert.equal(one().loopDurationMs,Math.round(4*60000/97));
 });
 test(`${view}: a slow answer that got lost is waited for, and nothing runs twice`,async t=>{
  const r=await rig(t,view);Object.assign(r.server,{lose:1,running:3});await r.tempo(97);assert.deepEqual(r.sent(),[KEEP(97)]);assert.deepEqual(r.waits.splice(0),[2000,2000,2000,2000]);assert.equal(r.history.entries.length,1);assert.equal(r.history.blocked,null);assert.deepEqual(r.shown(),[4,13.5]);assert.equal(r.engine.project.bpm,97);
  Object.assign(r.server,{lose:1,running:3});await r.undo();assert.deepEqual(r.sent(),[KEEP(120)]);assert.equal(r.waits.splice(0).length,4);assert.equal(r.engine.project.bpm,120);assert.equal(r.history.blocked,null);await r.redo();assert.equal(r.engine.project.bpm,97);
 });
 test(`${view}: an Undo whose answer never comes counts when the project has the tempo, and the next one works`,async t=>{
  const r=await rig(t,view);await r.tempo(97);r.sent();Object.assign(r.server,{lose:1,running:99});await r.undo();assert.deepEqual(r.sent(),[KEEP(120)]);assert.equal(r.engine.project.bpm,120);assert.equal(r.history.blocked,null);assert.equal(r.history.index,0);
  r.server.running=0;await r.redo();assert.equal(r.engine.project.bpm,97);assert.deepEqual(r.shown(),[4,13.5]);
 });
 test(`${view}: an Undo that was refused does not count, even if somebody else has just set that tempo`,async t=>{
  const r=await rig(t,view);await r.tempo(97);r.sent();let once=true;r.server.before=()=>{if(once){once=false;r.setTempo(120,false);throw refused(412,'timing_map_revision_conflict');}};
  await assert.rejects(r.undo(),/revision_conflict/);assert.equal(r.saved.bpm,120);assert.equal(r.history.index,1,'the step is still there');assert.equal(r.history.blocked,null);assert.deepEqual(r.places()[0][0],Math.round(4*60000/97),'the clips were not moved');
 });
 test(`${view}: its own client knows the field, and still no other`,async()=>{
  const {planCall}=await import(at(view,'studio-api-adapter.js'));
  const ask=more=>{const plan=planCall('execute_pro_action',{project_id:'room',action:'set_project_tempo',arguments:{bpm:97,...more}},{idempotencyKey:'tempo-key-1'});assert.equal(plan.operationId,'setProjectTempo');return plan.body;};
  assert.deepEqual(ask({placements:'keep_beat'}),{bpm:97,placements:'keep_beat'});assert.deepEqual(ask({}),{bpm:97});
  assert.throws(()=>ask({placements:'keep_all'}));assert.throws(()=>ask({clips:'keep_beat'}),/no declared clips/);
 });
}
