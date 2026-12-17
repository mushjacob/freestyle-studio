import test from 'node:test';
import assert from 'node:assert/strict';
import {CloudSession} from './cloud-session.js';
import {CloudEngine} from './cloud-engine.js';
import {installMirrorUi} from './mirror-ui.js';

function fixture(t){
 const saved={id:'room',title:'New project',bpm:120,lanes:[],clips:[],patterns:[],placements:[],_studioApi:{projectId:'room'}};
 const calls=[];
 const session=new CloudSession({call:async name=>{
  calls.push(name);
  if(name==='get_project')return structuredClone(saved);
  if(name==='list_buses')return {buses:[]};
  throw new Error('Unexpected call '+name);
 }});
 t.after(()=>session.close());
 return {saved,calls,session};
}

test('empty desktop project loads and joins the mirror without creating an engine track',async t=>{
 const {session,calls}=fixture(t);
 t.mock.method(globalThis,'fetch',async()=>new Response('{}'));
 const engine=new CloudEngine({session});
 t.mock.method(engine,'startMonitorEarly',()=>false);
 const warm=t.mock.method(engine,'prewarmMonitor',()=>{});
 let joins=0;
 const host={dawRoom:{available:true,join:async()=>{joins++;return {peerId:'browser',peers:[]};},sendSignal(){}}};
 const mirror=installMirrorUi({host,getProjectId:()=>engine.ready?engine.projectId:'',getProject:()=>engine.project});
 t.after(()=>mirror.stop());
 engine.onProjectLoaded=()=>mirror.syncProject();
 await engine.load('room','');
 assert.equal(engine.ready,true);
 assert.equal(engine.projectId,'room');
 assert.equal(session.trackId,'');
 assert.deepEqual(session.rawState.persistedLanes,[]);
 assert.deepEqual(calls,['get_project','list_buses']);
 assert.equal(warm.mock.callCount(),0);
 assert.equal(joins,1);
});

test('empty room discards stale workspace track and picks up first real lane on refresh',async t=>{
 const {session,saved,calls}=fixture(t);
 await session.load('room','removed-track');
 assert.equal(session.trackId,'');
 assert.equal(await session.refresh({native:true}),null);
 saved.lanes.push({id:'first',kind:'audio',name:'Take'});
 const project=await session.refresh();
 assert.equal(session.trackId,'first');
 assert.equal(project.cloud.trackId,'first');
 assert.deepEqual(calls,['get_project','list_buses','get_project','list_buses']);
});

test('missing legacy track and incomplete REST data still fail closed',async t=>{
 const {session,saved}=fixture(t);
 saved.truncated={clips:true};
 await assert.rejects(session.load('room'),/incomplete saved clips/);
 delete saved.truncated;
 delete saved._studioApi;
 await assert.rejects(session.load('room'),/has no track/);
});
