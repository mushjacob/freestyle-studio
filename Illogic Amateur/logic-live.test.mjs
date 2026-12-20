import test from 'node:test';
import assert from 'node:assert/strict';
import {logicClock,logicCycle,logicVoice,logicTempo,toggleLogic} from './logic-live.js';
import {logicPanel,logicTracks,toggleLogicStep,logicEffectEdit} from './logic-panel.js';
import {CloudMonitor} from './cloud-monitor.js';
import {installLiveDaw} from './live-daw.js';
import {MirrorController} from './mirror-controller.js';

const grid={k:'p',tr:'b',t:960,l:3840,steps:['0101','00'],n:'Kit',extra:7};
const state={
 'lg/tk/b':{k:'instrument',i:2,n:'Same name'},'lg/tk/a':{k:'audio',i:1,n:'Same name'},
 'lg/mix/b/volume':.8,'lg/mix/a/solo':false,'lg/mix/missing/solo':true,
 'lg/fx/a/1':{state:{name:'Delay'}},'lg/rg/r':grid,'lg/ppq':960
};
test('Logic room bindings use IDs, preserve hidden pattern fields and never mutate snapshots',()=>{
 const [a,b]=logicTracks(state);
 assert.deepEqual([a.id,b.id],['a','b']);
 assert.equal(a.mix[0].key,'lg/mix/a/solo');
 assert.equal(a.effects[0].name,'Delay');
 assert.equal(b.mix[0].key,'lg/mix/b/volume');
 assert.equal(b.regions[0].key,'lg/rg/r');
 assert.deepEqual(toggleLogicStep(grid,0,2),{...grid,steps:['0111','00']});
 assert.equal(grid.steps[0],'0101');
 assert.equal(toggleLogicStep(grid,0,9),null);
 assert.equal(toggleLogicStep({...grid,k:'m'},0,1),null);
});

test('Logic controller uses the advertised note route and refuses stale-project, hidden, or viewer input',()=>{
 let project='one',active='illogic-amateur',playing=false;
 const events={},sent=[],notices=[],doc=new EventTarget();
 const host={getProjectId:()=>project,getActiveView:()=>active,on:(key,cb)=>{events[key]=cb;},
  dawRoom:{available:true,join(){},state:()=>state,sendOps:ops=>{sent.push(...ops);return true;}}};
 const live=installLiveDaw({host,viewId:active,roomDaw:'logic',document:doc,getProjectId:()=>'one',
  createController:options=>{
   assert.equal(options.roomDaw,'logic');
   return {connected:true,viewer:false,start(){},stop(){},resume(){sent.push('prime');},setShown(){},status:()=>({state:'connected'}),
    hello:{caps:{notes:true}},noteChannel:{channel:0,name:'instrument-b'},
    positionAt:()=>({playing,ppq:960,bpm:120,mirror:true}),
    noteVoice(...args){sent.push(args);return {release:()=>sent.push('off')};},
    transport(...args){sent.push(args);return true;}};
  }});
 doc.dispatchEvent(new Event('pointerdown'));
 const voice=()=>logicVoice(live,60,.7,text=>notices.push(text));
 voice().release();toggleLogic(live,3);playing=true;toggleLogic(live);
 assert.equal(logicTempo(live,135,assert.fail),true);
 logicCycle(live,{enabled:true,startBeat:1.5,endBeat:5});
 assert.deepEqual(sent,['prime',[0,60,.7,'instrument-b'],'off',['seek',3],['play',undefined],['stop',undefined],['tempo',135],['lg/cy',{s:1440,e:4800}]]);
 const clock=logicClock({state:()=>({'lg/cy':{s:1440,e:4800}})},live.positionAt());
 assert.equal(clock.loopStartSec,.75);assert.equal(clock.loopEndSec,2.5);
 live.controller.noteChannel.name='';voice().release();
 live.controller.noteChannel.name='instrument-c';live.controller.viewer=true;voice().release();
 assert.throws(()=>logicCycle(live,{enabled:false}));
 live.controller.viewer=false;events.view(active='default');voice().release();
 events.view(active='illogic-amateur');project='two';voice().release();
 assert.equal(notices.length,4);assert.equal(sent.length,8);
 live.dispose();
});

test('monitor is restored at the existing volume when mirror audio ends',()=>{
 const audio={};const monitor=new CloudMonitor({audio});
 monitor.setVolume(.45);monitor.restoreAudibility();
 assert.equal(audio.muted,false);monitor.setMirrorMuted(true);assert.equal(audio.muted,true);
 monitor.setMirrorMuted(false);assert.equal(audio.muted,false);assert.equal(audio.volume,.45);
 monitor.holdAudibility();monitor.setMirrorMuted(true);monitor.setMirrorMuted(false);assert.equal(audio.muted,true);
});

