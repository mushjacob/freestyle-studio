/** Stop and the Play toggle while FL's mirror is connected also end a cloud Play that was begun before it connected
 *  (mirror-ui.js): Freestyle relays the engine's transport to FL, so a late cloud start would roll FL after Stop. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {installMirrorUi} from './mirror-ui.js';
import {MirrorController} from './mirror-controller.js';

function rig({pending=false,requestedPlaying=false}={}){
 const sent=[],cancelled=[];
 const controller={connected:true,requestedPlaying,recording:false,status:()=>({state:'connected'}),start:async()=>{},stop(){},setShown(){},
  transport(action){sent.push(action);return true;},togglePlayback(mode){sent.push('toggle:'+mode);return true;}};
 const host={dawRoom:{available:true,join:async()=>({peerId:'web-1',peers:[]}),sendSignal(){},onSignal:()=>()=>{},onPresence:()=>()=>{},onState:()=>()=>{}}};
 const ui=installMirrorUi({host,document:null,getProjectId:()=>'project-1',getProject:()=>({patterns:[],channels:[]}),createController:()=>controller,
  cloudPlayPending:()=>pending,cancelCloudPlay:reason=>{cancelled.push(reason);return pending;}});
 return {ui,sent,cancelled,controller};
}
test('Stop on the mirror first cancels the cloud Play, then stops the DAW',t=>{
 const {ui,sent,cancelled}=rig({pending:true});t.after(()=>ui.stop());
 assert.equal(ui.stopPlayback(),true);
 assert.deepEqual(cancelled,['stop']);assert.deepEqual(sent,['stop']);
});
test('a second Play press while the cloud Play is still starting cancels it and starts nothing',t=>{
 const {ui,sent,cancelled}=rig({pending:true});t.after(()=>ui.stop());
 assert.equal(ui.togglePlayback('song'),false);
 assert.deepEqual(cancelled,['play-toggle']);assert.deepEqual(sent,[]);
});
test('that press also stops a DAW that already rolls',t=>{
 const {ui,sent}=rig({pending:true,requestedPlaying:true});t.after(()=>ui.stop());
 assert.equal(ui.togglePlayback('song'),true);
 assert.deepEqual(sent,['stop']);
});
test('without a pending cloud Play the toggle goes to the DAW as before',t=>{
 const {ui,sent,cancelled}=rig();t.after(()=>ui.stop());
 assert.equal(ui.togglePlayback('pattern'),true);
 assert.deepEqual(sent,['toggle:pattern']);assert.deepEqual(cancelled,[]);
});
test('nothing is sent or cancelled while the mirror is not connected',t=>{
 const {ui,sent,cancelled,controller}=rig({pending:true});t.after(()=>ui.stop());
 controller.connected=false;
 assert.equal(ui.stopPlayback(),false);assert.equal(ui.togglePlayback('song'),false);
 assert.deepEqual(sent,[]);assert.deepEqual(cancelled,[]);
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

test('every transport send is a diagnostics entry: nothing is printed to the console for it',t=>{
 const traced=[],warned=[];let options=null;
 const host={dawRoom:{available:true,join:async()=>({peerId:'web-1',peers:[]}),sendSignal(){},onSignal:()=>()=>{},onPresence:()=>()=>{},onState:()=>()=>{}}};
 const pc={connectionState:'connected',iceConnectionState:'connected'};
 const ui=installMirrorUi({host,document:null,getProjectId:()=>'project-1',getProject:()=>({patterns:[],channels:[]}),
  trace:(kind,data)=>traced.push([kind,data]),log:(...args)=>warned.push(args),
  createController:given=>{options=given;return Object.assign(Object.create(MirrorController.prototype),{
   mirror:{connected:true,viewer:false,session:{pc},sendMessage:()=>true},shown:true,hello:{caps:{transport:true},ppq:96},now:()=>0,
   onPosition(){},onNotice(){},log:given.log,start:async()=>{},stop(){},setShown(){},status:()=>({state:'connected'})});}});
 t.after(()=>ui.stop());
 assert.equal(ui.stopPlayback(),true);assert.equal(ui.controller.transport('seek',4),true);
 assert.deepEqual(traced.map(([kind,data])=>[kind,data.action]),[['mirror-send','stop'],['mirror-send','seek']]);
 assert.deepEqual(warned,[]);
 // Everything else the controller reports still reaches the view's log.
 options.log('mirror error','window_unavailable','gone');
 assert.deepEqual(warned,[['mirror error','window_unavailable','gone']]);
});

// ---- Stop, the Play button and Song/Pattern while the cloud engine follows the mirrored DAW (QA run 2026-12-20) ----
import {cloudStopPlan} from './mirror-ui.js';
import {STOP_REQUEST_MS} from './mirror-controller.js';

/** A real MirrorController over a fake mirror: `sent` is what left on the data channel, `timers` the pending timeouts. */
function liveController({now=()=>0}={}){
 const sent=[],timers=new Map();let nextTimer=1;
 const pc={connectionState:'connected',iceConnectionState:'connected'};
 const ctl=Object.assign(Object.create(MirrorController.prototype),{
  mirror:{connected:true,viewer:false,session:{pc},sendMessage:m=>!!sent.push(m.action),status:()=>({state:'connected'})},
  shown:true,hello:{caps:{transport:true},ppq:96},now,onPosition(){},onNotice(){},log(){},
  track:{active:false},player:{audibleSourceTime:()=>NaN},smoother:{step:seconds=>seconds,reset(){}},recorder:{active:false,state:'idle'},
  later:(fn,ms)=>{const id=nextTimer++;timers.set(id,{fn,ms});return id;},cancelLater:id=>timers.delete(id),
  start:async()=>{},stop(){},setShown(){},status:()=>({state:'connected'})});
 const fire=()=>{for(const [id,{fn}]of[...timers]){timers.delete(id);fn();}};
 return {ctl,sent,timers,fire};
}
function liveRig(options){
 const live=liveController(options),cancelled=[],order=[];
 const host={dawRoom:{available:true,join:async()=>({peerId:'web-1',peers:[]}),sendSignal(){},onSignal:()=>()=>{},onPresence:()=>()=>{},onState:()=>()=>{}}};
 const send=live.ctl.mirror.sendMessage;live.ctl.mirror.sendMessage=m=>{order.push('mirror:'+m.action);return send(m);};
 const ui=installMirrorUi({host,document:null,getProjectId:()=>'project-1',getProject:()=>({patterns:[],channels:[]}),createController:()=>live.ctl,
  cancelCloudPlay:(reason,detail)=>{cancelled.push([reason,detail]);return false;}});
 return {...live,ui,cancelled,order};
}

