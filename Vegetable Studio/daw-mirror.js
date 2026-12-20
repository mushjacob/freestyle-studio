/** DAW mirror v2, browser side of the session (PROTOCOL_DAW_MIRROR.md sections 3-6).
 *
 *  - Streamer election from the room's presence (section 3): nothing is written to the room.
 *  - Signalling over room `signal` frames `{mirror: {v: 2, s, r, t, ...}}` (section 4): `want` on join, on streamer
 *    change and every 10 s while not connected; the streamer offers (renegotiation included), the browser answers;
 *    trickle ICE; `bye` / `busy`; messages naming a dead session are ignored.
 *  - Audio track (desktop 0.4.43): `want.caps.audioTrack: true` asks for FL's mix as an Opus track; the answer SDP
 *    gets stereo Opus (`stereo=1;sprop-stereo=1`). The track is handed on as a `track` event with `kind: 'audio'`.
 *  - Consent (desktop 0.4.43): the streamer answers `busy` with reason `awaiting-approval` until its user allowed
 *    this person, `busy` with reason `declined` when they did not; after Allow it sends `ready` naming our last
 *    `want` session (`r`), and a new `want` goes out at once.
 *  - Falls back to Mozart (state `none` / `busy` / `fallback`) when no streamer is online, the streamer is busy, or no
 *    connection is up 8 s after a `want`.
 *  - The streamer creates the data channels `mirror`, `mirror-audio` and `mirror-rec` (section 5); this side only
 *    handles `ondatachannel`.
 *
 *  The peer connection, the room and the clock are injected so the whole state machine runs under node:test. */
import {bytesOf} from './daw-mirror-wire.js';
import {stereoOpusSdp} from './mirror-track-audio.js';

export const MIRROR_VERSION=2;
export const WANT_RETRY_MS=10_000;
export const CONNECT_TIMEOUT_MS=8_000;
export const DISCONNECT_GRACE_MS=5_000;
export const BROWSER_DAW='Freestyle Studio';
/** `busy` reasons that are the desktop member's answer about sharing, not a passing state of the streamer. */
export const REASON_AWAITING='awaiting-approval',REASON_DECLINED='declined';
const consentReason=reason=>reason===REASON_AWAITING||reason===REASON_DECLINED;
const ROLE_RANK={owner:0,editor:1,viewer:2};
const DESKTOP_DAWS=new Map([['fl studio','fl'],['fl','fl'],['logic pro','logic'],['logic','logic'],['ableton live','ableton'],['ableton','ableton'],['audacity','audacity'],['reaper','reaper']]);
const DAW_NAMES={fl:'FL Studio',logic:'Logic Pro',ableton:'Ableton Live',audacity:'Audacity',reaper:'REAPER'};

/** The desktop DAW kind a presence `daw` string names ('fl', 'logic', ...), or null (browsers, unknown). */
export function desktopDawKind(daw){if(typeof daw!=='string')return null;const name=daw.trim().toLowerCase();if(!name||name===BROWSER_DAW.toLowerCase())return null;return DESKTOP_DAWS.get(name)||null;}
export function dawDisplayName(daw){const kind=desktopDawKind(daw);return kind?DAW_NAMES[kind]:(typeof daw==='string'&&daw.trim()?daw.trim():'DAW');}

/** Section 3: the peer that streams, or null. `roomDaw` is the room's DAW kind ('fl' for an FL room; null accepts any
 *  desktop DAW). Candidates: dawConnected, a desktop DAW of the room's kind, not unsynced, not this page. Order: owner,
 *  editor, viewer (unknown roles last), then id in string order. */
export function electStreamer(peers,{selfId=null,roomDaw=null}={}){
 const candidates=(Array.isArray(peers)?peers:[]).filter(peer=>{
  if(!peer||typeof peer.id!=='string'||!peer.id||peer.id===selfId)return false;
  if(peer.dawConnected!==true||peer.unsynced===true)return false;
  const kind=desktopDawKind(peer.daw);return !!kind&&(!roomDaw||kind===roomDaw);
 });
 candidates.sort((a,b)=>(ROLE_RANK[a.role]??3)-(ROLE_RANK[b.role]??3)||(a.id<b.id?-1:a.id>b.id?1:0));
 return candidates[0]||null;
}

