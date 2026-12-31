/** The sound of a rack sample for the picture in the channel settings window: read once from the address Freestyle stores with the
 * sample, decoded and kept. Only same-origin addresses are read. Null when there is none, when it cannot be decoded, or when it
 * is too long to be worked out again on every turn of a knob; the window then draws the stored loudness columns. Only sounds of the
 * open project are kept, the last used ones, up to `KEEP_BYTES`. */
import {MAX_FRAMES} from './sample-shape.js';

const KEEP=24,KEEP_BYTES=64*1024*1024,MAX_BYTES=32*1024*1024,RATE=44100;
export class SampleSounds{
 constructor({fetch:read=(...args)=>fetch(...args),base=()=>globalThis.location?.href,decode=bytes=>new OfflineAudioContext(1,1,RATE).decodeAudioData(bytes)}={}){Object.assign(this,{read,base,decode});this.sounds=new Map();this.sizes=new Map();this.projectId=null;}
 address(channel){
  const stored=channel?.cloudRaw?.audioUrl??channel?.audioUrl;if(typeof stored!=='string'||!stored)return null;
  try{const base=this.base(),url=new URL(stored,base);return url.origin===new URL(base).origin||url.protocol==='blob:'?url.href:null;}catch{return null;}
 }
 get(projectId,channel){
  if(projectId!==this.projectId){this.projectId=projectId;this.sounds.clear();this.sizes.clear();}
  const url=this.address(channel),key=channel?.audioFileId;if(!url||!key)return Promise.resolve(null);
  const known=this.sounds.get(key);if(known){this.sounds.delete(key);this.sounds.set(key,known);return known;}
  const sound=this.load(url).catch(()=>null);this.sounds.set(key,sound);
  sound.then(found=>{if(this.sounds.get(key)!==sound)return;if(found)this.sizes.set(key,found.sides.reduce((sum,side)=>sum+side.byteLength,0));else this.drop(key);this.trim();});
  this.trim();return sound;
 }
 drop(key){this.sounds.delete(key);this.sizes.delete(key);}
 /** The sound that was asked for last always stays. */
 trim(){
  let bytes=0;for(const size of this.sizes.values())bytes+=size;
  for(const key of [...this.sounds.keys()].slice(0,-1)){if(this.sounds.size<=KEEP&&bytes<=KEEP_BYTES)return;bytes-=this.sizes.get(key)??0;this.drop(key);}
 }
 async load(url){
  const response=await this.read(url,{credentials:'same-origin',cache:'force-cache'});if(!response.ok||Number(response.headers?.get?.('content-length'))>MAX_BYTES)return null;
  const bytes=await response.arrayBuffer();if(!bytes.byteLength||bytes.byteLength>MAX_BYTES)return null;
  const audio=await this.decode(bytes);if(!audio?.length||audio.length>MAX_FRAMES)return null;
  return{sides:Array.from({length:Math.min(2,audio.numberOfChannels)},(_,side)=>audio.getChannelData(side)),rate:audio.sampleRate};
 }
}
