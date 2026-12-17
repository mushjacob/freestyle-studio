/** Live notes into the desktop member's DAW (PROTOCOL_DAW_MIRROR.md section 9). A port of the desktop's
 *  `LiveNoteSender` (DAWBridge/LiveNotes.swift): numbers events, keeps what is held, repeats the recent events in every
 *  packet (the `mirror-rec` channel is unordered) and sends a heartbeat while notes are held.
 *
 *  Wire: `F4` + JSON `{"s":stream,"n":sentMs,"q":lastSeq,"e":[[seq,ms,channel,note,velocity]...],"h":[[channel,note]...],
 *  "c":{"<channel>":"<name>"}}`; `ms` is this page's `performance.now()`, `channel` the FL Channel Rack index, velocity
 *  0 = off. */
import {encodeLiveNotes} from './daw-mirror-wire.js';

export const MAX_EVENTS=64,MAX_HELD=128;
/** Spec section 5: each packet repeats the events of the last 500 ms. */
export const REDUNDANCY_MS=500,REPEAT_EVERY_MS=40,HEARTBEAT_EVERY_MS=250,MAX_REPEATED=24;
const ms=value=>Math.round(value*10)/10;
const keyOf=(channel,note)=>`${channel}:${note}`;
export function randomStream(crypto=globalThis.crypto){const b=new Uint8Array(4);try{crypto.getRandomValues(b);}catch{for(let i=0;i<4;i++)b[i]=Math.floor(Math.random()*256);}return [...b].map(x=>x.toString(16).padStart(2,'0')).join('');}

export class LiveNoteSender{
 constructor({stream=randomStream(),redundancy=REDUNDANCY_MS,repeatEvery=REPEAT_EVERY_MS,heartbeatEvery=HEARTBEAT_EVERY_MS,maxRepeated=MAX_REPEATED}={}){
  Object.assign(this,{stream,redundancy,repeatEvery,heartbeatEvery,maxRepeated});
  this.seq=-1;this.recent=[];this.held=new Map();this.names=new Map();this.lastSent=-Infinity;
 }
 /** A note on (velocity > 0) or off: the packet JSON to send now. */
 note(channel,note,velocity,name,at){
  this.seq++;
  const event={seq:this.seq,time:at,channel,note:Math.min(127,Math.max(0,Math.round(note))),velocity:Math.min(127,Math.max(0,Math.round(velocity)))};
  this.recent.push(event);
  if(typeof name==='string'&&name)this.names.set(channel,name.slice(0,100));
  const key=keyOf(channel,event.note),entry=this.held.get(key);
  if(event.velocity>0)this.held.set(key,{channel,note:event.note,count:(entry?.count||0)+1});
  else if(entry){if(entry.count>1)entry.count--;else this.held.delete(key);}
  return this.packet(at);
 }
 /** A repeat or heartbeat packet due now, or null. */
 tick(now){
  this.prune(now);
  const due=(this.recent.length&&now-this.lastSent>=this.repeatEvery)||(this.held.size&&now-this.lastSent>=this.heartbeatEvery);
  return due?this.packet(now):null;
 }
 /** When `tick` next has something (null: nothing to repeat or hold). */
 nextTick(){if(this.recent.length)return this.lastSent+this.repeatEvery;if(this.held.size)return this.lastSent+this.heartbeatEvery;return null;}
 /** Note-offs for everything held; the last packet, or null when nothing is held. */
 releaseAll(at){
  const keys=[...this.held.values()].sort((a,b)=>a.channel-b.channel||a.note-b.note);let last=null;
  for(const key of keys){this.held.set(keyOf(key.channel,key.note),{...key,count:1});last=this.note(key.channel,key.note,0,null,at);}
  return last;
 }
 get idle(){return !this.recent.length&&!this.held.size;}
 prune(now){this.recent=this.recent.filter(event=>now-event.time<=this.redundancy);if(this.recent.length>this.maxRepeated)this.recent.splice(0,this.recent.length-this.maxRepeated);}
 packet(now){
  this.prune(now);this.lastSent=now;
  const held=[...this.held.values()].sort((a,b)=>a.channel-b.channel||a.note-b.note).slice(0,MAX_HELD);
  const channels=new Set([...this.recent.map(e=>e.channel),...held.map(h=>h.channel)]);
  for(const channel of [...this.names.keys()])if(!channels.has(channel))this.names.delete(channel);
  return {s:this.stream,n:ms(now),q:this.seq,e:this.recent.slice(-MAX_EVENTS).map(e=>[e.seq,ms(e.time),e.channel,e.note,e.velocity]),h:held.map(h=>[h.channel,h.note]),c:Object.fromEntries([...this.names].map(([channel,name])=>[String(channel),name]))};
 }
}

/** Voice leases for the app's note inputs (typing keyboard, Web MIDI, Piano roll keys) that play into the desktop
 *  member's DAW instead of Mozart. `send(bytes, json)` delivers one packet (mirror-rec, or the room fallback). */
export class MirrorNotes{
 constructor({send,now=()=>performance.now(),setTimeout:set=(fn,ms)=>globalThis.setTimeout(fn,ms),clearTimeout:clear=id=>globalThis.clearTimeout(id),stream}={}){
  if(typeof send!=='function')throw new TypeError('Mirror notes need a send function.');
  Object.assign(this,{send,now,set,clear});this.sender=new LiveNoteSender(stream?{stream}:{});this.timer=null;this.generation=0;
 }
 get stream(){return this.sender.stream;}
 deliver(json){if(!json)return;try{this.send(encodeLiveNotes(json),json);}catch{}this.schedule();}
 schedule(){
  if(this.timer!==null)this.clear(this.timer);this.timer=null;
  const next=this.sender.nextTick();if(next===null)return;
  this.timer=this.set(()=>{this.timer=null;const packet=this.sender.tick(this.now());if(packet)this.deliver(packet);else this.schedule();},Math.max(1,next-this.now()));
 }
 noteOn(channel,note,velocity,name){this.deliver(this.sender.note(channel,note,velocity,name,this.now()));}
 noteOff(channel,note){this.deliver(this.sender.note(channel,note,0,null,this.now()));}
 /** A lease in the shape the typing keyboard / Web MIDI / Piano roll audition expect: `{ready, release()}`.
  *  `velocity` is 0-1 as the app uses it. */
 voice(channel,note,velocity=.8,name=null){
  const v=Math.max(1,Math.min(127,Math.round((Number(velocity)||0)*127)));let released=false;
  const generation=this.generation;
  this.noteOn(channel,note,v,name);
  return {ready:Promise.resolve(true),release:()=>{if(released||generation!==this.generation)return;released=true;this.noteOff(channel,note);},mirror:true};
 }
 // Hiding the view releases every lease without necessarily replacing the
 // connection. A delayed pointer-up must not silence a new press of the key.
 releaseAll(){this.generation++;const packet=this.sender.releaseAll(this.now());if(packet)this.deliver(packet);}
 // A new streamer must never hear redundant packets or releases from the previous connection.
 reset(){this.releaseAll();if(this.timer!==null)this.clear(this.timer);this.timer=null;this.sender=new LiveNoteSender();}
 dispose(){this.reset();}
}