const randomSession=()=>{const b=new Uint8Array(8);try{globalThis.crypto.getRandomValues(b);}catch{for(let i=0;i<8;i++)b[i]=Math.floor(Math.random()*256);}return [...b].map(x=>x.toString(16).padStart(2,'0')).join('');};
const CHANNEL_LABELS=new Set(['mirror','mirror-audio','mirror-rec']);

export class DawMirror{
 constructor({room,createPeer=config=>new RTCPeerConnection(config),setTimeout:set=(fn,ms)=>globalThis.setTimeout(fn,ms),clearTimeout:clear=id=>globalThis.clearTimeout(id),newSession=randomSession,roomDaw=null,caps={audio:true,video:true,input:true,notes:true,record:true,audioTrack:true},log=()=>{}}={}){
  if(!room||typeof room.join!=='function'||typeof room.sendSignal!=='function')throw new TypeError('The DAW mirror needs a room with join() and sendSignal().');
  Object.assign(this,{room,createPeer,set,clear,newSession,roomDaw,caps,log});
  this.listeners=new Map();this.peers=[];this.selfId=null;this.role=null;this.iceServers=[];
  this.target=null;this.session=null;this.state='idle';this.reason=null;this.channels={};this.retryTimer=null;this.started=false;this.unsubscribe=[];
  this.joinTimer=null;this.lastWant=null;
 }
 on(event,fn){if(!this.listeners.has(event))this.listeners.set(event,new Set());this.listeners.get(event).add(fn);return()=>this.listeners.get(event)?.delete(fn);}
 emit(event,payload){for(const fn of [...(this.listeners.get(event)||[])]){try{fn(payload);}catch(error){this.log('listener failed',event,error);}}}
 /** The elected streamer's presence entry (or null). */
 /** This page's peer id as the host knows it (`dawRoom.selfId()`, when the host has it). */
 roomSelf(){try{const id=this.room.selfId?.();return typeof id==='string'&&id?id:null;}catch{return null;}}
 get streamer(){return this.target?this.peers.find(peer=>peer.id===this.target)||null:null;}
 get viewer(){return this.role==='viewer';}
 get connected(){return this.state==='connected';}
 status(){const peer=this.streamer;return {state:this.state,reason:this.reason,streamer:peer?{id:peer.id,name:peer.name||peer.id,daw:dawDisplayName(peer.daw),role:peer.role||null}:null,role:this.role,viewer:this.viewer};}
 setState(state,reason=null){if(this.state===state&&this.reason===reason)return;this.state=state;this.reason=reason;this.emit('state',this.status());}

 async start(){
  if(this.started)return;this.started=true;
  this.unsubscribe.push(this.room.onPresence?.(peers=>this.presence(peers))||(()=>{}),this.room.onSignal?.((from,data)=>this.signal(from,data))||(()=>{}));
  await this.joinRoom();
 }
 async joinRoom(){
  this.clear(this.joinTimer);this.joinTimer=null;
  try{
   const joined=await this.room.join();if(!this.started)return;
   this.selfId=this.roomSelf()||joined?.peerId||this.selfId;this.role=joined?.role||this.role;if(Array.isArray(joined?.iceServers))this.iceServers=joined.iceServers;
   this.presence(joined?.peers||this.room.peers?.()||[]);
  }catch(error){
   if(!this.started)return;
   this.setState('unavailable',error?.code||error?.message||'room_unavailable');
   this.joinTimer=this.set(()=>this.joinRoom(),15_000);
  }
 }
 stop(){
  if(!this.started)return;this.started=false;this.clear(this.joinTimer);this.joinTimer=null;
  this.teardown({bye:true});this.cancelRetry();for(const off of this.unsubscribe.splice(0))try{off();}catch{}
  try{this.room.leave?.();}catch{}
  this.target=null;this.lastWant=null;this.setState('idle');
 }

