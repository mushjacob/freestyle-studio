import test from 'node:test';
import assert from 'node:assert/strict';
import {installMirrorUi} from './mirror-ui.js';
import {MirrorController} from './mirror-controller.js';
import {CloudSession,serializeCloudPattern} from './cloud-session.js';
import {planCall} from './studio-api-adapter.js';

test('mirror transport requires a connected, visible editor and the capability',()=>{
 const messages=[],notices=[];
 const controller=Object.assign(Object.create(MirrorController.prototype),{
  mirror:{connected:true,viewer:false,sendMessage:m=>{messages.push(m);return true;}},
  shown:true,hello:{ppq:96,caps:{}},onNotice:m=>notices.push(m),log(){},now:()=>0
 });
 assert.equal(controller.transport('play'),false);
 controller.hello.caps.transport=true;
 for(const prop of ['viewer','connected']){
  controller.mirror[prop]=!controller.mirror[prop];
  assert.equal(controller.transport('play'),false);
  controller.mirror[prop]=!controller.mirror[prop];
 }
 controller.shown=false;assert.equal(controller.transport('play'),false);controller.shown=true;
 assert.equal(controller.transport('record'),false);
 for(const beat of [Infinity,NaN,-1,2**32])assert.equal(controller.transport('seek',beat),false);
 assert.equal(controller.transport('play'),true);
 controller.pos={ppq:192};
 assert.equal(controller.transport('seek',1.5),true);
 assert.equal(controller.transport('stop'),true);
 assert.deepEqual(messages,[{t:'transport',action:'play'},{t:'transport',action:'seek',tick:288},{t:'transport',action:'stop'}]);
 controller.message({t:'error',code:'transport_failed',message:'Disarm recording'});
 assert.ok(notices.includes('Only editors can control FL Studio playback'));
 assert.equal(notices.at(-1),'Disarm recording');
});

test('first saved pattern in an empty FL project uses the Studio project scope, never a fabricated engine track',async t=>{
 const id='room',saved={id,title:'New project',bpm:120,lanes:[],clips:[],patterns:[],placements:[],_studioApi:{projectId:id},dawView:{daw:'fl',channels:[],patterns:[]}};
 const actions=[];
 const session=new CloudSession({call:async(name,args,options)=>{
  if(name==='get_project')return structuredClone(saved);
  if(name==='list_buses')return {buses:[]};
  assert.equal(name,'execute_pro_action');
  assert.equal(Object.hasOwn(args,'track_id'),false);
  const plan=planCall(name,args,options);
  actions.push(args.action);
  assert.equal(plan.operationId,'createPattern');
  return {pattern:{...args.arguments.pattern,id:'pat1'}};
 }});
 t.after(()=>session.close());
 const project=await session.load(id);
 const pattern=serializeCloudPattern({id:'local',name:'Pattern 1',bars:1,steps:{},notes:{}},project);
 await session.action('create_pattern',{pattern},{refresh:false});
 await assert.rejects(session.action('start_stream',{}),/Load a Freestyle/);
 await assert.rejects(session.action('set_transport_loop',{}),/Load a Freestyle/);
 assert.deepEqual(actions,['create_pattern']);
});

test('FLEX Rack steps survive acknowledgement and editing without converting hand-drawn notes',async()=>{
 const {normalizeCloudProject}=await import('./cloud-session.js');
 const source={kind:'plugin',id:'bass',name:'FLEX Bass',pluginId:'flex'};
 const event={id:'vegetable-step:bass:0',type:'midi',sourceId:'bass',startTick:0,durationTick:24,note:60,velocity:.78125,pan:.25};
 const manual={...event,id:'manual',startTick:24},edited={...event,id:'vegetable-step:bass:48',startTick:48,note:67};
 const raw={id:'p',ppq:96,bars:1,name:'Pattern 1',pattern:{sources:[source],events:[event,manual,edited]}};
 const view=normalizeCloudProject({id:'room',patterns:[raw],lanes:[],clips:[],placements:[]},{studioApi:true},{projectId:'room'});
 const p=view.patterns[0],id=Object.keys(p.steps)[0];
 assert.equal(p.steps[id][0],.78125);
 assert.deepEqual(p.notes[id].map(n=>n.id),[manual.id,edited.id]);
 const events=()=>serializeCloudPattern(p,view).pattern.events;
 assert.deepEqual(events().find(e=>e.id===event.id),event);
 p.steps[id][0]=false;
 assert.deepEqual(events().map(e=>e.id),[manual.id,edited.id]);
});

