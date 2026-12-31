import {WaveformPyramid} from './waveform-pyramid.js';
/** Audio on its way to Freestyle is a clip from the moment it is dropped: its length and its waveform come from the file itself. */
const COLUMNS=4096,PER_COLUMN=512;
/** The waveform of `channels` (Float32Arrays) in the form of a stored one: lowest, highest and average level of every column. */
export function peaksOf(channels,sampleRate,columns=COLUMNS){
 const frameCount=channels[0]?.length||0,bucketCount=Math.max(1,Math.min(columns,frameCount));
 return{sampleRate,frameCount,bucketCount,channels:channels.map(data=>{
  const min=new Array(bucketCount),max=new Array(bucketCount),rms=new Array(bucketCount);
  for(let column=0;column<bucketCount;column++){
   const from=Math.floor(column*frameCount/bucketCount),to=Math.max(from+1,Math.floor((column+1)*frameCount/bucketCount)),step=Math.max(1,Math.floor((to-from)/PER_COLUMN));let low=Infinity,high=-Infinity,sum=0,count=0;
   for(let at=from;at<to;at+=step){const value=data[at];if(value<low)low=value;if(value>high)high=value;sum+=value*value;count++;}
   min[column]=Math.max(-1,Math.min(1,low));max[column]=Math.max(-1,Math.min(1,high));rms[column]=Math.min(1,Math.sqrt(sum/count));
  }
  return{min,max,rms};
 })};
}
/** Freestyle takes audio files up to this size. */
export const MAX_AUDIO_BYTES=25*1024*1024;
let reading=Promise.resolve();
/** Length and waveform of a file the browser can read, else null. One at a time: a decoded file is many times its size. */
export function readAudioFile(file,options){if(file.size>MAX_AUDIO_BYTES)return Promise.resolve(null);return reading=reading.then(()=>decodeAudioFile(file,options));}
async function decodeAudioFile(file,{Context=globalThis.OfflineAudioContext}={}){
 try{const audio=await new Context(1,1,44100).decodeAudioData(await file.arrayBuffer());return audio.duration>0?{seconds:audio.duration,peaks:peaksOf(Array.from({length:Math.min(2,audio.numberOfChannels)},(_,index)=>audio.getChannelData(index)),audio.sampleRate)}:null;}catch{return null;}
}
/** Gives the provisional clip `element` the file's length (`widthOf(seconds)`, a CSS width) and its waveform, drawn as the view
 * draws the saved clip's, so nothing changes when that one takes the place. `look`: the canvas class, its paint options
 * (`paint(height, element)`) and its height in a view whose styles give it none. Resolves with the waveform. */
export async function drawIncomingAudio(element,file,widthOf,look={},read=readAudioFile){
 const audio=await read(file);if(!audio||element.dataset.settled)return null;
 element.style.width=widthOf(audio.seconds);
 const canvas=element.ownerDocument.createElement('canvas'),store=new WaveformPyramid({fetchPeaks:async()=>{throw new Error('This waveform has no stored one.');}});
 canvas.className=look.canvas||'';canvas.setAttribute('aria-hidden','true');canvas.style.width='100%';element.append(canvas);store.setLive('file',audio.peaks);
 const paint=()=>{
  if(!element.isConnected)return;if(look.height)canvas.style.height=`${look.height(element,canvas)}px`;
  const box=canvas.getBoundingClientRect(),ratio=globalThis.devicePixelRatio||1,height=Math.round(box.height);if(!(box.width>0&&height>0))return;
  canvas.width=Math.round(box.width*ratio);canvas.height=Math.round(height*ratio);const draw=canvas.getContext('2d');draw.setTransform(ratio,0,0,ratio,0,0);
  store.paint(draw,'file',{x:0,y:0,width:box.width,height,startSec:0,endSec:audio.seconds,...look.paint?.(height,element)});
 };
 paint();element.repaint=paint;return audio.peaks;
}
