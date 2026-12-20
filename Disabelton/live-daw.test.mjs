import test from 'node:test';
import assert from 'node:assert/strict';
import {installLiveDaw} from './live-daw.js';
import {liveTracks,liveControls,installLiveMixer} from './abl-native-room.js';
import {electStreamer} from './daw-mirror.js';
import {MirrorController} from './mirror-controller.js';

function environment(){
 const document=new EventTarget(),events=new Map(),ops=[],changes=[],controllers=[],resets=[];
 const host={project:'a',getProjectId(){return this.project;},getActiveView:()=> 'disabelton',
  capabilities:{hostAudioMute:true},audio:{setMuted:on=>on},
  on(name,fn){events.set(name,fn);return()=>events.delete(name);},
  dawRoom:{available:true,state:()=>({tempo:120}),sendOps:rows=>!!ops.push(rows),join(){},onOps(fn){this.cb=fn;return()=>{this.cb=null;};}}};
 const live=installLiveDaw({host,document,roomDaw:'ableton',viewId:'disabelton',getProjectId:()=>host.project,onChange:s=>changes.push(s.state),onOps:(_,m)=>resets.push(m.reset),
  createController:options=>{
   const controller={options,connected:true,viewer:false,hello:{caps:{notes:true}},start(){},stop(){this.stopped=true;},status:()=>({state:'connected'}),resume(){this.primed=true;},
    noteVoice:(...args)=>args,setShown(shown){this.shown=shown;},transport:()=>true};
   controllers.push(controller);return controller;
  }});
 return {host,document,events,controllers,live,ops,changes,resets};
}

test('ownership, gestures, hidden views, snapshot refresh and project replacement',()=>{
 const {host,document,events,controllers,live,changes,resets}=environment();
 const first=controllers[0];assert.equal(first.options.hostAudio,host.audio);assert.equal(first.options.roomDaw,'ableton');
 document.dispatchEvent(new Event('keydown'));assert.ok(first.primed);
 events.get('view')('default');assert.equal(first.shown,false);assert.equal(changes.at(-1),'none');
 assert.equal(live.connected,false);assert.equal(live.sendOps([['tempo',111]]),false);
 events.get('view')('disabelton');assert.equal(first.shown,true);assert.deepEqual(resets,[true]);
 host.project='b';assert.equal(live.connected,false);events.get('project')();
 assert.ok(first.stopped);assert.equal(controllers.length,2);
 live.dispose();assert.ok(controllers[1].stopped);assert.equal(events.size,0);assert.equal(changes.at(-1),'none');
});

test('role and capability checks gate native writes and note input',()=>{
 const {live,ops}=environment();assert.equal(live.sendOps([['tempo',110]]),true);assert.equal(ops.length,1);
 assert.deepEqual(live.noteVoice(0,60,.75,'Armed'),[0,60,.75,'Armed']);
 live.controller.viewer=true;assert.equal(live.noteVoice(0,60,.75),null);assert.equal(live.sendOps([['tempo',90]]),false);
 live.controller.viewer=false;live.controller.hello.caps.notes=false;assert.equal(live.noteVoice(0,60,.75),null);
 live.dispose();
});

test('real mirror controller sends transport in native ticks and hands back monitor audio',()=>{
 const sent=[],mutes=[],mirror={connected:true,viewer:false,on:()=>()=>{},sendMessage:m=>!!sent.push(m),stop(){}};
 const ctl=new MirrorController({room:{},monitor:{setMirrorMuted:value=>mutes.push(value)},createMirror:()=>mirror,
  createPlayer:()=>({playing:false,setOutputMuted(){},close(){}}),createTrackAudio:()=>({active:true,playing:true,setOutputMuted(){},close(){}}),
  createRecorder:()=>({abort(){}})});
 ctl.message({t:'hello',ppq:960,caps:{transport:true}});ctl.transport('seek',1.25);ctl.transport('play');
 assert.deepEqual(sent,[{t:'transport',action:'seek',tick:1200},{t:'transport',action:'play'}]);
 mirror.viewer=true;assert.equal(ctl.transport('stop'),false);
 ctl.refreshMute();ctl.setShown(false);assert.deepEqual(mutes,[true,false]);ctl.stop();
});

