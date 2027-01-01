import test from 'node:test';import assert from 'node:assert/strict';
import {repeatable,withRepeats,writesRepeating,REPEAT_DELAYS_MS} from './repeat-writes.js';import {STUDIO_API_METADATA} from './studio-api-client.js';
const operations=STUDIO_API_METADATA.operations,statuses=id=>repeatable(operations[id]);
test('edits are repeated, moments and unkeyed writes are not',()=>{
 for(const id of ['updateLane','setLaneMute','setLanePluginBypassed','updatePattern','updatePatternPlacement'])assert.deepEqual(statuses(id),[429,500,502,503,504],id);
 for(const id of ['createLane','applyClipBatch','deleteLane','restoreLane','addLanePlugin','undoEngineHistory','createPattern','finalizeRecording'])assert.deepEqual(statuses(id),[429,502,503,504],id);
 for(const id of ['play','pause','seek','playRange','startRecording','engine_play','engine_send_midi','engine_preview_pattern_sample','previewPattern','sendPluginEditorPointer','openPluginEditor','openInteractiveSession','postProjectChatMessage','replaceLaneInstrument','setLaneProxyPlay','getEngineState'])assert.equal(statuses(id),null,id);
 for(const id of ['getProject','listPatternPlacements'])assert.deepEqual(statuses(id),[429],id);
});
const setup=answers=>{const sent=[],waits=[],send=withRepeats(async payload=>{sent.push(payload);const answer=answers.shift();if(answer instanceof Error)throw answer;return answer;},{operationOf:id=>operations[id],createKey:()=>'key-12345678',refused:result=>result.data?.error?.code==='engine_unavailable',sleep:async ms=>{waits.push(ms);}});return{sent,waits,send};};
test('a restart in between: the same key and body go out again, and the caller only sees the answer',async()=>{
 const t=setup([{status:502,data:null},Object.assign(new Error('gone'),{status:502,data:{error:{code:'studio_unreachable'}}}),{status:409,data:{error:{code:'idempotency_in_progress'}},headers:{'Retry-After':'3'}},{status:200,data:{ok:true}}]);
 assert.deepEqual((await t.send({operationId:'updateLane',body:{volume:.5}})).data,{ok:true});assert.deepEqual(t.waits,[2000,5000,3000]);
 assert.equal(t.sent.length,4);for(const payload of t.sent)assert.deepEqual(payload,{operationId:'updateLane',body:{volume:.5},idempotencyKey:'key-12345678'});
});
test('answers that count come back at once, and an outage that lasts ends with its error',async()=>{
 for(const answer of [{status:412,data:{}},{status:409,data:{error:{code:'idempotency_in_progress'}}},{status:503,data:{error:{code:'engine_unavailable'}}},{status:422,data:{}}]){const t=setup([answer]);assert.equal(await t.send({operationId:'updateLane'}),answer);assert.equal(t.waits.length,0);}
 const created=setup([{status:500,data:{}}]);assert.equal((await created.send({operationId:'createLane'})).status,500);
 const down=setup(Array.from({length:12},()=>({status:502,data:null})));assert.equal((await down.send({operationId:'updateLane'})).status,502);assert.deepEqual(down.waits,REPEAT_DELAYS_MS);
});
test('about three minutes, and meanwhile it can be asked whether something repeats',async()=>{
 const total=REPEAT_DELAYS_MS.reduce((sum,ms)=>sum+ms);assert.ok(total>=165000&&total<=195000);let during=null;
 const answers=[{status:502},{status:200,data:{}}],asked=[],send=withRepeats(async()=>{asked.push(writesRepeating());return answers.shift();},{operationOf:id=>operations[id],createKey:()=>'key-12345678',sleep:async()=>{during=writesRepeating();}});
 assert.equal(writesRepeating(),false);await send({operationId:'updateLane'});assert.equal(during,true);assert.deepEqual(asked,[false,true],'also while the repeat itself is on its way');assert.equal(writesRepeating(),false);
});
test('a repeated delete that finds nothing is done; one that never went out before is not',async()=>{
 const gone=setup([{status:502},{status:404,data:{error:{code:'not_found'}}}]),answer=await gone.send({operationId:'deleteLane'});assert.equal(answer.status,200);assert.equal(answer.data.ok,true);
 const first=setup([{status:404,data:{}}]);assert.equal((await first.send({operationId:'deleteLane'})).status,404);
 const other=setup([{status:502},{status:404,data:{}}]);assert.equal((await other.send({operationId:'updateLane'})).status,404);
});
test('an edit of clips the engine is still loading waits for them',async()=>{
 const {withRepeats,writesRepeating,LOADING_CLIPS_MS}=await import('./repeat-writes.js'),answer=(status,data)=>({status,data,headers:{}}),notLoaded=answer(400,{error:{code:'invalid_argument',message:'None of lane_ids is an audio lane with loaded clips',details:{skipped_lanes:[{lane_id:'l',reason:'clips_not_loaded'}]}}});
 const run=async(refusals,refusal=notLoaded,operationId='editTimeRange')=>{let key=0;const sent=[],waits=[],send=withRepeats(async payload=>{sent.push(payload.idempotencyKey);return sent.length<=refusals?refusal:answer(200,{ok:true});},{operationOf:()=>({operationId,method:'POST',parameters:[{in:'header',name:'Idempotency-Key'}]}),createKey:()=>'new-'+ ++key,sleep:async ms=>{waits.push(ms);assert.equal(writesRepeating(),true,'closing the page asks meanwhile');}});return{result:await send({operationId,idempotencyKey:'first'}),sent,waits};};
 const late=await run(2);assert.equal(late.result.status,200);assert.deepEqual(late.sent,['first','new-1','new-2'],'nothing was written: each try has a key of its own');assert.deepEqual(late.waits,LOADING_CLIPS_MS.slice(0,2));assert.equal(writesRepeating(),false);
 const never=await run(99);assert.equal(never.result.status,400);assert.equal(never.sent.length,LOADING_CLIPS_MS.length+1);
 for(const other of [answer(400,{error:{code:'invalid_argument',details:{skipped_lanes:[{lane_id:'l',reason:'not_audio'}]}}}),answer(400,{error:{code:'invalid_argument'}})])assert.equal((await run(1,other)).sent.length,1);
 assert.equal((await run(1,notLoaded,'updateLane')).sent.length,1);
});
test('too many requests: a write goes out again with its key after the pause Freestyle asks for, so does a read of the saved project',async()=>{
 const key=[{in:'header',name:'Idempotency-Key'}],operations={updateLane:{method:'PATCH',parameters:key},createClip:{method:'POST',parameters:key},getProject:{method:'GET'},getEngineState:{method:'GET'},play:{method:'POST',parameters:key}},run=async(operationId,answers,options)=>{
  const sent=[],waits=[],send=withRepeats(async request=>{sent.push(request.idempotencyKey);return answers.shift();},{operationOf:id=>operations[id],createKey:()=>'made',sleep:async ms=>{waits.push(ms);assert.equal(writesRepeating(),operationId!=='getProject');}});
  return{status:(await send({operationId},options)).status,sent,waits:waits.map(ms=>Math.floor(ms/1000)*1000)};
 },busy=after=>({status:429,headers:after?{'Retry-After':after}:{},data:{error:{code:'rate_limited'}}}),ok={status:200,data:{}};
 assert.deepEqual(await run('updateLane',[busy('3'),busy(),ok]),{status:200,sent:['made','made','made'],waits:[3000,3000]});assert.deepEqual((await run('createClip',[busy(),ok])).waits,[1000]);
 assert.deepEqual(await run('getProject',[busy(),ok]),{status:200,sent:[undefined,undefined],waits:[1000]});
 for(const once of ['getEngineState','play'])assert.deepEqual((await run(once,[busy(),ok])).status,429,once);assert.equal((await run('getProject',[{status:503},ok])).status,503);
 const always=Array.from({length:20},()=>busy());const end=await run('updateLane',always);assert.equal(end.status,429);assert.equal(end.sent.length,4,'three repeats, then the answer');assert.equal(writesRepeating(),false);
});