 presence(peers){
  if(!this.started)return;
  this.peers=Array.isArray(peers)?peers.filter(peer=>peer&&typeof peer.id==='string'):[];
  this.selfId=this.roomSelf()||this.selfId;
  const self=this.selfId&&this.peers.find(peer=>peer.id===this.selfId);if(self?.role)this.role=self.role;
  const ice=this.room.iceServers?.();if(Array.isArray(ice)&&ice.length)this.iceServers=ice;
  const next=electStreamer(this.peers,{selfId:this.selfId,roomDaw:this.roomDaw})?.id||null;
  if(next===this.target){if(!next&&this.state!=='none'){this.setState('none');return;}this.emit('state',this.status());if(next&&!this.session&&!this.retryTimer&&this.state!=='busy')this.want();return;}
  // Streamer change: close the old session, ask the new streamer at once.
  this.teardown({bye:true});this.cancelRetry();this.target=next;this.fastRetryAvailable=!!next;
  if(next)this.want();else this.setState('none');
 }

 /** A new browser session and a `want` to the elected streamer; retried every 10 s while not connected. */
 want({retry=false}={}){
  if(!this.started||!this.target)return;
  // A retry while the desktop member has not allowed (or has refused) keeps that state on screen: the streamer
  // answers it with the same `busy` at once.
  const waiting=retry&&this.state==='busy'&&consentReason(this.reason);
  this.teardown({bye:true});this.cancelRetry();
  const session=this.beginSession(this.newSession());
  this.lastWant=session.id;
  this.send('want',{caps:{...this.caps}},session);
  if(!waiting)this.setState('connecting');
 }
 beginSession(id){
  const session=this.session={id,streamer:this.target,remote:null,pc:null,pendingIce:[],queue:Promise.resolve(),connected:false,connectTimer:null,graceTimer:null};
  session.connectTimer=this.set(()=>{
   if(this.session!==session||session.connected)return;
   const retrySoon=this.fastRetryAvailable&&this.state==='connecting';
   this.log('no connection 8 s after want');this.teardown({bye:true});this.setState('fallback','timeout');
   // Use one quick retry per streamer. Preserve the original backoff timer
   // during consent waits and after the first failed connection attempt.
   if(retrySoon&&this.started&&!this.session&&this.target===session.streamer&&this.state==='fallback')this.scheduleRetry();
  },CONNECT_TIMEOUT_MS);
  this.retryTimer=this.set(()=>{this.retryTimer=null;if(!this.connected)this.want({retry:true});},WANT_RETRY_MS);
  return session;
 }
 /** `ready` from the streamer: ask again now.
  *  - With `r` it names our last `want` (its user just allowed this person); one for an older `want` is stale, and
  *    a session that is connected or already answering an offer goes on.
  *  - Without `r` the desktop holds no session of ours at all: it refused and forgot the `want`, it closed a
  *    connection that stayed down (`bye`, then `ready`), or it rejoined the room. Whatever this page still holds is
  *    dead on the other side, also when its peer connection has not noticed yet: tear it down and send a fresh
  *    `want` (the 2026-12-15 protocol). */
 ready(from,m){
  if(from!==this.target)return false;
  if(m.r==null){this.want();return true;}
  if(this.connected)return false;
  if(m.r!==this.lastWant)return false;
  // An offer for the current `want` is already being answered: that session goes on.
  if(this.session&&(this.session.pc||this.session.remote!=null))return false;
  this.want();return true;
 }
 cancelRetry(){if(this.retryTimer!==null)this.clear(this.retryTimer);this.retryTimer=null;}
 scheduleRetry(){this.cancelRetry();// A dropped transport should not cost another full consent interval. Keep
  // the normal backoff for pending approval, busy, or explicit refusals.
  const delay=this.state==='fallback'&&this.fastRetryAvailable?350:WANT_RETRY_MS;
  this.fastRetryAvailable=false;
  this.retryTimer=this.set(()=>{this.retryTimer=null;if(!this.connected)this.want({retry:true});},delay);
 }

 send(t,fields={},session=this.session){
  if(!session)return false;
  const mirror={v:MIRROR_VERSION,s:session.id,...(session.remote!=null?{r:session.remote}:{}),t,...fields};
  try{return this.room.sendSignal(session.streamer,{mirror})!==false;}catch(error){this.log('signal failed',error);return false;}
 }

