/** DAW mirror playback (PROTOCOL_DAW_MIRROR.md sections 5, 7 and 8.4).
 *
 *  The desktop member's DAW output arrives as `LiveAudioPacket`s (Opus 48 kHz stereo, 20 ms, each carrying the
 *  previous one) on the `mirror-audio` WebRTC data channel; during a recording take the streamer sends the recording
 *  cue instead (`F5` + take + `F9` packet). This module decodes them with WebCodecs `AudioDecoder` and places every
 *  block at its time on the AudioContext through `mirror-audio-worklet.js` (a ring player, no synthesis or effects),
 *  so the page always knows which streamer time is at the speakers (`audibleSourceTime()`), for the playhead and for
 *  recording alignment.
 *
 *  Live audio still arrives only over WebRTC (the data channel); nothing is rendered or mixed in the browser. */
import {SOURCE_MIX,CUE_MARKER,PACKET_RATE,parseLiveAudioPacket,parseRecordingCue,normalizeUuid} from './daw-mirror-wire.js';
import {MirrorTimeline,PacketSequencer} from './mirror-timeline.js';

export const PLAYING_TIMEOUT_MS=1000;
const DECODER_CONFIG=Object.freeze({codec:'opus',sampleRate:PACKET_RATE,numberOfChannels:2});

/** Linear resampling for a context that does not run at 48 kHz (browsers normally honour the requested rate). */
export function resample(input,fromRate,toRate){
 if(fromRate===toRate)return input;
 const length=Math.max(1,Math.round(input.length*toRate/fromRate)),out=new Float32Array(length),ratio=fromRate/toRate;
 for(let i=0;i<length;i++){const x=i*ratio,i0=Math.floor(x),i1=Math.min(input.length-1,i0+1),t=x-i0;out[i]=(input[i0]??0)*(1-t)+(input[i1]??0)*t;}
 return out;
}

