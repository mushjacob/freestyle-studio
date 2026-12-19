import {duplex,takeMicrophone} from './microphone-session.js';
import {monitorTake} from './mic-monitor.js';
/** Recording into the desktop member's DAW (PROTOCOL_DAW_MIRROR.md section 8).
 *
 *  request (F7 0) -> approved (1) | declined (4) -> mic open, capture worklet in the playback audio context -> ready (2)
 *  -> started (3): the cue (F5) plays instead of the mix; every mic frame at acoustic context time `c` (frame time
 *  minus the input latency) is stamped with the cue time heard then, `anchor.sourceTime + (c - anchor.presentation)`,
 *  and only frames inside a played cue block are sent, as F8 blocks of at most 128 frames on `mirror-rec`.
 *  Heartbeats every second both ways; 6 s without one from the streamer ends the take. Either side stops (F7 5).
 *  A local WAV of the dry take is kept for download. */
import {REC_ACTION,REC_MAX_FRAMES,encodeRecordingControl,encodeRecordingAudio,randomUuid} from './daw-mirror-wire.js';

// RemoteRecordingModel gives each setup stage 30 s. Its six-second
// heartbeat watchdog applies only once FL has actually begun the take.
export const HEARTBEAT_MS=1000,SILENCE_MS=6000,SETUP_MS=30000;
export const MIC_CONSTRAINTS=Object.freeze({audio:Object.freeze({echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:1})});

/** Section 8.5: cut a captured block into F8-sized pieces stamped with the cue time heard.
 *  `frame` = context frame of the first sample, `anchors` = played cue blocks [{sourceTime, presentation, duration}].
 *  Returns [{cueSourceTime, samples}] with at most 128 samples each, one piece per contiguous run inside one block. */
export function mapCaptureToCue({frame,samples,sampleRate,inputLatency=0,anchors=[]}){
 const out=[];if(!samples?.length||!(sampleRate>0)||!anchors.length)return out;
 let runStart=-1,runAnchor=null,runTime=0;
 const close=end=>{if(runStart<0)return;for(let s=runStart;s<end;s+=REC_MAX_FRAMES){const e=Math.min(end,s+REC_MAX_FRAMES);out.push({cueSourceTime:runTime+(s-runStart)/sampleRate,samples:samples.slice(s,e)});}runStart=-1;runAnchor=null;};
 let index=0;
 for(let i=0;i<samples.length;i++){
  const at=(frame+i)/sampleRate-inputLatency;
  // Anchors are in presentation order: advance to the last one that starts at or before `at`.
  while(index+1<anchors.length&&anchors[index+1].presentation<=at)index++;
  const a=anchors[index],inside=a&&a.presentation<=at&&at<a.presentation+a.duration;
  if(!inside){close(i);continue;}
  if(runAnchor!==a){close(i);runStart=i;runAnchor=a;runTime=a.sourceTime+(at-a.presentation);}
 }
 close(samples.length);
 return out.filter(piece=>piece.cueSourceTime>0);
}

/** 16-bit PCM mono WAV of Float32 chunks. */
export function encodeWav(chunks,sampleRate){
 const total=chunks.reduce((n,c)=>n+c.length,0),buffer=new ArrayBuffer(44+total*2),view=new DataView(buffer);
 const text=(offset,value)=>{for(let i=0;i<value.length;i++)view.setUint8(offset+i,value.charCodeAt(i));};
 text(0,'RIFF');view.setUint32(4,36+total*2,true);text(8,'WAVE');text(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);
 view.setUint32(24,sampleRate,true);view.setUint32(28,sampleRate*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);text(36,'data');view.setUint32(40,total*2,true);
 let offset=44;for(const chunk of chunks)for(let i=0;i<chunk.length;i++){const s=Math.max(-1,Math.min(1,Number.isFinite(chunk[i])?chunk[i]:0));view.setInt16(offset,s<0?s*0x8000:s*0x7fff,true);offset+=2;}
 return new Uint8Array(buffer);
}