test('an engine that rolls because the DAW does is not stopped through the cloud: only the mirror carries Stop',()=>{
 // FL plays, the desktop reported it, the cloud engine follows.
 assert.deepEqual(cloudStopPlan({playing:true,dawPlaying:true}),{cancel:false,stopEngine:false});
 // Started before the mirror connected and the DAW never rolled: stopped before the DAW takes over.
 assert.deepEqual(cloudStopPlan({playing:true,dawPlaying:false}),{cancel:true,stopEngine:true});
 // A Play still starting is always cancelled (PR 25), a clock read is dropped without an engine Stop.
 assert.deepEqual(cloudStopPlan({attempt:true,dawPlaying:true}),{cancel:true,stopEngine:true});
 assert.deepEqual(cloudStopPlan({reading:true}),{cancel:true,stopEngine:false});
 // A pattern preview is the cloud engine's alone.
 assert.deepEqual(cloudStopPlan({previewing:true,dawPlaying:true}),{cancel:true,stopEngine:true});
 assert.deepEqual(cloudStopPlan(),{cancel:false,stopEngine:false});
});
test('Stop goes over the mirror and tells the cloud cancel whether the DAW was rolling',t=>{
 const {ui,ctl,sent,cancelled}=liveRig();t.after(()=>ui.stop());
 ctl.message({t:'pos',tick:96,playing:true,hostSent:10});
 assert.equal(ui.stopPlayback(),true);
 assert.deepEqual(sent,['stop']);
 assert.deepEqual(cancelled,[['stop',{dawPlaying:true}]]);
});
test('a second Stop soon after the first does not stop the engine through the cloud: it still follows the DAW',t=>{
 // Stop, Stop, Play: the engine hears of the DAW's stop later than this page (desktop, then the project), so at the
 // second Stop it still rolls. A Stop through the engine would be relayed to the DAW after the Play.
 let now=0;const {ui,ctl,sent,cancelled}=liveRig({now:()=>now});t.after(()=>ui.stop());
 ctl.message({t:'pos',tick:96,playing:true,hostSent:10});
 assert.equal(ui.stopPlayback(),true);
 // Unconfirmed, then confirmed by the DAW: either way the engine may not have heard yet.
 now=150;assert.equal(ui.stopPlayback(),true);
 now=200;ctl.message({t:'pos',tick:100,playing:false,hostSent:10.2});
 now=400;assert.equal(ui.stopPlayback(),true);
 now=450;assert.equal(ui.switchMode(()=>{}),true);
 assert.deepEqual(cancelled,[['stop',{dawPlaying:true}],['stop',{dawPlaying:true}],['stop',{dawPlaying:true}],['mode',{dawPlaying:true}]]);
 assert.deepEqual(sent,['stop','stop','stop'],'every Stop still goes to the DAW; the mode change sends none to a stopped DAW');
 // Long after, an engine that still rolls does so on its own and is stopped.
 now=400+STOP_REQUEST_MS+1;assert.equal(ui.stopPlayback(),true);
 assert.deepEqual(cancelled.at(-1),['stop',{dawPlaying:false}]);
 assert.equal(ctl.stopJustSent,true);
 // A reconnect forgets the Stop: nothing is known about the DAW then.
 Object.assign(ctl,{recorder:{abort(){},active:false,state:'idle'},notes:{reset(){}},player:{reset(){},audibleSourceTime:()=>NaN},track:{reset(){},active:false},refreshMute(){},emitChange(){}});
 ctl.closed();assert.equal(ctl.stopJustSent,false);
});
test('the Play button follows the press: a report sent before the command arrived does not flip it back',()=>{
 let now=0;const {ctl}=liveController({now:()=>now});
 ctl.message({t:'pos',tick:0,playing:false,hostSent:10});
 assert.equal(ctl.positionAt(0).intentPlaying,false);
 assert.equal(ctl.togglePlayback('song'),true);
 assert.equal(ctl.positionAt(0).intentPlaying,true,'lit on the press');
 assert.equal(ctl.positionAt(0).playing,false,'the clock still follows the DAW');
 now=40;ctl.message({t:'pos',tick:0,playing:false,hostSent:10.04});
 assert.equal(ctl.positionAt(now).intentPlaying,true,'an older stopped report is not the answer');
 now=90;ctl.message({t:'pos',tick:10,playing:true,hostSent:10.09});
 assert.equal(ctl.positionAt(now).settling,false);
 now=500;assert.equal(ctl.transport('stop'),true);
 assert.equal(ctl.positionAt(now).intentPlaying,false,'dark on the press');
 now=530;ctl.message({t:'pos',tick:60,playing:true,hostSent:10.53});
 assert.equal(ctl.positionAt(now).intentPlaying,false,'a report sent before the Stop arrived does not relight it');
 assert.equal(ctl.positionAt(now).settling,true);
 // The DAW never answers: after STOP_REQUEST_MS its report decides again.
 now=500+STOP_REQUEST_MS+1;
 assert.equal(ctl.positionAt(now).intentPlaying,true);assert.equal(ctl.positionAt(now).settling,false);
});
test('Play pressed 500 ms after Stop is sent as Play, before and after the DAW confirmed the Stop',()=>{
 let now=0;const {ctl,sent}=liveController({now:()=>now});
 ctl.message({t:'pos',tick:0,playing:true,hostSent:10});
 assert.equal(ctl.togglePlayback('song'),true);
 now=500;assert.equal(ctl.togglePlayback('song'),true);
 assert.deepEqual(sent,['stop','play']);
 now=560;ctl.message({t:'pos',tick:5,playing:true,hostSent:10.56});
 now=1000;assert.equal(ctl.togglePlayback('song'),true);
 now=1100;ctl.message({t:'pos',tick:50,playing:false,hostSent:11.1});
 now=1600;assert.equal(ctl.togglePlayback('song'),true);
 assert.deepEqual(sent,['stop','play','stop','play']);
});
test('Song/Pattern while the DAW rolls: Stop over the mirror first, the mode once the DAW reports the stop',t=>{
 const {ui,ctl,order,cancelled,timers}=liveRig();t.after(()=>ui.stop());
 ctl.message({t:'pos',tick:96,playing:true,hostSent:10});
 assert.equal(ui.switchMode(why=>order.push('mode:'+why)),true);
 assert.deepEqual(order,['mirror:stop'],'the mode waits for the stop');
 assert.deepEqual(cancelled,[['mode',{dawPlaying:true}]]);
 ctl.message({t:'pos',tick:120,playing:true,hostSent:10.02});
 assert.deepEqual(order,['mirror:stop'],'a report from before the Stop is not the stop');
 ctl.message({t:'pos',tick:130,playing:false,hostSent:10.08});
 assert.deepEqual(order,['mirror:stop','mode:confirmed']);
 assert.equal(timers.size,0);
 ctl.message({t:'pos',tick:130,playing:false,hostSent:10.5});
 assert.equal(order.length,2,'sent once');
});
test('the mode is still sent when the DAW never reports the stop, and at once when it is not rolling',t=>{
 const {ui,ctl,order,fire,timers}=liveRig();t.after(()=>ui.stop());
 ctl.message({t:'pos',tick:96,playing:true,hostSent:10});
 assert.equal(ui.switchMode(why=>order.push('mode:'+why)),true);
 assert.deepEqual([...timers.values()].map(timer=>timer.ms),[STOP_REQUEST_MS]);
 fire();
 assert.deepEqual(order,['mirror:stop','mode:unconfirmed']);
 const idle=liveRig();t.after(()=>idle.ui.stop());
 idle.ctl.message({t:'pos',tick:0,playing:false,hostSent:10});
 assert.equal(idle.ui.switchMode(why=>idle.order.push('mode:'+why)),true);
 assert.deepEqual(idle.order,['mode:stopped']);
});
test('a mode change is refused, and nothing is sent, while a take records or the Stop cannot leave',t=>{
 const {ui,ctl,order}=liveRig();t.after(()=>ui.stop());
 ctl.message({t:'pos',tick:96,playing:true,hostSent:10});
 ctl.recorder.active=true;
 assert.equal(ui.switchMode(()=>order.push('mode')),false);
 ctl.recorder.active=false;ctl.mirror.sendMessage=()=>false;
 assert.equal(ui.switchMode(()=>order.push('mode')),false);
 assert.deepEqual(order,[]);
});

