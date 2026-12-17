import test from 'node:test';
import assert from 'node:assert/strict';
import {MirrorRecorder} from './mirror-recorder.js';
import {REC_ACTION,parseRecordingControl,parseRecordingAudio} from './daw-mirror-wire.js';
import {installMirrorUi} from './mirror-ui.js';

function rig(){
 const controls=[],packets=[],takes=[],tracks=[],nodes=[],statuses=[];
 let counter=0;
 const player={context:{sampleRate:48000,audioWorklet:{async addModule(){}},createMediaStreamSource:()=>({connect(){},disconnect(){}})},
  async open(){},beginCue(){},endCue(){},cueAnchors:()=>[{sourceTime:8,presentation:1,duration:1}]};
 const mirror={sendControl:bytes=>{controls.push(parseRecordingControl(bytes));return true;},sendRec:bytes=>{packets.push(parseRecordingAudio(bytes));return true;}};
 const recorder=new MirrorRecorder({player,mirror,newTake:()=>'00000000-0000-4000-8000-00000000000'+(++counter),
  setInterval:()=>1,clearInterval:()=>{},getUserMedia:async()=>{
   const track=new EventTarget();track.stop=()=>{track.stopped=true;};tracks.push(track);
   return {getTracks:()=>[track],getAudioTracks:()=>[track]};
  },createCapture:()=>{const node={port:{},disconnect(){}};nodes.push(node);return node;},
  onTake:take=>takes.push(take),onStatus:status=>statuses.push(status)});
 const receive=action=>recorder.receive({take:recorder.take,action:REC_ACTION[action]});
 const start=async()=>{recorder.start();receive('approved');await new Promise(resolve=>setImmediate(resolve));receive('started');};
 return {recorder,controls,packets,takes,tracks,nodes,statuses,mirror,receive,start};
}
const frames={data:{type:'frames',frame:48000,samples:new Float32Array(256).fill(.25)}};

test('mic chunks follow the played cue and delayed callbacks cannot enter the next take',async()=>{
 const r=rig();await r.start();
 const old=r.nodes[0].port.onmessage;old(frames);
 assert.deepEqual(r.packets.map(p=>[p.take,p.cueSourceTime,p.samples.length]),[[r.recorder.take,8,128],[r.recorder.take,8+128/48000,128]]);
 r.recorder.stop();assert.equal(r.tracks[0].stopped,true);
 assert.deepEqual(r.controls.map(c=>c.name),['request','ready','stopped']);
 await r.start();old(frames);assert.equal(r.packets.length,2);
 r.nodes[1].port.onmessage(frames);r.tracks[1].dispatchEvent(new Event('ended'));
 assert.equal(r.tracks[1].stopped,true);assert.equal(r.recorder.active,false);
 assert.equal(r.takes.length,2);assert.notEqual(r.takes[0].take,r.takes[1].take);
 assert.equal(r.takes[1].wav.byteLength,44+256*2);
 assert.match(r.recorder.problem,/microphone disconnected/);
});

test('cancel while opening does not request the microphone',async()=>{
 const r=rig();r.recorder.start();r.receive('approved');r.recorder.stop();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(r.tracks.length,0);assert.equal(r.recorder.active,false);
});
test('if the recording channel fails, preserve the dry take and report the loss',async()=>{
 for(const sent of [0,1]){
  const r=rig();let count=0;r.mirror.sendRec=()=>count++<sent;
  await r.start();r.nodes[0].port.onmessage(frames);r.recorder.stop();
  assert.equal(r.statuses.at(-1).problem,true);assert.equal(r.takes[0].blocks,sent);
  assert.match(r.recorder.problem,/Download your dry take/);
 }
});
test('Stop ends a pending browser take and clears its recording light',()=>{
 const classes=new Set(),recordButton={classList:{contains:key=>classes.has(key),toggle:(key,on)=>on?classes.add(key):classes.delete(key)}};
 const controller={start:async()=>{},status:()=>({}),get recording(){return this.recorder.state!=='idle';},recorder:{state:'recording',stop(){this.state='idle';}}};
 const ui=installMirrorUi({host:{dawRoom:{join(){},available:true}},getProjectId:()=>'p',recordButton,createController:()=>controller});
 assert.ok(classes.has('recording'));assert.equal(ui.stopRecording(),true);
 assert.equal(classes.size,0);assert.equal(ui.stopRecording(),false);
});
