/** DAW mirror signalling added with desktop 0.4.43: `caps.audioTrack`, the stereo answer, the consent states
 *  (`busy` awaiting-approval / declined) and `ready` (daw-mirror.js, mirror-controller.js chip texts). */
import test from 'node:test';
import assert from 'node:assert/strict';
import {DawMirror,WANT_RETRY_MS,REASON_AWAITING,REASON_DECLINED} from './daw-mirror.js';
import {mirrorChipText,mirrorChipTitle,mirrorConsent} from './mirror-controller.js';

const ME='web-me',MAC='mac-1';
function rig({peer=null}={}){
 const sent=[],timers=new Map(),states=[];let nextTimer=1,nextSession=1,presence=null,signal=null;
 const room={join:async()=>({peerId:ME,role:'editor',peers:[{id:ME,daw:'Freestyle Studio'},{id:MAC,name:'Ana',role:'owner',daw:'FL Studio',dawConnected:true}],iceServers:[]}),
  sendSignal:(to,data)=>{sent.push({to,...data.mirror});return true;},onPresence:cb=>{presence=cb;return()=>{};},onSignal:cb=>{signal=cb;return()=>{};},leave(){},peers:()=>[],iceServers:()=>[]};
 const mirror=new DawMirror({room,roomDaw:'fl',createPeer:peer||(()=>{throw new Error('no peer in this test');}),newSession:()=>`b${nextSession++}`,
  setTimeout:(fn,ms)=>{const id=nextTimer++;timers.set(id,{fn,ms});return id;},clearTimeout:id=>timers.delete(id)});
 mirror.on('state',status=>states.push(`${status.state}${status.reason?`:${status.reason}`:''}`));
 return {mirror,sent,states,timers,
  wants:()=>sent.filter(m=>m.t==='want'),
  from:(m,peer=MAC)=>signal(peer,{mirror:{v:2,...m}}),
  fire(ms){for(const [id,t]of [...timers])if(t.ms===ms){timers.delete(id);t.fn();}}};
}

test('want asks for the audio track',async()=>{
 const r=rig();await r.mirror.start();
 assert.deepEqual(r.wants().map(m=>[m.to,m.s,m.caps.audioTrack,m.caps.audio]),[[MAC,'b1',true,true]]);
 assert.equal(r.mirror.status().state,'connecting');
});
test('busy awaiting-approval shows the waiting state; ready for our last want asks again at once',async()=>{
 const r=rig();await r.mirror.start();
 r.from({t:'busy',s:'x1',r:'b1',reason:'awaiting-approval'});
 assert.equal(r.mirror.status().state,'busy');assert.equal(r.mirror.status().reason,REASON_AWAITING);
 assert.equal(mirrorConsent(r.mirror.status()),'waiting');
 assert.equal(mirrorChipText(r.mirror.status()),'Waiting for FL user to allow');
 assert.match(mirrorChipTitle(r.mirror.status()),/Ana is being asked/);
 // A ready for another session is stale; one from a peer that is not the streamer is ignored.
 r.from({t:'ready',s:'x2',r:'b0'});r.from({t:'ready',s:'x2',r:'b1'},'mac-2');
 assert.equal(r.wants().length,1);
 r.from({t:'ready',s:'x2',r:'b1'});
 assert.deepEqual(r.wants().map(m=>m.s),['b1','b2']);
 assert.equal(r.mirror.status().state,'connecting');
 // A second ready for the old want does nothing: the last want is b2 now.
 r.from({t:'ready',s:'x3',r:'b1'});assert.equal(r.wants().length,2);
});
test('the 10 s retry while waiting keeps the waiting state, and ready names the retried want',async()=>{
 const r=rig();await r.mirror.start();
 r.from({t:'busy',s:'x1',r:'b1',reason:'awaiting-approval'});
 r.states.length=0;r.fire(WANT_RETRY_MS);
 assert.deepEqual(r.wants().map(m=>m.s),['b1','b2']);
 assert.deepEqual(r.states,[]);assert.equal(mirrorConsent(r.mirror.status()),'waiting');
 r.from({t:'busy',s:'x2',r:'b2',reason:'awaiting-approval'});assert.deepEqual(r.states,[]);
 r.from({t:'ready',s:'x3',r:'b1'});assert.equal(r.wants().length,2);
 r.from({t:'ready',s:'x3',r:'b2'});assert.deepEqual(r.wants().map(m=>m.s),['b1','b2','b3']);
 assert.deepEqual(r.states,['connecting']);
});
test('declined (busy with that reason, or a declined message) shows "did not share"; a later ready without r asks again',async()=>{
 for(const refusal of [{t:'busy',reason:'declined'},{t:'declined'}]){
  const r=rig();await r.mirror.start();
  r.from({...refusal,s:'x1',r:'b1'});
  assert.equal(r.mirror.status().reason,REASON_DECLINED);assert.equal(mirrorConsent(r.mirror.status()),'declined');
  assert.equal(mirrorChipText(r.mirror.status()),'FL user did not share');
  assert.match(mirrorChipTitle(r.mirror.status()),/chose not to share/);
  // The desktop forgot our want when it refused: its `ready` after a change of mind carries no `r`.
  r.from({t:'ready',s:'x2'});
  assert.deepEqual(r.wants().map(m=>m.s),['b1','b2']);assert.equal(r.mirror.status().state,'connecting');
 }
});
test('other busy reasons keep their texts; a connected session ignores ready',async()=>{
 const r=rig();await r.mirror.start();
 r.from({t:'busy',s:'x1',r:'b1',reason:'full'});
 assert.equal(mirrorConsent(r.mirror.status()),null);assert.equal(mirrorChipText(r.mirror.status()),'Mozart engine');
 assert.match(mirrorChipTitle(r.mirror.status()),/already streams to 8 browsers/);
 assert.equal(mirrorChipText({state:'busy',reason:'awaiting-approval',streamer:{name:'Bo',daw:'Logic Pro'}}),'Waiting for Logic Pro user to allow');
});

