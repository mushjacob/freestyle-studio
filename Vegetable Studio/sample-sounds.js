/** The sound of a rack sample for the picture in the channel settings window: read once from the address Freestyle stores with the
 * sample, decoded and kept. Only same-origin addresses are read. Null when there is none, when it cannot be decoded, or when it
 * is too long to be worked out again on every turn of a knob; the window then draws the stored loudness columns. */
import {MAX_FRAMES} from './sample-shape.js';

const KEEP=24,MAX_BYTES=32*1024*1024,RATE=44100;
export class SampleSounds{
 constructor({fetch:read=(...args)=>fetch(...args),base=()=>globalThis.location?.href,decode=bytes=>new OfflineAudioContext(1,1,RATE).decodeAudioData(bytes)}={}){Object.assign(this,{read,base,decode});this.sounds=new Map();}
 address(channel){
  const stored=channel?.cloudRaw?.audioUrl??channel?.audioUrl;if(typeof stored!=='string'||!stored)return null;
  try{const base=this.base(),url=new URL(stored,base);return url.origin===new URL(base).origin||url.protocol==='blob:'?url.href:null;}catch{return null;}
 }
 get(projectId,channel){
  const url=this.address(channel),key=`${projectId}\u0000${channel?.audioFileId}`;if(!url||!channel?.audioFileId)return Promise.resolve(null);
  const known=this.sounds.get(key);if(known){this.sounds.delete(key);this.sounds.set(key,known);return known;}
  const sound=this.load(url).catch(()=>null);this.sounds.set(key,sound);sound.then(found=>{if(!found&&this.sounds.get(key)===sound)this.sounds.delete(key);});
  while(this.sounds.size>KEEP)this.sounds.delete(this.sounds.keys().next().value);return sound;
 }
 async load(url){
  const response=await this.read(url,{credentials:'same-origin',cache:'force-cache'});if(!response.ok||Number(response.headers?.get?.('content-length'))>MAX_BYTES)return null;
  const bytes=await response.arrayBuffer();if(!bytes.byteLength||bytes.byteLength>MAX_BYTES)return null;
  const audio=await this.decode(bytes);if(!audio?.length||audio.length>MAX_FRAMES)return null;
  return{sides:Array.from({length:Math.min(2,audio.numberOfChannels)},(_,side)=>audio.getChannelData(side)),rate:audio.sampleRate};
 }
}