test('late Play remains cancellable while the peer recovers and no stale Play is enqueued',()=>{
 let now=0;
 const sent=[],pc={connectionState:'connected',iceConnectionState:'connected'};
 const mirror={connected:true,viewer:false,session:{pc},sendMessage:m=>!!sent.push(m.action)};
 const ctl=Object.assign(Object.create(MirrorController.prototype),{
  mirror,shown:true,hello:{caps:{transport:true}},now:()=>now,onPosition(){},onNotice(){},log(){}
 });
 ctl.message({t:'pos',tick:0,playing:false});
 assert.equal(ctl.togglePlayback(),true);
 now=2100;
 ctl.message({t:'pos',tick:0,playing:false});
 pc.iceConnectionState='disconnected';
 assert.equal(ctl.togglePlayback(),true);
 assert.equal(ctl.togglePlayback(),false);
 assert.deepEqual(sent,['play','stop']);
 pc.iceConnectionState='connected';
 assert.equal(ctl.togglePlayback(),true);
 assert.deepEqual(sent,['play','stop','play']);
});

test('Live election and native controls follow IDs across room changes',()=>{
 const peers=[{id:'l',daw:'Logic Pro',dawConnected:true,role:'owner'},{id:'a',daw:'Ableton Live',dawConnected:true,role:'editor'}];
 assert.equal(electStreamer(peers,{roomDaw:'ableton'})?.id,'a');
 const state={'al/t/m':{k:'m',o:'b'},'al/t/a':{k:'a',o:'a'},'al/mx/m/name':'#-37th Street','al/mx/m/vol':.7,
  'al/d/d':{in:'m',n:'Synth',c:'Synth'},'al/d/d/pv':['Synth',{Gain:2,Power:1}],'al/d/d/p/Gain':3,'al/a/a/c':{s:16,e:32},'al/a/a/c/mute':0};
 assert.equal(liveTracks(state)[1].name,'2-37th Street');
 const [audio,midi]=liveControls(state);
 assert.equal(audio.items[0].key,'al/a/a/c/mute');
 assert.deepEqual(midi.items.map(item=>[item.key,item.value]),[['al/mx/m/vol',.7],['al/d/d/p/Gain',3],['al/d/d/p/Power',1]]);
 delete state['al/t/m'];assert.equal(liveControls(state).length,1);
});

test('Live mixer publishes by stable ID, receives view changes without an echo and drops stale gestures',async()=>{
 const previousDocument=globalThis.document,previousFrame=globalThis.requestAnimationFrame;
 const make=()=>({children:[],setAttribute(){},append(...els){this.children.push(...els);},replaceChildren(){this.children=[];}});
 const body=make();globalThis.document={body,createElement:make};globalThis.requestAnimationFrame=fn=>fn();
 try{
  let button,notify,view='arrangement',detail='clip';
  const layout={onChange:cb=>{notify=cb;},currentView:()=>view,setView:name=>{view=name;notify({view,reason:'view'});},
   detailVisible:()=>true,detailKind:()=>detail,showDetail:kind=>{detail=kind;notify({reason:'detail',detail:{kind,visible:true}});}};
  const rows={'al/view':{main:'Session',detail:true,devicePanel:true,track:'a'},'al/t/a':{k:'a',o:'b'},'al/mx/a/vol':.8,tempo:140};
  const messages=[],live={controller:{},canEdit:true,connected:true,state:()=>rows,sendOps:ops=>!!messages.push(ops)};
  const mixer=installLiveMixer({layout,anchor:{before:el=>{button=el;}},tempo:{},notice(){},getLive:()=>live});
  mixer.refresh();assert.equal(view,'session');assert.equal(detail,'device');assert.equal(messages.length,0);
  layout.setView('arrangement');assert.deepEqual(messages.shift(),[['al/view',{...rows['al/view'],main:'Arranger'}]]);
  button.onclick();const panel=body.children[0],slider=panel.children[2].children[1].children[0];
  slider.valueAsNumber=.3;slider.oninput();assert.deepEqual(messages.shift(),[['al/mx/a/vol',.3]]);
  // A slider sends at most one op per 32 ms: the second move goes out on the trailing timer.
  live.controller={};slider.oninput();await new Promise(resolve=>setTimeout(resolve,40));assert.equal(messages.length,0);
  live.connected=false;mixer.refresh();assert.equal(panel.hidden,true);assert.equal(button.hidden,true);
 }finally{globalThis.document=previousDocument;globalThis.requestAnimationFrame=previousFrame;}
});

