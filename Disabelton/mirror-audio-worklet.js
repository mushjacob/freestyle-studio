/** DAW mirror output (AudioWorklet processor). Decoded blocks of the desktop member's DAW stream arrive by port with
 *  the absolute context frame they play at; the processor writes them into a ring and plays the ring at
 *  `currentFrame`. Frames already past are dropped, gaps play silence. No synthesis or processing: it only places
 *  received samples in time (the audio comes from the desktop member's DAW over the WebRTC data channel). */
const RING=48000*4;
class MirrorAudioOut extends AudioWorkletProcessor{
 constructor(){
  super();this.left=new Float32Array(RING);this.right=new Float32Array(RING);this.late=0;this.lastReport=0;
  this.port.onmessage=event=>{
   const m=event.data;if(!m)return;
   if(m.type==='clear'){this.left.fill(0);this.right.fill(0);return;}
   if(m.type!=='block')return;
   const {frame,left,right}=m,start=currentFrame;let skipped=0;
   for(let i=0;i<left.length;i++){
    const f=frame+i;if(f<start){skipped++;continue;}if(f>=start+RING)break;
    const index=f%RING;this.left[index]=left[i];this.right[index]=right?right[i]:left[i];
   }
   if(skipped){this.late++;this.port.postMessage({type:'late',frame,skipped,at:start});}
  };
 }
 process(_inputs,outputs){
  const out=outputs[0],l=out[0],r=out[1]||out[0],n=l.length,base=currentFrame;
  for(let i=0;i<n;i++){const index=(base+i)%RING;l[i]=this.left[index];r[i]=this.right[index];this.left[index]=0;this.right[index]=0;}
  return true;
 }
}
registerProcessor('mirror-audio-out',MirrorAudioOut);
