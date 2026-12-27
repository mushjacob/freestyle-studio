/** Live microphone peak for the recording region.
 *
 * Reads the captured track's own samples (MediaStreamTrackProcessor) and keeps only the loudest one since the last
 * question. Display only: no Web Audio graph, nothing is stored, sent or played. Browsers without it answer null and
 * the caller uses the uplink's WebRTC statistics.
 */
export class MicLevelMeter{
 static open(track,{Processor=globalThis.MediaStreamTrackProcessor}={}){
  if(typeof Processor!=='function'||track?.kind!=='audio'||track.readyState==='ended'||typeof track.clone!=='function')return null;
  let copy=null;try{copy=track.clone();const meter=new MicLevelMeter(track,copy,new Processor({track:copy}).readable.getReader());meter.run();return meter;}catch{try{copy?.stop();}catch{}return null;}
 }
 constructor(source,copy,reader){Object.assign(this,{source,copy,reader});this.peak=0;this.heard=false;this.stopped=false;this.samples=null;}
 async run(){
  try{for(;;){
   const {value,done}=await this.reader.read();if(done)break;
   try{if(!this.stopped)this.measure(value);}finally{value?.close?.();}
   // stop() on the recorder's track fires no event; the copy must never keep the microphone open after it.
   if(this.stopped||this.source.readyState==='ended')break;
  }}catch{}finally{this.stop();}
 }
 measure(data){
  const frames=data.numberOfFrames;if(!(frames>0))return;if(!this.samples||this.samples.length<frames)this.samples=new Float32Array(frames);
  data.copyTo(this.samples,{planeIndex:0,format:'f32-planar'});let peak=this.peak;
  for(let index=0;index<frames;index++){const value=Math.abs(this.samples[index]);if(value>peak)peak=value;}
  this.peak=Math.min(1,peak);this.heard=true;
 }
 /** Loudest sample since the last call (0..1), or null before the first audio arrives. */
 take(){if(!this.heard)return null;const peak=this.peak;this.peak=0;return peak;}
 stop(){if(this.stopped)return;this.stopped=true;try{this.copy.stop();}catch{}try{Promise.resolve(this.reader.cancel()).catch(()=>{});}catch{}}
}

/** `host.recording.level()` as the linear amplitude the region draws: the host answers 0..1 on a dB scale
 * (0 = -60 dBFS, 1 = -6 dBFS). Its 0 is silence; null (nothing heard yet) stays null. */
export function hostLevelToLinear(level){
 if(level===null||level===undefined||!Number.isFinite(Number(level)))return null;
 const value=Math.min(1,Number(level));return value>0?10**((value*54-60)/20):0;
}