test('armed Live input needs no note-channel message and releases through the room when WebRTC stalls',async t=>{
 const {parseLiveNotes}=await import('./daw-mirror-wire.js');
 const packets=[],signals=[];
 let open=true;
 const mirror={connected:true,viewer:false,start(){},stop(){},on:()=>()=>{},status:()=>({state:'connected'}),
  sendRec:bytes=>open&&!!packets.push(parseLiveNotes(bytes)),sendNotesSignal:json=>signals.push(json)};
 const live=installLiveDaw({viewId:'disabelton',roomDaw:'ableton',getProjectId:()=>'project',
  host:{dawRoom:{available:true,join(){}}},createController:options=>new MirrorController({...options,createMirror:()=>mirror})});
 t.after(()=>live.dispose());
 live.controller.message({t:'hello',caps:{notes:true}});
 assert.equal(live.controller.noteChannel,null);
 const voice=live.noteVoice(0,64,.5,'Armed Live tracks');
 assert.deepEqual(packets[0].e[0].slice(2),[0,64,64]);assert.deepEqual(packets[0].h,[[0,64]]);
 open=false;voice.release();voice.release();
 assert.equal(signals.length,1);assert.deepEqual(signals[0].e.at(-1).slice(2),[0,64,0]);assert.deepEqual(signals[0].h,[]);
});

test('live receiver uses production stereo Opus and low-latency or robust buffer targets',async()=>{
 const {nativeMonitorPlaybackProfile,tuneAudioReceiver}=await import('./mirror-profile.js');
 const {stereoOpusSdp}=await import('./mirror-track-audio.js');
 const receiver={jitterBufferTarget:0,playoutDelayHint:0};
 tuneAudioReceiver(receiver,nativeMonitorPlaybackProfile({}));assert.deepEqual(receiver,{jitterBufferTarget:5,playoutDelayHint:.005});
 tuneAudioReceiver(receiver,nativeMonitorPlaybackProfile({connection:{saveData:true}}));assert.deepEqual(receiver,{jitterBufferTarget:160,playoutDelayHint:.16});
 const answer=stereoOpusSdp('m=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=rtpmap:111 opus/48000/2\r\na=fmtp:111 stereo=0;useinbandfec=1;maxaveragebitrate=128000\r\n');
 assert.match(answer,/useinbandfec=1;stereo=1;sprop-stereo=1;maxplaybackrate=48000;maxaveragebitrate=510000/);
 assert.equal(stereoOpusSdp(answer),answer);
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
 // No pos, no error: the desktop dropped it. Before, every later press sent Stop.
 now=3100;assert.equal(ctl.requestedPlaying,false);
 assert.equal(ctl.togglePlayback(),true);
 assert.deepEqual(sent,['play','play']);
});

test('a wheel burst on the tempo field is not pulled back by the room echo of its own earlier step',async()=>{
 const {tempoWheelHold}=await import('./abl-shell.js');
 const previousDocument=globalThis.document,previousFrame=globalThis.requestAnimationFrame;
 const make=()=>({children:[],setAttribute(){},append(...els){this.children.push(...els);},replaceChildren(){this.children=[];}});
 globalThis.document={body:make(),createElement:make};globalThis.requestAnimationFrame=fn=>fn();
 try{
  const rows={tempo:120},live={controller:{},canEdit:true,connected:true,state:()=>rows,sendOps:()=>true};
  const tempo={dataset:{},value:'120'},timers=[],commits=[];
  const mixer=installLiveMixer({layout:{onChange(){},currentView:()=>'arrangement',detailVisible:()=>false,detailKind:()=>null},anchor:{before(){}},tempo,notice(){},getLive:()=>live});
  const step=tempoWheelHold(tempo,()=>commits.push(tempo.value),{setTimer:fn=>timers.push(fn),clearTimer:id=>{timers[id-1]=null;}});
  // Three steps, each sent as it happens; the room then answers with the first one (the others are still on the way).
  for(const value of ['121','122','123']){tempo.value=value;step();}
  rows.tempo=121;mixer.refresh();
  assert.equal(tempo.value,'123','the next step counts from what the person sees, not from the echo');
  // Only the last step's idle timer is left; it releases the field and commits the final value.
  assert.deepEqual(timers.map(fn=>typeof fn),['object','object','function']);
  timers[2]();
  assert.deepEqual(commits,['123']);assert.equal(tempo.dataset.dragging,undefined);
  // Afterwards the room's tempo is shown again (somebody else's change, or the final echo).
  rows.tempo=98;mixer.refresh();assert.equal(tempo.value,98);
 }finally{globalThis.document=previousDocument;globalThis.requestAnimationFrame=previousFrame;}
});
