import test from 'node:test';
import assert from 'node:assert/strict';
import {desktopCall} from './desktop-call.js';

const settle=()=>new Promise(resolve=>setImmediate(resolve));
function setup(capture=()=>{throw Error('denied');}){
 const sent=[],pcs=[],warnings=[],people=[{id:'a',name:'Guest'}];
 let id=0;
 const room={sendSignal:(peer,{call})=>sent.push(call),selfId:()=>'b'};
 const call=desktopCall({room,eligible:()=>people,display(){},remove(){},notify:s=>{if(s)warnings.push(s);},
  sessionId:()=>String(++id),stream:()=>({}),capture,
  createPeer:()=>{
   const pc={signalingState:'stable',ice:[],senders:[],close(){this.closed=true;},
    addTrack(track){this.senders.push({track});},getSenders(){return this.senders;},
    removeTrack(s){this.senders.splice(this.senders.indexOf(s),1);},
    async setRemoteDescription(d){this.remoteDescription=d;},
    async setLocalDescription(){this.localDescription={type:'answer',sdp:'response'};},
    async addIceCandidate(c){this.ice.push(c);}};
   pcs.push(pc);return pc;
  }});
 const receive=(t,data={},peer='a')=>call.receive(peer,{call:{v:1,s:'x',r:String(id),t,...data}});
 return {call,sent,room,people,pcs,warnings,receive};
}
test('desktop call accepts only roster peers and the current session pair',async()=>{
 const {call,pcs,receive,sent}=setup();
 receive('hello');assert.equal(pcs.length,0);
 call.join();receive('hello',{},'stranger');assert.equal(pcs.length,0);
 receive('hello');assert.equal(pcs.length,1);
 assert.deepEqual(sent.at(-1),{t:'media',s:'1',v:1,r:'x',mic:false,camera:false});
 receive('ice',{candidate:'candidate',mid:'0',index:0});
 receive('sdp',{sdp:'ignored',kind:'offer',r:'old'});
 await settle();assert.equal(pcs[0].ice.length,0);
 receive('sdp',{sdp:'offer',kind:'offer'});await settle();
 assert.equal(pcs[0].ice.length,1);assert.equal(sent.at(-1).kind,'answer');
 receive('hello',{s:'y'});assert.equal(pcs[0].closed,true);
 receive('hello',{s:'x'});assert.equal(pcs.length,2);
 call.leave();call.join();receive('hello',{r:'1'});assert.equal(pcs.length,2);
 receive('hello');assert.equal(pcs.length,3);
});
test('late capture after leaving and rejoining immediately stops the old device',async()=>{
 let resolve;
 const {call,receive,pcs}=setup(()=>new Promise(r=>resolve=r));
 call.join();receive('hello');const pending=call.toggle('video');
 assert.equal(call.pending('video'),true);
 call.leave();call.join();receive('hello');
 const track={stop(){this.stopped=true;}};
 resolve({getTracks:()=>[track]});await pending;
 assert.ok(track.stopped);assert.equal(call.enabled('video'),false);assert.equal(pcs[1].senders.length,0);
});
test('turning off a device and disconnecting stop real capture even if signalling closes first',async()=>{
 const tracks=[];
 const {call,receive,room,pcs,sent,people}=setup(async o=>{
  const track={kind:Object.keys(o)[0],stop(){this.stopped=true;}};tracks.push(track);return {getTracks:()=>[track]};
 });
 call.join();receive('hello');assert.equal(tracks.length,0);
 await call.toggle('audio');await call.toggle('video');assert.equal(pcs[0].senders.length,2);
 assert.ok(sent.at(-1).camera&&sent.at(-1).mic);
 await call.toggle('audio');assert.ok(tracks[0].stopped);assert.equal(pcs[0].senders.length,1);
 room.sendSignal=()=>{throw Error('gone');};people.length=0;call.leave();
 assert.ok(tracks[1].stopped);assert.ok(pcs[0].closed);assert.ok(!call.active);
});
test('a denied permission leaves the device off and the call connected',async()=>{
 const {call,receive,warnings}=setup();call.join();receive('hello');await call.toggle('video');
 assert.equal(call.enabled('video'),false);assert.equal(call.pending('video'),false);
 assert.equal(call.active,true);assert.match(warnings[0],/Camera unavailable/);
});
