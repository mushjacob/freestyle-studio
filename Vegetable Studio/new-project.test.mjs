/** new-project.js: the first import waits until a new project's own sounds are saved. */
import test from 'node:test';import assert from 'node:assert/strict';
import {newProjectSaved} from './new-project.js';
import {FileDropController} from './file-drop-controller.js';
const rows=n=>Array.from({length:n},(_,i)=>({id:`r${i}`})),project=(lanes,patterns,placements,clips=0)=>({lanes:rows(lanes),patterns:rows(patterns),placements:rows(placements),clips:rows(clips)});
const run=async(steps,options={})=>{let time=0,reads=0;const done=await newProjectSaved(async()=>{reads++;return steps(time);},{now:()=>time,wait:async ms=>{time+=ms;},...options});return{done,time,reads};};
test('a project with something in it is not waited for',async()=>{
 assert.deepEqual(await run(()=>project(2,1,1)),{done:true,time:0,reads:1});assert.deepEqual(await run(()=>project(1,0,0,1)),{done:true,time:0,reads:1});
});
test('a new project is waited for until its pattern is on the playlist',async()=>{
 const r=await run(t=>t<1500?project(0,1,0):t<3000?project(1,1,0):t<3400?project(2,1,0):project(2,1,1));assert.equal(r.done,true);assert.ok(r.time>=3400&&r.time<4000,String(r.time));
});
test('an empty project that nobody fills goes on after 2.5 quiet seconds',async()=>{const r=await run(()=>project(1,1,0));assert.equal(r.done,true);assert.ok(r.time>=2500&&r.time<3200,String(r.time));});
test('without a track, or after leaving the project, the answer is no',async()=>{
 assert.equal((await run(()=>project(0,0,0))).done,false);let here=true;const r=await run(t=>{if(t>700)here=false;return project(1,1,0);},{current:()=>here});assert.equal(r.done,false);assert.ok(r.time<1500);
});
test('a project that never stops changing does not hold the import for ever',async()=>{let n=1;const r=await run(()=>project(n++,1,0));assert.equal(r.done,false);assert.ok(r.time>=15000&&r.time<16000);});

// The drop: same project with a new load or its first track goes on; another project does not.
const drop=async change=>{
 const listeners={},node=()=>({classList:{toggle(){},add(){},remove(){}},setAttribute(){},append(){},appendChild(){},remove(){},querySelector:()=>node(),style:{},dataset:{},textContent:''});
 let scope={projectId:'p1',trackId:'',loadVersion:1,contextVersion:2},seen=null;
 const document={createElement:node,addEventListener(){},removeEventListener(){}},element={addEventListener:(name,fn)=>{listeners[name]=fn;},removeEventListener(){},ownerDocument:document,append(){},appendChild(){}};
 const controller=new FileDropController({element,overlayHost:element,document,window:globalThis,getScope:()=>scope,isEditable:()=>true,resolveTarget:()=>({zone:'playlist',accepted:true}),onFiles:async(files,context)=>{await context.settle(async()=>{scope={...scope,...change};});context.assertCurrent();seen=context.scope;return 'saved';}});
 const file={name:'a.wav',type:'audio/wav',size:4};const result=await controller.drop({dataTransfer:{files:[file],types:['Files']},preventDefault(){},stopPropagation(){}});return{result,seen};
};
test('dropped files go on in the same project after it was loaded again',async()=>{const {result,seen}=await drop({trackId:'t1',loadVersion:2,contextVersion:5});assert.equal(result.status,'completed',JSON.stringify(result));assert.deepEqual(seen,{projectId:'p1',trackId:'t1',loadVersion:2,contextVersion:5});});
test('dropped files never go into another project',async()=>{const {result}=await drop({projectId:'p2',trackId:'t9'});assert.equal(result.status,'error');assert.equal(result.error.code,'file_drop_scope_changed');});