test('the first pattern save can adopt its newly created lane without aborting the completed edit',async t=>{
 const id='room',saved={id,title:'New project',bpm:120,lanes:[],clips:[],patterns:[],placements:[],_studioApi:{projectId:id},dawView:{daw:'fl',channels:[],patterns:[]}};
 const session=new CloudSession({call:async(name,args)=>{
  if(name==='get_project')return structuredClone(saved);
  if(name==='list_buses')return {buses:[]};
  assert.equal(args.action,'create_pattern');
  const pattern={...args.arguments.pattern,id:'first'};
  saved.patterns.push(pattern);
  saved.lanes.push({id:'lane',name:'Pattern 1',kind:'pattern'});
  return {pattern};
 }});
 t.after(()=>session.close());
 const before=await session.load(id),next=structuredClone(before);
 next.patterns=[{id:'local',name:'Pattern 1',bars:1,steps:{},notes:{}}];
 next.selectedPattern='local';
 const after=await session.applyProject(before,next);
 assert.equal(after.cloud.trackId,'lane');
 assert.equal(after.selectedPattern,'first');
 assert.equal(saved.patterns.length,1);
});

test('Playlist seeks past a pattern in Song mode and Play sends the displayed mode',()=>{
 const messages=[],positions=[],notices=[];
 const controller=Object.assign(Object.create(MirrorController.prototype),{
  mirror:{connected:true,viewer:false,sendMessage:m=>{messages.push(m);return true;}},
  shown:true,hello:{ppq:96,caps:{transport:true}},onPosition:p=>positions.push(p),onNotice:m=>notices.push(m),log(){},now:()=>clock
 });
 // Each press is answered by the DAW's report before the next one (a press inside the request window follows the
 // request instead: mirror-cloud-handover.test.mjs).
 let clock=0;const report=playing=>{clock+=5000;controller.message({t:'pos',tick:192,ppq:96,playing});};
 report(false);
 assert.equal(controller.seekPlaylist(6),true);
 assert.equal(controller.togglePlayback('song'),true);
 report(true);
 assert.equal(controller.togglePlayback('pattern'),true);
 report(false);
 assert.equal(controller.togglePlayback('pattern'),true);
 report(false);clock+=5000;
 assert.equal(controller.togglePlayback('invalid'),false);
 assert.equal(controller.transport('seek',6,'invalid'),false);
 assert.deepEqual(messages,[
  {t:'transport',action:'seek',tick:576,mode:'song'},
  {t:'transport',action:'play',mode:'song'},
  {t:'transport',action:'stop'},
  {t:'transport',action:'play',mode:'pattern'}
 ]);
 controller.message({t:'error',code:'transport_failed',message:'The Playlist is empty.'});
 assert.equal(positions.at(-1).restoreCursor,true);
 assert.equal(positions.at(-1).tick,192);
 assert.equal(notices.at(-1),'The Playlist is empty.');
 controller.seekPlaylist(7);
 controller.message({t:'pos',tick:672,ppq:96,playing:false});
 controller.message({t:'error',code:'transport_unavailable',message:'Playback unavailable.'});
 assert.equal(positions.at(-1).restoreCursor,undefined);
 controller.mirror.viewer=true;
 assert.equal(controller.seekPlaylist(8),false);
 assert.equal(positions.at(-1).tick,672);
 assert.equal(positions.at(-1).restoreCursor,true);
 assert.equal(messages.length,5);
});

test('mirror error notices keep a single closing punctuation mark',()=>{
 const messages=[];
 let notify;
 const ui=installMirrorUi({host:{dawRoom:{join(){},available:true}},getProjectId:()=>'room',toast:text=>messages.push(text),
  createController:({onNotice})=>{notify=onNotice;return {start:async()=>{},status:()=>({})};}});
 assert.ok(ui);
 notify('FL Studio did not confirm the playback change.');
 notify('Playback unavailable');
 assert.deepEqual(messages,['FL Studio did not confirm the playback change.','Playback unavailable.']);
});
