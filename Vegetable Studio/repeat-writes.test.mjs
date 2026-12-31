import test from 'node:test';import assert from 'node:assert/strict';
import {repeatable,withRepeats,writesRepeating,REPEAT_DELAYS_MS} from './repeat-writes.js';import {STUDIO_API_METADATA} from './studio-api-client.js';
const operations=STUDIO_API_METADATA.operations,statuses=id=>repeatable(operations[id]);
test('edits are repeated, moments and unkeyed writes are not',()=>{
 for(const id of ['updateLane','setLaneMute','setLanePluginBypassed','updatePattern','updatePatternPlacement'])assert.deepEqual(statuses(id),[500,502,503,504],id);
 for(const id of ['createLane','applyClipBatch','deleteLane','restoreLane','addLanePlugin','undoEngineHistory','createPattern','finalizeRecording'])assert.deepEqual(statuses(id),[502,503,504],id);
 for(const id of ['play','pause','seek','playRange','startRecording','engine_play','engine_send_midi','engine_preview_pattern_sample','previewPattern','sendPluginEditorPointer','openPluginEditor','openInteractiveSession','postProjectChatMessage','replaceLaneInstrument','setLaneProxyPlay','getProject'])assert.equal(statuses(id),null,id);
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
