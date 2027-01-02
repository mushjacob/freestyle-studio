/** A new project gets its first pattern, clip and sounds a moment after it was created, and nobody announces them: a view that opened it before that
 * reads it again until something is there (cloud-engine.js, readStarter). Real engine and session. */
import test from 'node:test';import assert from 'node:assert/strict';
globalThis.document??=Object.assign(new EventTarget(),{hidden:false,visibilityState:'visible',body:{classList:{add(){},remove(){},toggle(){},contains:()=>false}}});
const views=['Vegetable Studio','Trashlab','Disabelton','Illogic Amateur','Illogic Amateur Classic','Street Band'],at=(view,name)=>new URL(`../${encodeURIComponent(view)}/${name}`,import.meta.url),copy=value=>structuredClone(value);
const placement={id:'one',patternId:'beat',laneId:'drums',name:'Pattern 1',startMs:0,durationMs:2000,loopDurationMs:2000,repeatCount:1,offsetMs:0,loopPhaseMs:0,windowMs:null,displayOrder:0,busId:'master',sourceBusOverrides:{},muted:false,soloed:false,timingBpm:null};
async function rig(t,view,{full=false,age=3000,changed=1000}={}){
 const [{CloudSession},{CloudEngine}]=await Promise.all(['cloud-session.js','cloud-engine.js'].map(name=>import(at(view,name)))),made=Date.now()-age,saved={id:'room',title:'New',createdAt:new Date(made).toISOString(),updatedAt:new Date(made+changed).toISOString(),bpm:120,timelineRevision:'1',_studioApi:{projectId:'room'},lanes:[{id:'labs',name:'LABS',kind:'instrument'}],clips:[],patterns:[],placements:[]};
 const fill=()=>{saved.lanes.push({id:'drums',name:'Pattern 1',kind:'pattern'});saved.patterns.push({id:'beat',ppq:96,bars:1,name:'Pattern 1',pattern:{sources:[],events:[]}});saved.placements.push(copy(placement));saved.timelineRevision='2';};if(full)fill();
 const reads=[],session=new CloudSession({call:async name=>{if(name==='get_project'){reads.push(1);return copy(saved);}if(name==='list_buses')return{buses:[]};throw Object.assign(new Error('Unexpected call '+name),{status:404});}});
 t.mock.method(globalThis,'fetch',async()=>new Response('{}'));t.mock.timers.enable({apis:['setTimeout']});const engine=new CloudEngine({session});t.mock.method(engine,'startMonitorEarly',()=>false);t.mock.method(engine,'prewarmMonitor',()=>{});for(const name of['onProject','onStatus','onError'])engine[name]??=()=>{};t.after(()=>session.close());
 const settle=async()=>{for(let n=0;n<40;n++)await Promise.resolve();await new Promise(resolve=>setImmediate(resolve));},pass=async ms=>{for(let left=ms;left>0;left-=100){t.mock.timers.tick(100);await settle();}};
 await engine.load('room','');await settle();reads.length=0;return{engine,saved,fill,reads,pass,clips:()=>engine.project.clips.length};
}
for(const view of views){
 test(`${view}: also when it is saved only after eight seconds`,async t=>{const r=await rig(t,view);await r.pass(8000);assert.equal(r.clips(),0);r.fill();await r.pass(1500);assert.equal(r.clips(),1);});
 test(`${view}: what a new project gets after it was opened is shown`,async t=>{
  const r=await rig(t,view);assert.equal(r.clips(),0);await r.pass(1500);assert.equal(r.clips(),0);r.fill();await r.pass(1500);assert.equal(r.clips(),1);const read=r.reads.length;assert.ok(read<=3,read+' reads');await r.pass(20000);assert.equal(r.reads.length,read,'and then it is not read any more');
 });
 test(`${view}: a project that stays empty is read five times and no more`,async t=>{
  const r=await rig(t,view);await r.pass(60000);assert.equal(r.reads.length,5);assert.equal(r.engine.patternHistory.blocked,null);
 });
 test(`${view}: an empty project that is not new is not read again`,async t=>{
  for(const old of[{age:86400000,changed:1000},{age:86400000,changed:86390000},{age:121000,changed:0}]){const r=await rig(t,view,old);assert.equal(r.clips(),0);assert.deepEqual(r.engine.starterTimers,[]);t.mock.timers.reset();t.mock.restoreAll();}
 });
 test(`${view}: a project with clips is not read again`,async t=>{const r=await rig(t,view,{full:true});assert.equal(r.clips(),1);assert.deepEqual(r.engine.starterTimers,[]);});
}
