/** A write that Freestyle could not answer goes out again with the same key, and leaving with unsaved edits asks first. */
import test from 'node:test';import assert from 'node:assert/strict';
import {withRepeats,writesRepeating,repeatable} from './repeat-writes.js';import {askBeforeLeaving} from './leave-guard.js';
test('a write without an answer is sent again with the same request, a refusal is not',async()=>{
 const sent=[],waits=[],answers=[{status:503},{status:502},{status:200,data:{ok:true}}],operation={method:'PATCH',parameters:[{in:'header',name:'Idempotency-Key'}]};
 const send=withRepeats(async request=>{sent.push(request.headers['Idempotency-Key']);return answers.shift();},{operationOf:()=>operation,createKey:()=>null,sleep:async ms=>{waits.push(ms);assert.equal(writesRepeating(),true);}});
 assert.equal((await send({operationId:'updateLane',headers:{'Idempotency-Key':'k'}})).status,200);assert.deepEqual(sent,['k','k','k']);assert.deepEqual(waits,[2000,5000]);assert.equal(writesRepeating(),false);
 answers.push({status:409,data:{error:{code:'conflict'}}});assert.equal((await send({operationId:'updateLane',headers:{}})).status,409);assert.equal(sent.length,4);
 assert.equal(repeatable({method:'POST',parameters:operation.parameters},'play'),null,'playing belongs to its moment');
});
test('closing the page asks only while something is not saved',()=>{
 let open=true,listener=null;const target={addEventListener:(type,fn)=>{listener=fn;},removeEventListener(){}};askBeforeLeaving(()=>open,{target});
 const event=()=>{const e={asked:false,preventDefault(){e.asked=true;},stopImmediatePropagation(){}};listener(e);return e.asked;};assert.equal(event(),true);open=false;assert.equal(event(),false);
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