// A peer connection that answers with an Opus section.
function fakePeer(log){
 return ()=>{const pc={remoteDescription:null,localDescription:null,connectionState:'new',
  async setRemoteDescription(d){this.remoteDescription=d;},
  async createAnswer(){return {type:'answer',sdp:'v=0\r\nm=audio 9 X 111\r\na=mid:0\r\na=rtpmap:111 opus/48000/2\r\na=fmtp:111 minptime=10;useinbandfec=1\r\nm=application 9 X webrtc-datachannel\r\n'};},
  async setLocalDescription(d){log.local=d;this.localDescription=d;},addIceCandidate:async()=>{},close(){log.closed=true;},getStats:async()=>new Map([['a',{type:'x'}]])};
  log.pc=pc;return pc;};
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));
test('the answer is set and sent with stereo Opus; audio tracks are handed on with their mid and kind',async()=>{
 const log={},r=rig({peer:fakePeer(log)});await r.mirror.start();
 const tracks=[];r.mirror.on('track',t=>tracks.push(t));
 r.from({t:'sdp',s:'d1',r:'b1',kind:'offer',sdp:'offer'});await settle();
 assert.match(log.local.sdp,/a=fmtp:111 minptime=10;useinbandfec=1;stereo=1;sprop-stereo=1;maxplaybackrate=48000;maxaveragebitrate=510000\r\n/);assert.equal(log.local.type,'answer');
 const answer=r.sent.find(m=>m.t==='sdp');
 assert.equal(answer.kind,'answer');assert.equal(answer.sdp,log.local.sdp);assert.equal(answer.r,'d1');
 const track={kind:'audio'},receiver={};
 log.pc.ontrack({track,receiver,transceiver:{mid:'0',receiver},streams:[]});
 assert.deepEqual(tracks.map(t=>[t.mid,t.kind,t.track===track,t.receiver===receiver]),[['0','audio',true,true]]);
 assert.equal((await r.mirror.stats()).get('a').type,'x');
 // While an offer is being answered, a late ready does not start over.
 r.from({t:'ready',s:'x9',r:'b1'});assert.equal(r.wants().length,1);assert.equal(log.closed,undefined);
});
test('a browser that does not ask for the track leaves the answer as it is',async()=>{
 const log={},sent=[];let signal=null;
 const room={join:async()=>({peerId:ME,role:'editor',peers:[{id:MAC,role:'owner',daw:'FL Studio',dawConnected:true}]}),sendSignal:(to,data)=>{sent.push(data.mirror);return true;},onPresence:()=>()=>{},onSignal:cb=>{signal=cb;return()=>{};},leave(){}};
 const mirror=new DawMirror({room,createPeer:fakePeer(log),newSession:()=>'b1',caps:{audio:true,video:true,input:true,notes:true,record:true},setTimeout:()=>1,clearTimeout:()=>{}});
 await mirror.start();assert.equal(sent[0].caps.audioTrack,undefined);
 signal(MAC,{mirror:{v:2,t:'sdp',s:'d1',r:'b1',kind:'offer',sdp:'offer'}});await settle();
 assert.doesNotMatch(log.local.sdp,/stereo/);
});
test('a desktop restart clears the old stream and reconnects with a fresh channel',async()=>{
 const log={},r=rig({peer:fakePeer(log)});await r.mirror.start();
 const closed=[];r.mirror.on('closed',info=>closed.push(info));
 const offer=s=>r.from({t:'sdp',s,r:'b1',kind:'offer',sdp:'offer'});
 offer('d1');await settle();
 const late={label:'mirror',readyState:'connecting'};
 log.pc.ondatachannel({channel:late});
 log.pc.ondatachannel({channel:{label:'mirror',readyState:'open'}});
 assert.equal(r.mirror.connected,true);
 offer('d2');await settle();
 assert.deepEqual(closed,[{wasConnected:true}]);assert.equal(r.mirror.connected,false);
 late.onopen();assert.equal(r.mirror.connected,false);
 assert.equal(r.sent.filter(m=>m.t==='sdp').at(-1).r,'d2');
 log.pc.ondatachannel({channel:{label:'mirror',readyState:'open'}});
 assert.equal(r.mirror.connected,true);assert.equal(r.wants().length,1);
});