export class MirrorRecorder{
 constructor({mirror,player,getUserMedia=takeMicrophone,createCapture,workletUrl=new URL('./mirror-capture-worklet.js',import.meta.url).href,
  now=()=>performance.now(),setInterval:every=(fn,ms)=>globalThis.setInterval(fn,ms),clearInterval:stopEvery=id=>globalThis.clearInterval(id),newTake=()=>randomUuid(),
  streamerName=()=>'the host',onStatus=()=>{},onTake=()=>{},log=()=>{}}={}){
  Object.assign(this,{mirror,player,getUserMedia,workletUrl,now,every,stopEvery,newTake,streamerName,onStatus,onTake,log});
  this.createCapture=createCapture||(context=>new AudioWorkletNode(context,'mirror-capture',{numberOfInputs:1,numberOfOutputs:0,channelCount:1,channelCountMode:'explicit'}));
  this.state='idle';this.take=null;this.timer=null;this.lastHeard=0;this.stream=null;this.source=null;this.node=null;this.chunks=[];this.sentBlocks=0;this.droppedBlocks=0;this.problem=null;this.inputLatency=0;
 }
 get active(){return this.state!=='idle';}
 status(text,{problem=false,stage=this.state}={}){this.problem=problem?text:null;try{this.onStatus({stage,text,problem});}catch{}}
 control(action){if(!this.take)return false;return this.mirror.sendControl(encodeRecordingControl(this.take,action));}
 /** Section 8.1: ask the streamer to record. */
 start(){
  if(this.active)return false;
  this.endedByHost=null;this.take=this.newTake();this.state='requesting';this.chunks=[];this.sentBlocks=0;this.droppedBlocks=0;this.lastHeard=this.now();
  if(!this.control(REC_ACTION.request)){this.state='idle';this.take=null;this.status(`Could not reach ${this.streamerName()}'s FL Studio to record.`,{problem:true,stage:'failed'});return false;}
  this.startHeartbeat();
  this.status(`Waiting for ${this.streamerName()} to allow recording…`);
  return true;
 }
 /** The user stops (or cancels while waiting for approval). */
 stop(){if(!this.active)return false;this.control(REC_ACTION.stopped);this.finish(null);return true;}
 /** F7 from the streamer. */
 receive(message){
  if(!message||!this.take||message.take!==this.take)return false;
  this.lastHeard=this.now();
  switch(message.action){
   case REC_ACTION.approved:if(this.state==='requesting')this.approved();return true;
   case REC_ACTION.started:
    if(this.state==='ready'){
     this.state='recording';
     this.status(`Recording into ${this.streamerName()}'s FL Studio`);
     this.stopMonitoring=monitorTake(this.player.context,this.stream,message=>this.status(message));
    }
    return true;
   case REC_ACTION.declined:this.endedByHost=this.take;this.finish(`${this.streamerName()} declined the recording.`);return true;
   case REC_ACTION.stopped:this.endedByHost=this.take;this.finish(this.state==='recording'?null:`${this.streamerName()} stopped the recording.`);return true;
   case REC_ACTION.heartbeat:return true;
   default:return false;
  }
 }
 /** `rec` JSON on `mirror` (a human-readable copy of the binary state, with a problem text). */
 receiveState(message){
  if(!message?.take||!message.problem)return;
  const id=String(message.take).toUpperCase();
  // Desktop sends the terminal F7 before its detailed reason on the same
  // ordered channel. The take is already idle by the time that text arrives.
  if(id!==this.take){
   if(this.active||id!==this.endedByHost||!['declined','stopped'].includes(message.stage))return;
   this.endedByHost=null;
  }
  this.status(String(message.problem),{problem:true});
 }
 async approved(){
  this.state='opening';this.status('Opening your microphone…');
  const take=this.take;
  try{
   await this.player.open();if(this.take!==take)return;
   const context=this.player.context;
   await context.audioWorklet.addModule(this.workletUrl);if(this.take!==take)return;
   this.releaseAudio=duplex();
   const stream=await this.getUserMedia(MIC_CONSTRAINTS);
   if(this.take!==take){for(const track of stream.getTracks())track.stop();return;}
   this.stream=stream;
   const track=stream.getAudioTracks()[0],latency=Number(track?.getSettings?.().latency);
   this.inputLatency=Number.isFinite(latency)&&latency>=0?latency:Math.max(0,Number(context.baseLatency)||0);
   if(!track||track.readyState==='ended')throw new Error('No active microphone was found.');
   track.addEventListener?.('ended',()=>{
    if(this.take!==take)return;
    this.control(REC_ACTION.stopped);this.finish('Your microphone disconnected. The recording stopped.');
   },{once:true});
   this.source=context.createMediaStreamSource(stream);this.node=this.createCapture(context);
   this.node.port.onmessage=event=>{if(this.take===take&&event.data?.type==='frames')this.frames(event.data.frame,event.data.samples);};
   this.source.connect(this.node);
   this.player.beginCue(take);
   this.state='ready';this.lastHeard=this.now();
   if(!this.control(REC_ACTION.ready)){this.finish('Lost contact with FL Studio before recording started.');return;}
   this.status(`Starting ${this.streamerName()}'s FL Studio…`);
  }catch(error){
   if(this.take!==take)return;
   const denied=error?.name==='NotAllowedError'||error?.name==='SecurityError';
   this.control(REC_ACTION.stopped);
   this.finish(denied?'Microphone access was blocked. Allow the microphone for this page and press Record again.':`Could not open the microphone: ${error?.message||error}`);
  }
 }
 startHeartbeat(){
  if(this.timer!==null)return;
  const take=this.take;
  this.timer=this.every(()=>{
   if(!this.active||this.take!==take)return;
   if(this.state!=='recording'){
    if(this.now()-this.lastHeard>=SETUP_MS){this.control(REC_ACTION.stopped);this.finish('The recording request timed out.');}
    return;
   }
   if(this.now()-this.lastHeard>=SILENCE_MS){this.control(REC_ACTION.stopped);this.finish(`Lost contact with ${this.streamerName()}'s FL Studio: the take ended.`);return;}
   this.control(REC_ACTION.heartbeat);
  },HEARTBEAT_MS);
 }
 /** Captured mic frames (context frame of the first sample). */
 frames(frame,samples){
  if(this.state!=='recording'||!samples?.length)return;
  this.chunks.push(samples);
  const rate=this.player.context?.sampleRate||48000;
  for(const piece of mapCaptureToCue({frame,samples,sampleRate:rate,inputLatency:this.inputLatency,anchors:this.player.cueAnchors()})){
   try{if(this.mirror.sendRec(encodeRecordingAudio({take:this.take,sampleRate:rate,cueSourceTime:piece.cueSourceTime,samples:piece.samples})))this.sentBlocks++;else this.droppedBlocks++;}catch(error){this.droppedBlocks++;this.log('F8 refused',error);}
  }
 }
 /** The mirror dropped mid-take. */
 abort(reason='The connection to the DAW dropped: the take ended.'){if(this.active)this.finish(reason);}
 finish(problem){
  this.stopMonitoring?.();this.stopMonitoring=null;
  if(this.timer!==null)this.stopEvery(this.timer);this.timer=null;
  try{this.source?.disconnect();}catch{}try{this.node?.disconnect();if(this.node)this.node.port.onmessage=null;}catch{}
  for(const track of this.stream?.getTracks?.()||[])try{track.stop();}catch{}
  this.stream=this.source=this.node=null;
  this.releaseAudio?.();this.releaseAudio=null;
  const take=this.take,recorded=this.state==='recording'||this.chunks.length>0,rate=this.player.context?.sampleRate||48000;
  this.player.endCue();this.state='idle';this.take=null;
  if(recorded&&this.chunks.length){
   const frames=this.chunks.reduce((n,c)=>n+c.length,0);
   try{this.onTake({take,wav:encodeWav(this.chunks,rate),sampleRate:rate,seconds:frames/rate,blocks:this.sentBlocks});}catch(error){this.log('onTake failed',error);}
  }
  if(recorded&&!problem){
   if(!this.sentBlocks)problem=this.chunks.length?'No microphone audio reached the recording channel. Download your dry take and check the FL Studio connection.':'No microphone audio was captured.';
   else if(this.droppedBlocks)problem='Some microphone audio could not be sent. Download your dry take before trying again.';
  }
  this.chunks=[];
  if(problem)this.status(problem,{problem:true,stage:'idle'});else this.status(recorded?`Take sent to ${this.streamerName()}'s FL Studio.`:'Recording cancelled.',{stage:'idle'});
 }
}