// ---- Playlist presses, the "Click to hear" chip and FL's plug-in windows (QA run 2026-12-20, B5 / B12 / B9) ----
import {playlistPressSeeks} from './mirror-ui.js';
import {mirrorChipText} from './mirror-controller.js';

test('while FL is mirrored a press on a clip never seeks FL; an empty cell still places the song position',()=>{
 assert.equal(playlistPressSeeks({mirrored:true,onClip:true}),false);
 assert.equal(playlistPressSeeks({mirrored:true,onClip:true,enginePlaying:true}),false);
 assert.equal(playlistPressSeeks({mirrored:true,onClip:false}),true);
 // Without a mirror the cloud rule is as before: a stopped engine with a known clock follows the press.
 assert.equal(playlistPressSeeks({mirrored:false,onClip:true}),true);
 assert.equal(playlistPressSeeks({mirrored:false,enginePlaying:true}),false);
 assert.equal(playlistPressSeeks({mirrored:false,clockUnknown:true}),false);
});
test('audio the browser holds back shows as "Click to hear" for packets too, not as "Connected"',()=>{
 const {ctl}=liveController();
 const status=()=>({state:'connected',streamer:{name:'Sam',daw:'FL Studio'},hearing:ctl.connected&&ctl.hearing,blocked:ctl.audioBlocked});
 // Packets (no audio track announced): the context is suspended until a click.
 Object.assign(ctl,{track:{active:false,blocked:false,playing:false},player:{playing:false,suspended:true}});
 assert.equal(ctl.audioBlocked,true);assert.equal(mirrorChipText(status()),'Click to hear FL Studio');
 ctl.player.suspended=false;
 assert.equal(ctl.audioBlocked,false);assert.equal(mirrorChipText(status()),'Connected to FL Studio');
 // The track path, as before: a refused play() is blocked, a playing track is not.
 Object.assign(ctl,{track:{active:true,blocked:true,playing:false},player:{playing:false,suspended:true}});
 assert.equal(ctl.audioBlocked,true);
 ctl.track.blocked=false;assert.equal(ctl.audioBlocked,false,'a suspended packet context does not matter while the track carries the mix');
 ctl.track.playing=true;ctl.track.blocked=true;assert.equal(ctl.audioBlocked,false);
 ctl.mirror.connected=false;ctl.track.playing=false;assert.equal(ctl.audioBlocked,false);
});
test('a plug-in window that cannot open says why: the host shares no plug-in video, a viewer, no connection',t=>{
 const {ctl}=liveController();
 ctl.mirror.status=()=>({state:'connected',streamer:{name:'Sam',daw:'FL Studio'}});
 ctl.windows={open:()=>true};
 ctl.hello={caps:{transport:true,video:false}};
 assert.equal(ctl.canOpenWindows,false);
 assert.equal(ctl.windowRefusal().code,'no-video');
 assert.match(ctl.windowRefusal().message,/Sam's Freestyle Lite does not share plug-in windows/);
 ctl.hello.caps.video=true;
 assert.equal(ctl.windowRefusal(),null);assert.equal(ctl.canOpenWindows,true);
 ctl.mirror.viewer=true;assert.equal(ctl.windowRefusal().code,'viewer');ctl.mirror.viewer=false;
 ctl.hello=null;assert.equal(ctl.windowRefusal().code,'no-hello');
 ctl.mirror.connected=false;assert.equal(ctl.windowRefusal().code,'not-connected');
});
test('the rack click reports that reason for an FL channel and leaves rows without an FL channel to their own editor',t=>{
 const traced=[];
 const live=liveController();live.ctl.mirror.status=()=>({state:'connected',streamer:{name:'Sam',daw:'FL Studio'}});
 live.ctl.windows={open:()=>true};live.ctl.hello={caps:{video:false}};
 const host={dawRoom:{available:true,join:async()=>({peerId:'web-1',peers:[]}),sendSignal(){},onSignal:()=>()=>{},onPresence:()=>()=>{},onState:()=>()=>{}}};
 const ui=installMirrorUi({host,document:null,getProjectId:()=>'project-1',getProject:()=>({patterns:[],channels:[]}),createController:()=>live.ctl,trace:(kind,data)=>traced.push([kind,data.code])});
 t.after(()=>ui.stop());
 const flChannel={id:'c1',binding:{kind:'fl-channel',channel:4}},cloudChannel={id:'c2'};
 assert.equal(ui.openPlugin(flChannel),false);
 assert.match(ui.pluginRefusal(flChannel),/does not share plug-in windows/);
 assert.equal(ui.pluginRefusal(cloudChannel),null);
 assert.match(ui.pluginRefusal(undefined,{always:true}),/does not share plug-in windows/);
 assert.deepEqual(traced,[['mirror-open-refused','no-video'],['mirror-open-refused','no-video']]);
 // With the capability the click opens FL's own window for the bound channel.
 const opened=[];live.ctl.hello={caps:{video:true}};live.ctl.windows={open:target=>!!opened.push(target)};
 assert.equal(ui.openPlugin(flChannel),true);assert.deepEqual(opened,[4]);
 // Not mirrored at all: the rack falls back as before, the effect menu explains.
 live.ctl.mirror.connected=false;
 assert.equal(ui.pluginRefusal(flChannel),null);
 assert.match(ui.pluginRefusal(undefined,{always:true}),/not mirrored/);
});
test('FL refusing to open a window is shown, not only logged',()=>{
 const {ctl}=liveController();const notices=[];ctl.onNotice=message=>notices.push(message);
 ctl.message({t:'error',code:'open_unsupported',message:'FL Studio cannot open that window'});
 assert.deepEqual(notices,['FL Studio cannot open that window']);
});