export class MirrorAudioPlayer{
 constructor({
  createContext=()=>new AudioContext({sampleRate:PACKET_RATE,latencyHint:'interactive'}),
  createNode=context=>new AudioWorkletNode(context,'mirror-audio-out',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2]}),
  createDecoder=init=>new AudioDecoder(init),
  createChunk=init=>new EncodedAudioChunk(init),
  workletUrl=new URL('./mirror-audio-worklet.js',import.meta.url).href,
  now=()=>performance.now(),
  setInterval:every=(fn,ms)=>globalThis.setInterval(fn,ms),clearInterval:stopEvery=id=>globalThis.clearInterval(id),
  onPlaying=()=>{},log=()=>{},
 }={}){
  Object.assign(this,{createContext,createNode,createDecoder,createChunk,workletUrl,now,every,stopEvery,onPlaying,log});
  this.context=null;this.node=null;this.gain=null;this.lanes=new Map();this.cueTake=null;this.lastCueAt=-Infinity;this.lastMixAt=-Infinity;
  this.mixEnded=false;this.playing=false;this.cuePlaying=false;this.timer=null;this.opening=null;this.volume=1;this.outputMuted=false;this.closed=false;this.timestamp=0;this.stats={packets:0,decoded:0,late:0,recovered:0,dropped:0};
 }
 /** Creates the AudioContext and the ring player (once). */
 open(){
  this.opening??=(async()=>{
   const context=this.context=this.createContext();
   await context.audioWorklet.addModule(this.workletUrl);
   if(this.closed)return context;
   const node=this.node=this.createNode(context);
   node.port.onmessage=event=>{if(event.data?.type==='late'){this.stats.late++;this.lanes.get(this.cueTake?'cue':'mix')?.timeline.underrun(context.currentTime);}};
   const gain=this.gain=context.createGain();gain.gain.value=this.outputMuted?0:this.volume;node.connect(gain);gain.connect(context.destination);
   this.timer=this.every(()=>this.refreshPlaying(),250);
   return context;
  })().catch(error=>{
   // Transient activation or worklet failure must not poison every later gesture.
   const context=this.context;
   this.context=null;this.opening=null;this.node=null;this.gain=null;
   try{context?.close()?.catch?.(()=>{});}catch{}
   throw error;
  });
  return this.opening;
 }
 get ready(){return !!this.node&&!this.closed;}
 /** The browser has not let this page's audio start yet (autoplay policy): packets are dropped until a click. */
 get suspended(){const state=this.context?.state;return state==='suspended'||state==='interrupted';}
 outputLatency(){const c=this.context;const out=Number(c?.outputLatency);if(Number.isFinite(out)&&out>0)return out;const base=Number(c?.baseLatency);return Number.isFinite(base)&&base>0?base:0;}
 resume(){const c=this.context;if(c&&(c.state==='suspended'||c.state==='interrupted'))return c.resume().catch(()=>{});return Promise.resolve();}
 setVolume(value){this.volume=Math.max(0,Math.min(1,Number(value)||0));if(this.gain)this.gain.gain.value=this.outputMuted?0:this.volume;}
 /** Silences the output (the view is hidden) while decoding and the playhead keep running, so showing it again is instant. */
 setOutputMuted(on){this.outputMuted=!!on;if(this.gain)this.gain.gain.value=this.outputMuted?0:this.volume;}

 lane(key){
  let lane=this.lanes.get(key);
  if(!lane){lane={key,timeline:new MirrorTimeline(),sequencer:new PacketSequencer(),decoder:null,pending:[]};this.lanes.set(key,lane);}
  if(!lane.decoder||lane.decoder.state==='closed')this.makeDecoder(lane);
  return lane;
 }
 makeDecoder(lane){
  lane.pending=[];
  const decoder=lane.decoder=this.createDecoder({output:data=>this.output(lane,decoder,data),error:error=>{this.log('mirror decoder error',error);if(lane.decoder===decoder){lane.decoder=null;lane.pending=[];}}});
  decoder.configure(DECODER_CONFIG);
 }
 /** One binary message from `mirror-audio`. Returns true when it was played (scheduled for decoding). */
 push(data){
  if(!this.ready)return false;
  // A context that is not running yet (no click in the page so far) has a frozen clock: blocks scheduled on it would
  // all play at once, late, when it starts. Nothing is heard anyway, so the stream is picked up live on resume.
  if(this.context?.state==='suspended'){this.stats.dropped++;if(!this.wasSuspended){this.wasSuspended=true;for(const lane of this.lanes.values()){lane.timeline.reset();lane.sequencer.reset();}}return false;}
  this.wasSuspended=false;
  const bytes=data instanceof Uint8Array?data:new Uint8Array(data);
  if(bytes[0]===SOURCE_MIX){
   const packet=parseLiveAudioPacket(bytes);if(!packet)return false;
   if(packet.kind==='end'){this.lanes.get('mix')?.sequencer.accept(packet);this.mixEnded=true;this.refreshPlaying();return false;}
   this.mixEnded=false;this.lastMixAt=this.now();
   // During a take the cue plays instead of the mix (once cue packets flow).
   if(this.cueTake&&this.now()-this.lastCueAt<PLAYING_TIMEOUT_MS){this.stats.dropped++;return false;}
   return this.play('mix',packet);
  }
  if(bytes[0]===CUE_MARKER){
   const cue=parseRecordingCue(bytes);if(!cue||!this.cueTake||cue.take!==this.cueTake)return false;
   if(cue.packet.kind==='end'){this.lanes.get('cue')?.sequencer.accept(cue.packet);return false;}
   this.lastCueAt=this.now();return this.play('cue',cue.packet);
  }
  return false;
 }
 play(key,packet){
  const context=this.context,lane=this.lane(key),now=context.currentTime,latency=this.outputLatency();
  this.stats.packets++;lane.timeline.observe(packet.time,now);
  let played=false,broken=false;
  for(const item of lane.sequencer.accept(packet)){
   const slot=lane.timeline.schedule(item.time,now,{outputLatency:latency,dropIfLate:item.recovered,contiguous:item.contiguous===true&&!broken});
   // A recovered frame that came too late leaves a hole: the frame after it is placed by its own time.
   if(slot.ctxTime===null){broken=true;continue;}
   if(item.recovered)this.stats.recovered++;
   lane.pending.push({ctxTime:slot.ctxTime,time:item.time});
   try{lane.decoder.decode(this.createChunk({type:'key',timestamp:(this.timestamp+=20000),data:item.opus}));played=true;}
   catch(error){this.log('mirror decode failed',error);lane.pending.pop();}
  }
  this.refreshPlaying();
  return played;
 }
 output(lane,decoder,data){
  try{
   if(lane.decoder!==decoder||!this.node)return;
   const meta=lane.pending.shift();if(!meta)return;
   const channels=Math.max(1,data.numberOfChannels|0),frames=data.numberOfFrames|0,rate=this.context.sampleRate||PACKET_RATE;
   const planes=[];for(let c=0;c<Math.min(2,channels);c++){const plane=new Float32Array(frames);data.copyTo(plane,{planeIndex:c,format:'f32-planar'});planes.push(resample(plane,data.sampleRate||PACKET_RATE,rate));}
   const left=planes[0],right=planes[1]||planes[0].slice();
   // A block decoded after its time is reported by the output (`late`), once: see open().
   this.node.port.postMessage({type:'block',frame:Math.round(meta.ctxTime*rate),left,right},[left.buffer,right.buffer]);
   this.stats.decoded++;
  }finally{try{data.close?.();}catch{}}
 }
 /** Streamer session time at the speakers now (section 7), from the mix's anchors. Null before any audio. */
 audibleSourceTime(){const c=this.context;if(!c)return null;return this.lanes.get('mix')?.timeline.audibleAt(c.currentTime)??null;}
 /** Played cue blocks of the current take: [{sourceTime, presentation, duration}] (section 8.5). */
 cueAnchors(){return this.lanes.get('cue')?.timeline.anchors||[];}
 /** Accept `F5` cue packets for `take` (and play them instead of the mix while they flow). */
 beginCue(take){const id=normalizeUuid(take);if(!id)return false;if(this.cueTake!==id){this.dropLane('cue');this.cueTake=id;this.lastCueAt=-Infinity;}return true;}
 endCue(){
  if(this.cuePlaying)this.node?.port.postMessage({type:'clear'});
  this.cueTake=null;this.lastCueAt=-Infinity;this.dropLane('cue');this.lanes.get('mix')?.timeline.reset();this.refreshPlaying();
 }
 dropLane(key){const lane=this.lanes.get(key);if(!lane)return;try{lane.decoder?.close?.();}catch{}lane.decoder=null;this.lanes.delete(key);}
 /** Audio of the desktop member is reaching the speakers (packets within the last second, stream not ended). */
 isPlaying(){if(!this.ready||this.context?.state==='closed')return false;const now=this.now(),mix=!this.mixEnded&&now-this.lastMixAt<PLAYING_TIMEOUT_MS,cue=!!this.cueTake&&now-this.lastCueAt<PLAYING_TIMEOUT_MS;return mix||cue;}
 refreshPlaying(){
  const playing=this.isPlaying(),cue=playing&&!!this.cueTake&&this.now()-this.lastCueAt<PLAYING_TIMEOUT_MS;
  if(playing!==this.playing||cue!==this.cuePlaying){
   this.playing=playing;this.cuePlaying=cue;
   try{this.onPlaying(playing);}catch(error){this.log('onPlaying failed',error);}
  }
 }
 /** Forget the stream (the mirror dropped): silence what is queued. */
 reset(){for(const key of [...this.lanes.keys()])this.dropLane(key);this.cueTake=null;this.lastCueAt=this.lastMixAt=-Infinity;this.mixEnded=false;try{this.node?.port.postMessage({type:'clear'});}catch{}this.refreshPlaying();}
 async close(){
  this.closed=true;if(this.timer!==null)this.stopEvery(this.timer);this.timer=null;
  for(const key of [...this.lanes.keys()])this.dropLane(key);
  try{this.node?.disconnect();this.gain?.disconnect();}catch{}
  const context=this.context;this.node=null;this.gain=null;
  if(this.playing){this.playing=false;try{this.onPlaying(false);}catch{}}
  try{await this.opening;}catch{}
  try{await context?.close?.();}catch{}
 }
}
