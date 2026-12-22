/** Play and Stop of the session as the room relays them (`host.dawRoom.onTransport`, docs/HOST_CONTRACT.md).
 *
 *  A DAW member's Play or Stop, and Freestyle's own engine (`server:studio`), reach the room about 100 ms after
 *  the press. Without the DAW mirror this page otherwise learns of it from the cloud engine's clock, a second or
 *  more later. `RoomTransportFollower` turns a relayed frame into a short-lived hint for the Play button: lit or
 *  unlit at once, until the engine's own clock says the same (or `holdMs` passed, after which the clock decides
 *  again, so a frame the engine never follows cannot latch the button).
 *
 *  It only listens: a frame never causes a transport command, here or in the caller. While the mirror drives the
 *  playhead its `pos` messages are faster and exact, and the caller ignores this hint (`mirrorDrives`).
 *
 *  Pure: no DOM, no I/O; the clock is injected.
 *
 *  Transport authority (`transportAuthorityRoom`, `roomTransportFrame`): while a desktop DAW member is in the room,
 *  this page's own Play / Stop goes to the room (`host.dawRoom.sendTransport`) instead of the cloud engine: the DAW
 *  and Freestyle's engine both follow the room, so nothing starts twice. Without one the page drives the engine. */
import {desktopDawKind} from './daw-mirror.js';

export const ROOM_TRANSPORT_HOLD_MS=3000;
/** Room positions this page sends are in this resolution (FL's default ppq). */
export const ROOM_TRANSPORT_PPQ=96;

/** The server capability that makes the room drive Freestyle's engine (server:studio follows room transport). */
export const STUDIO_TRANSPORT_CAPABILITY='studio_transport';
/** `room` when it can take this page's transport, else null: the server advertises studio_transport (else the
 *  engine would not follow the room), and an FL Studio desktop member (synced, not
 *  this page) is in the room. Other DAWs (Ableton, Logic) keep the page driving the engine, as before. */
export function transportAuthorityRoom(room){
 if(!room||typeof room.sendTransport!=='function')return null;
 let caps=[];try{caps=room.capabilities?.()||[];}catch{}
 if(!Array.isArray(caps)||!caps.includes(STUDIO_TRANSPORT_CAPABILITY))return null;
 let self=null,peers=[];
 try{self=room.selfId?.()||null;}catch{}
 if(!self)return null;
 try{peers=room.peers?.()||[];}catch{}
 const daw=(Array.isArray(peers)?peers:[]).some(peer=>peer&&peer.id!==self&&peer.dawConnected===true&&peer.unsynced!==true&&desktopDawKind(peer.daw)==='fl');
 return daw?room:null;
}
/** True when an FL Studio desktop member (synced, DAW connected) is in the room: FL's Pattern mode (`loop` 0)
 *  only means something then; Ableton / Logic frames with `loop` 0 are song transport. */
export function roomHasFlMember(room){
 let peers=[];try{peers=room?.peers?.()||[];}catch{}
 return (Array.isArray(peers)?peers:[]).some(peer=>peer&&peer.dawConnected===true&&peer.unsynced!==true&&desktopDawKind(peer.daw)==='fl');
}
/** The frame for this page's Play / Stop / Seek: `mode` 'song' | 'pattern' (FL's loop mode), `beat` in quarter notes
 *  (song position; a pattern plays from its start). */
export function roomTransportFrame(kind,{mode='song',beat=0,playing=false}={}){
 if(kind!=='play'&&kind!=='stop'&&kind!=='seek')throw new TypeError('kind must be play, stop or seek.');
 const songBeat=Number.isFinite(beat)&&beat>0?beat:0;
 // A seek keeps the DAW rolling when it rolls (FL moves its song position and plays on).
 return{kind,play:kind==='play'||kind==='seek'&&playing===true?1:0,pos:mode==='pattern'?0:Math.round(songBeat*ROOM_TRANSPORT_PPQ),ppq:ROOM_TRANSPORT_PPQ,mode:mode==='pattern'?'pattern':'song'};
}

export class RoomTransportFollower{
 constructor({now=()=>performance.now(),holdMs=ROOM_TRANSPORT_HOLD_MS,selfId=()=>null}={}){
  Object.assign(this,{now,holdMs,selfId});this.hint=null;this.lastPlay=null;this.last=null;
 }
 /** A frame from the room. Returns what the caller should do: `{changed, playing, refresh}`; `changed` when the
  *  button should be painted now, `refresh` when the engine clock should be read again (a read, never a command).
  *  `replay` (the room's remembered frame at welcome or for a late subscriber) may be old: it never lights the
  *  button, it only asks for a clock read. */
 frame(frame,{replay=false,mirrorDrives=false}={}){
  const none={changed:false,playing:null,refresh:false};
  if(!frame||(frame.play!==0&&frame.play!==1))return none;
  let self=null;try{self=this.selfId();}catch{}
  if(self&&frame.from===self)return none;
  const playing=frame.play===1,transition=this.lastPlay!==playing;
  this.lastPlay=playing;this.last=frame;
  if(replay)return{changed:false,playing,refresh:true};
  // A beacon or a seek repeats the state: only a Play, a Stop or a change of state is news for the button.
  if(frame.kind!=='play'&&frame.kind!=='stop'&&!transition)return none;
  if(mirrorDrives){this.hint=null;return none;}
  this.hint={playing,at:this.now(),from:frame.from??null,pos:frame.pos??null,ppq:frame.ppq??null};
  return{changed:true,playing,refresh:true};
 }
 /** This page's own Play or Stop: the person's press wins over a relayed frame. */
 local(){this.hint=null;}
 /** This page sent Play or Stop to the room (its own frames are not relayed back): the button shows it at once. */
 own(playing){this.lastPlay=!!playing;this.hint={playing:!!playing,at:this.now(),from:'self',pos:null,ppq:null};}
 /** Whether the room's transport (the last relayed frame or this page's own) is playing; null before any. */
 get roomPlaying(){return this.lastPlay;}
 /** The room is gone or another project: forget everything. */
 reset(){this.hint=null;this.lastPlay=null;this.last=null;}
 /** What the Play button shows: the hint while it holds, else `enginePlaying`. The hint ends as soon as the
  *  engine reports the same state. */
 lit(enginePlaying){
  const hint=this.hint;if(!hint)return !!enginePlaying;
  if(!!enginePlaying===hint.playing||this.now()-hint.at>=this.holdMs){this.hint=null;return !!enginePlaying;}
  return hint.playing;
 }
 /** A hint is still waiting for the engine's clock (the caller keeps its frames running meanwhile). */
 get settling(){return !!this.hint&&this.now()-this.hint.at<this.holdMs;}
}
