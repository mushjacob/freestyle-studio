import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';

// Play right after a project was opened: the engine still loads it and refuses the start. Six views share this start.
const VIEWS=['Disabelton','Illogic Amateur','Illogic Amateur Classic','Street Band','Trashlab','Vegetable Studio'].filter(view=>existsSync(new URL(`../${view}/cloud-pattern-arm.js`,import.meta.url)));
const loading={error:{code:'session_loading',message:'Try again in a moment.'}},answer=(status,body)=>({ok:status<400,status,text:async()=>JSON.stringify(body),json:async()=>body});
test.after(()=>{delete globalThis.__freestyleStudioHost;});
for(const view of VIEWS)test(`${view}: the start is sent again until the engine has loaded the project; Stop ends that`,async()=>{
 const {PatternPreviewArm,sessionLoading}=await import(new URL(`../${view}/cloud-pattern-arm.js`,import.meta.url)),sent=[];let replies=[];
 const host={version:1,dawFetch:async(route,init)=>{sent.push([route,JSON.parse(init.body||'{}').preview_request_id]);return route.endsWith('/stop')?answer(200,{ok:true}):replies.shift()||answer(200,{ok:true,started:true});}};
 globalThis.__freestyleStudioHost=host;
 const make=()=>{const arm=new PatternPreviewArm({engine:{projectId:'p',monitor:{}}});arm.describe=()=>({signature:'s',body:{}});arm.schedule=()=>{};return arm;};
 let arm=make();replies=[answer(409,loading),answer(409,loading)];assert.equal((await arm.start()).started,true);assert.equal(sent.length,3);assert.equal(new Set(sent.map(row=>row[1])).size,1,'one press is one request');
 arm=make();replies=[answer(409,{error:{code:'other',message:'No.'}})];await assert.rejects(arm.start(),error=>error.code==='other'&&/409: No\.$/.test(error.message));
 arm=make();sent.length=0;replies=[answer(409,loading),answer(409,loading)];const start=arm.start();await new Promise(resolve=>setTimeout(resolve,20));await arm.stop();assert.equal((await start).stopped,true);assert.equal(sent.filter(row=>row[0]==='/patterns/preview').length,1,'nothing starts after Stop');
 arm=make();sent.length=0;replies=[answer(409,loading)];const left=arm.start();await new Promise(resolve=>setTimeout(resolve,20));arm.engine.projectId='q';assert.equal((await left).stopped,true);assert.equal(sent.length,1);
 arm=make();sent.length=0;replies=[answer(409,loading)];let over=false;const cancelled=arm.start({cancelled:()=>over});await new Promise(resolve=>setTimeout(resolve,20));over=true;assert.equal((await cancelled).stopped,true);assert.equal(sent.length,1,'the project change has begun, its id is still the old one');
 const engine=await readFile(new URL(`../${view}/cloud-engine.js`,import.meta.url),'utf8');assert.match(engine,/patternArm\.start\(\{patternLoop,preview,cancelled:\(\)=>\{try\{checkCurrent\(\);return false;\}catch\{return true;\}\}\}\)/);
 assert.equal(sessionLoading(409,{code:'stale_preview_request'}),false);assert.equal(sessionLoading(503,loading),false);
});