test('inspector sends native control keys and clears the controls on disconnect',t=>{
 class Node extends EventTarget{
  children=[];attrs={};dataset={};
  append(node){this.children.push(node);}
  before(node){this.sibling=node;}
  replaceChildren(){this.children=[];}
  setAttribute(k,v){this.attrs[k]=v;}
 }
 t.after(()=>{delete globalThis.window;delete globalThis.document;});
 const body=new Node(),anchor=new Node(),sent=[];
 globalThis.window=new EventTarget();globalThis.document={body,createElement:()=>new Node()};
 const live={connected:true,canEdit:true,controller:{},state:()=>state,sendOps:ops=>{sent.push(...ops);return true;},transport:(...args)=>sent.push(args)};
 const panel=logicPanel({getLive:()=>live,anchor,notice:assert.fail});
 panel.refresh();anchor.sibling.onclick();
 const content=body.children[0].children[1];
 const [a,b]=content.children;
 const solo=a.children[1].children[0].children[0];solo.checked=true;solo.onchange();
 const level=b.children[1].children[0].children[0];level.value='.2';level.oninput();
 b.children[2].children[0].onclick();
 assert.deepEqual(sent,[['lg/mix/a/solo',true],['lg/mix/b/volume',.2],['seek',1]]);
 live.connected=false;panel.refresh();
 assert.equal(content.children.length,0);assert.equal(anchor.sibling.hidden,true);
});

test('effect updates preserve UID, immutable fields and legacy Logic shape',()=>{
 const gain={name:'Gain',bypassed:false,parameters:{'1':'0','9':'Stereo'},parameter_details:{'1':{name:'Gain'},'9':{name:'Meter',read_only:true}}};
 const native={uid:'logic:gain',state:gain},legacy={legacy:true,...gain};
 assert.deepEqual(logicEffectEdit(native,'1','2.0'),{...native,state:{...gain,parameters:{'1':'2.0','9':'Stereo'}}});
 assert.deepEqual(logicEffectEdit(legacy,null,true),{...legacy,bypassed:true});
 assert.equal(logicEffectEdit(legacy,'9','Mono'),null);
 assert.equal(logicEffectEdit(native,'2','1'),null);
 assert.equal(logicEffectEdit({removed:legacy},null,true),null);
});

test('Logic election, PPQ transport and F4 packet history follow the active instrument',async t=>{
 const {MirrorController}=await import('./mirror-controller.js');
 const {parseLiveNotes}=await import('./daw-mirror-wire.js');
 const {electStreamer}=await import('./daw-mirror.js');
 const peers=[
  {id:'fl-host',daw:'FL Studio',role:'owner',dawConnected:true},
  {id:'logic-host',daw:'Logic Pro',role:'editor',dawConnected:true},
  {id:'offline',daw:'Logic Pro',role:'owner',dawConnected:true,unsynced:true},
 ];
 const data=[],signal=[],transport=[];
 let writable=true;
 const mirror={connected:true,viewer:false,on:()=>()=>{},start(){},stop(){},status:()=>({state:'connected'}),
  sendRec:bytes=>{if(!writable)return false;data.push(parseLiveNotes(bytes));return true;},
  sendNotesSignal:packet=>signal.push(packet),sendMessage:message=>transport.push(message)};
 const live=installLiveDaw({viewId:'illogic-amateur',roomDaw:'logic',getProjectId:()=>'one',
  host:{getProjectId:()=>'one',dawRoom:{available:true,join(){}}},
  createController:options=>new MirrorController({...options,createMirror:config=>{
   assert.equal(electStreamer(peers,config).id,'logic-host');return mirror;
  }})});
 t.after(()=>live.dispose());
 const a='34A4943A-5382-41B6-A72B-B85997C4934A',b='2F3C03E3-F205-4203-8B1D-730E71C1701B';
 live.controller.message({t:'hello',ppq:960,caps:{transport:true,notes:true}});
 toggleLogic(live,1.5);
 assert.deepEqual(transport,[{t:'transport',action:'seek',tick:1440},{t:'transport',action:'play'}]);
 live.controller.message({t:'note-channel',channel:0,name:a});
 const old=logicVoice(live,61,.5,assert.fail);
 assert.equal(data[0].c[0],a);
 assert.deepEqual(data[0].e[0].slice(2),[0,61,64]);
 live.controller.message({t:'note-channel',channel:0,name:b});
 assert.deepEqual(data[1].h,[]);
 assert.equal(data[1].c[0],a);
 writable=false;
 const current=logicVoice(live,61,1,assert.fail);
 old.release();
 assert.equal(signal.length,1);
 assert.equal(signal[0].c[0],b);
 assert.equal(signal[0].e.length,1);
 assert.deepEqual(signal[0].h,[[0,61]]);
 current.release();
 assert.deepEqual(signal[1].h,[]);
});

test('a Play the desktop never answered stops counting as playing: the next press is Play again',()=>{
 let now=0;
 const sent=[],pc={connectionState:'connected',iceConnectionState:'connected'};
 const mirror={connected:true,viewer:false,session:{pc},sendMessage:m=>!!sent.push(m.action)};
 const ctl=Object.assign(Object.create(MirrorController.prototype),{
  mirror,shown:true,hello:{caps:{transport:true}},now:()=>now,onPosition(){},onNotice(){},log(){}
 });
 ctl.message({t:'pos',tick:0,playing:false,hostSent:10});
 assert.equal(ctl.togglePlayback(),true);
 now=2900;assert.equal(ctl.requestedPlaying,true);
 now=3100;assert.equal(ctl.requestedPlaying,false);
 assert.equal(ctl.togglePlayback(),true);
 assert.deepEqual(sent,['play','play']);
});
