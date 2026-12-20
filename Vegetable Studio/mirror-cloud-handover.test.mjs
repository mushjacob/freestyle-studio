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