 signal(from,data){
  const m=data?.mirror;if(!this.started||!m||typeof m!=='object'||m.v!==MIRROR_VERSION)return;
  if(m.t==='ready'){this.ready(from,m);return;}
  let session=this.session;
  // Only the elected streamer, and only messages addressed to the live browser session.
  if(!session||from!==session.streamer||from!==this.target||m.r!==session.id)return;
  if(session.remote!=null&&m.s!==session.remote){
   // A new streamer session answering our current want (the streamer restarted its side): start over with it.
   if(!(m.t==='sdp'&&m.kind==='offer'))return;
   // Preserve our signalling id but isolate late callbacks, timers and tracks from the old peer.
   this.teardown({bye:false});this.cancelRetry();
   session=this.beginSession(session.id);
  }
  switch(m.t){
   case 'sdp':if(m.kind==='offer'&&typeof m.sdp==='string'){session.remote=m.s;if(!session.connected)this.setState('connecting');this.offer(session,m.sdp);}return;
   case 'ice':if(session.remote==null)session.remote=m.s;this.remoteIce(session,m);return;
   case 'bye':this.teardown({bye:false});this.setState('fallback','bye');this.scheduleRetry();return;
   case 'busy':this.teardown({bye:false});this.setState('busy',typeof m.reason==='string'?m.reason:'busy');this.scheduleRetry();return;
   // The desktop sends a refusal as `busy` with reason `declined`; a `declined` message means the same.
   case 'declined':this.teardown({bye:false});this.setState('busy',REASON_DECLINED);this.scheduleRetry();return;
   default:return;
  }
 }

 peerFor(session){
  if(session.pc)return session.pc;
  const pc=session.pc=this.createPeer({iceServers:this.iceServers});
  pc.onicecandidate=event=>{if(this.session!==session)return;const c=event?.candidate;this.send('ice',c?{candidate:c.candidate,mid:c.sdpMid??null,index:c.sdpMLineIndex??null}:{candidate:null});};
  pc.ondatachannel=event=>{if(this.session===session)this.bindChannel(session,event.channel);};
  pc.ontrack=event=>{if(this.session!==session)return;this.emit('track',{mid:event.transceiver?.mid??event.track?.mid??null,kind:event.track?.kind??null,track:event.track,receiver:event.receiver??event.transceiver?.receiver??null,streams:event.streams||[]});};
  pc.onconnectionstatechange=()=>{
   if(this.session!==session)return;const state=pc.connectionState;
   if(state==='failed'||state==='closed'){this.log('peer',state);this.teardown({bye:true});this.setState('fallback',state);this.scheduleRetry();return;}
   if(state==='disconnected'){if(session.graceTimer===null)session.graceTimer=this.set(()=>{session.graceTimer=null;if(this.session===session&&pc.connectionState!=='connected'){this.teardown({bye:true});this.setState('fallback','disconnected');this.scheduleRetry();}},DISCONNECT_GRACE_MS);return;}
   if(state==='connected'&&session.graceTimer!==null){this.clear(session.graceTimer);session.graceTimer=null;}
  };
  return pc;
 }
 /** Offers (first and renegotiation) are answered in order. */
 offer(session,sdp){
  session.queue=session.queue.then(async()=>{
   if(this.session!==session)return;
   const pc=this.peerFor(session);
   await pc.setRemoteDescription({type:'offer',sdp});
   if(this.session!==session)return;
   for(const candidate of session.pendingIce.splice(0))await this.addIce(pc,candidate);
   const answer=await pc.createAnswer();
   // Stereo Opus for FL's mix as an audio track (libwebrtc plays it mono without `stereo=1` in our description).
   const local=this.caps?.audioTrack&&typeof answer?.sdp==='string'?{type:'answer',sdp:stereoOpusSdp(answer.sdp)}:answer;
   await pc.setLocalDescription(local);
   if(this.session!==session)return;
   this.send('sdp',{kind:'answer',sdp:pc.localDescription?.sdp??local.sdp},session);
  }).catch(error=>{if(this.session!==session)return;this.log('offer failed',error);this.teardown({bye:true});this.setState('fallback','negotiation_failed');this.scheduleRetry();});
 }
 remoteIce(session,m){
  const candidate=m.candidate==null?null:{candidate:String(m.candidate),sdpMid:m.mid??null,sdpMLineIndex:Number.isInteger(m.index)?m.index:null};
  if(!session.pc?.remoteDescription){session.pendingIce.push(candidate);return;}
  session.queue=session.queue.then(()=>this.addIce(session.pc,candidate));
 }
 async addIce(pc,candidate){try{await(candidate?pc.addIceCandidate(candidate):pc.addIceCandidate());}catch(error){this.log('ice candidate refused',error);}}

