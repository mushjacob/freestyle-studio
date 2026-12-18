/** DAW mirror recording capture (AudioWorklet processor): forwards the dry microphone samples with the context frame
 *  of their first sample, in batches of up to 1024 frames. No processing. */
const BATCH=1024;
class MirrorCapture extends AudioWorkletProcessor{
 constructor(){super();this.buffer=new Float32Array(BATCH);this.length=0;this.start=0;}
 flush(){if(!this.length)return;const samples=this.buffer.slice(0,this.length);this.port.postMessage({type:'frames',frame:this.start,samples},[samples.buffer]);this.length=0;}
 process(inputs){
  const channel=inputs[0]?.[0];if(!channel)return true;
  const frame=currentFrame;
  if(this.length&&this.start+this.length!==frame)this.flush();
  if(!this.length)this.start=frame;
  if(this.length+channel.length>BATCH)this.flush(),this.start=frame;
  this.buffer.set(channel,this.length);this.length+=channel.length;
  if(this.length>=BATCH)this.flush();
  return true;
 }
}
registerProcessor('mirror-capture',MirrorCapture);
