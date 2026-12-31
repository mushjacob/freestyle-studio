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