 bindChannel(session,channel){
  if(!channel||!CHANNEL_LABELS.has(channel.label))return;
  channel.binaryType='arraybuffer';
  const label=channel.label,open=()=>{if(this.session!==session)return;this.channels[label]=channel;if(label==='mirror')this.markConnected(session);this.emit('channel',{label,open:true});};
  channel.onopen=open;
  channel.onclose=()=>{if(this.channels[label]===channel)delete this.channels[label];if(this.session===session&&label==='mirror'&&session.connected){this.teardown({bye:true});this.setState('fallback','channel_closed');this.scheduleRetry();}};
  channel.onmessage=event=>{if(this.session!==session)return;this.channelMessage(label,event.data);};
  if(channel.readyState==='open')open();
 }
 markConnected(session){
  if(session.connected)return;session.connected=true;this.fastRetryAvailable=true;this.clear(session.connectTimer);session.connectTimer=null;this.cancelRetry();this.setState('connected');
 }
 channelMessage(label,data){
  if(typeof data==='string'){
   if(label!=='mirror')return;let message;try{message=JSON.parse(data);}catch{return;}
   if(message&&typeof message==='object'&&typeof message.t==='string')this.emit('message',message);
   return;
  }
  const bytes=bytesOf(data);if(!bytes?.length)return;
  if(label==='mirror-audio')this.emit('audio',bytes);
  else if(label==='mirror')this.emit('binary',bytes);
 }
 /** The live peer connection's statistics (a promise), or null: the audio track's playhead reads them. */
 stats(){const pc=this.session?.pc;try{return pc&&typeof pc.getStats==='function'?pc.getStats():null;}catch{return null;}}
 /** JSON on `mirror` (section 6). */
 sendMessage(message){const channel=this.channels.mirror;if(!channel||channel.readyState!=='open')return false;try{channel.send(JSON.stringify(message));return true;}catch{return false;}}
 /** Binary F7 on `mirror`. */
 sendControl(bytes){const channel=this.channels.mirror;if(!channel||channel.readyState!=='open')return false;try{channel.send(bytes);return true;}catch{return false;}}
 /** Binary F8 / F4 on `mirror-rec` (refused when the channel backs up by more than 1 MB). */
 sendRec(bytes){const channel=this.channels['mirror-rec'];if(!channel||channel.readyState!=='open'||(channel.bufferedAmount||0)>1<<20)return false;try{channel.send(bytes);return true;}catch{return false;}}
 /** Room fallback for live notes: signal `{notes: json}` to the streamer. */
 sendNotesSignal(json){if(!this.target)return false;try{return this.room.sendSignal(this.target,{notes:json})!==false;}catch{return false;}}

 closePeer(session){
  for(const [label,channel] of Object.entries(this.channels)){try{channel.onmessage=null;channel.onclose=null;channel.close?.();}catch{}delete this.channels[label];}
  const pc=session.pc;session.pc=null;session.pendingIce=[];
  if(pc){pc.onicecandidate=null;pc.ondatachannel=null;pc.ontrack=null;pc.onconnectionstatechange=null;try{pc.close();}catch{}}
 }
 teardown({bye=true}={}){
  const session=this.session;if(!session)return;
  if(bye)this.send('bye',{},session);
  this.clear(session.connectTimer);this.clear(session.graceTimer);
  const wasConnected=session.connected;this.session=null;this.closePeer(session);
  this.emit('closed',{wasConnected});
 }
}
