// Live Logic regions refer to immutable room media. Never request a factory
// pack path, a local file name or a peer-provided URL.
// Decoding is bounded for phones (iOS kills a tab that holds too much decoded
// audio): uncompressed media up to 24 MB, compressed media (which expands far
// more when decoded) up to 8 MB, and peaks of at most 24 clips kept. A bigger
// file is drawn as a flat block instead of being downloaded and decoded.
const maxBytes=24*1024*1024,maxCompressedBytes=8*1024*1024,maxClips=24;
const COMPRESSED=/^(mp3|m4a|aac|mp4|ogg|oga|opus|flac|webm|caf)$/i;
const limitFor=ext=>COMPRESSED.test(ext||'')?maxCompressedBytes:maxBytes;
const TOO_LARGE=Object.freeze({tooLarge:true}),FLAT=Object.freeze({flat:true}),UNREADABLE=Object.freeze({unreadable:true});
// The desktop stores a recorded take in the cloud after its room key is sent:
// one file at a time, behind direct transfers to other desktops, and again
// five seconds after a failed attempt. Keep asking for about five minutes.
export const RETRY_MS=Object.freeze([1000,3000,9000,27000,60000,60000,60000,60000]);
const cache=new Map();
let queue=Promise.resolve();
const key=(project,sha)=>project+':'+sha;
const measured=(low,high,duration)=>{
 let peak=0;
 for(let i=0;i<low.length;i++)peak=Math.max(peak,-low[i],high[i]);
 return {low,high,duration,peak};
};

// Uncompressed WAV and AIFF are read directly. Chrome cannot decode AIFF, and
// a failed decodeAudioData detaches the bytes, so this runs first.
export function pcmPeaks(data){
 const v=new DataView(data),tag=i=>String.fromCharCode(v.getUint8(i),v.getUint8(i+1),v.getUint8(i+2),v.getUint8(i+3));
 if(v.byteLength<12)return null;
 const kind=tag(8),wav=tag(0)==='RIFF'&&kind==='WAVE';
 if(!wav&&!(tag(0)==='FORM'&&(kind==='AIFF'||kind==='AIFC')))return null;
 let channels=0,rate=0,bits=0,float=false,little=wav,at=0,bytes=0;
 for(let i=12;i+8<=v.byteLength;){
  const chunk=tag(i),size=v.getUint32(i+4,wav),p=i+8;
  if(wav&&chunk==='fmt '&&size>=16&&p+16<=v.byteLength){
   let format=v.getUint16(p,true);
   if(format===0xfffe&&size>=26&&p+26<=v.byteLength)format=v.getUint16(p+24,true);
   if(format!==1&&format!==3)return null;
   float=format===3;channels=v.getUint16(p+2,true);rate=v.getUint32(p+4,true);bits=v.getUint16(p+14,true);
  }
  if(!wav&&chunk==='COMM'&&size>=18&&p+18<=v.byteLength){
   channels=v.getUint16(p);bits=v.getUint16(p+6);
   rate=v.getUint32(p+10)*2**(v.getUint16(p+8)-16383-31);
   if(kind==='AIFC'){
    const codec=p+22<=v.byteLength?tag(p+18):'';
    if(codec==='sowt')little=true;else if(codec.toLowerCase()==='fl32')float=true;else if(codec!=='NONE')return null;
   }
  }
  if(wav&&chunk==='data'){at=p;bytes=Math.min(size,v.byteLength-p);}
  if(!wav&&chunk==='SSND'&&p+8<=v.byteLength){at=p+8+v.getUint32(p);bytes=Math.min(size-8-v.getUint32(p),v.byteLength-at);}
  i=p+size+(size&1);
 }
 const width=bits/8,stride=width*channels;
 if(!at||!(rate>0)||channels<1||channels>8||![16,24,32].includes(bits)||float&&bits!==32)return null;
 const frames=Math.floor(bytes/stride);
 if(!(frames>0))return null;
 const read=float?o=>v.getFloat32(o,little):width===2?o=>v.getInt16(o,little)/32768:width===4?o=>v.getInt32(o,little)/2147483648:
  little?o=>(v.getUint16(o,true)|v.getInt8(o+2)<<16)/8388608:o=>(v.getInt8(o)<<16|v.getUint16(o+1))/8388608;
 const bins=Math.min(16384,frames),low=new Float32Array(bins),high=new Float32Array(bins);
 for(let i=0;i<bins;i++){
  const end=Math.floor((i+1)*frames/bins);
  let lo=0,hi=0;
  for(let j=Math.floor(i*frames/bins);j<end;j++){
   for(let c=0,o=at+j*stride;c<channels;c++,o+=width){
    const x=read(o);
    if(x<lo)lo=x;
    if(x>hi)hi=x;
   }
  }
  low[i]=lo;high[i]=hi;
 }
 return measured(low,high,frames/rate);
}

async function peaks(data){
 const audio=await new OfflineAudioContext(1,1,24000).decodeAudioData(data);
 const bins=Math.min(16384,audio.length),low=new Float32Array(bins),high=new Float32Array(bins);
 for(let ch=0;ch<audio.numberOfChannels;ch++){
  const samples=audio.getChannelData(ch);
  for(let i=0;i<bins;i++){
   const end=Math.floor((i+1)*samples.length/bins);
   for(let j=Math.floor(i*samples.length/bins);j<end;j++){
    const v=samples[j];
    if(v<low[i])low[i]=v;
    if(v>high[i])high[i]=v;
   }
  }
 }
 return measured(low,high,audio.duration);
}
// Resolves to peaks, FLAT (too large), UNREADABLE (verified bytes this browser
// cannot decode: asking again cannot help) or nothing (not stored yet: retry).
function remember(id,load,limit=maxBytes){
 const task=queue.then(async()=>{
  if(cache.get(id)!==task)return;
  const bytes=await load();
  if(bytes===TOO_LARGE||bytes?.byteLength>limit)return FLAT;
  if(!bytes?.byteLength)return;
  let wave=null;
  try{wave=pcmPeaks(bytes);}catch{}
  return wave||await peaks(bytes).catch(()=>UNREADABLE);
 }).catch(()=>null);
 queue=task.then(()=>{});
 cache.set(id,task);
 if(cache.size>maxClips)cache.delete(cache.keys().next().value);
 return task;
}

// A successful upload already supplied these exact bytes and their hash.
export function cacheUploadedWave(project,{data,sha256,ext}){
 // Without the file type, assume compressed media (the smaller limit).
 const limit=ext?limitFor(ext):maxCompressedBytes;
 if(data.byteLength<=limit&&!cache.has(key(project,sha256)))remember(key(project,sha256),()=>data,limit);
}

async function download(host,project,sha,limit=maxBytes){
 if(host.getProjectId?.()!==project)return;
 // Twenty seconds without a byte ends the request. A whole take on a slow
 // link may take longer than that, and must not be cut off while it arrives.
 const stall=new AbortController();
 let timer;
 const alive=()=>{clearTimeout(timer);timer=setTimeout(()=>stall.abort(),20000);};
 try{
  alive();
  const response=await host.apiFetch('/api/v1/sync/blobs/'+sha+'/content',{method:'GET',signal:stall.signal});
  if(!response.ok){await response.body?.cancel();return;}
  if(Number(response.headers.get('content-length'))>limit){await response.body?.cancel();return TOO_LARGE;}
  const reader=response.body.getReader(),parts=[];
  let size=0;
  while(true){
   const {value,done}=await reader.read();
   if(done)break;
   alive();
   size+=value.byteLength;
   if(size>limit){await reader.cancel();return TOO_LARGE;}
   parts.push(value);
  }
  const bytes=await new Blob(parts).arrayBuffer();
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  if(digest===sha)return bytes;
 }finally{clearTimeout(timer);}
}
/** What the region shows, for a visible check: waiting, ready (with the file's peak), large or unavailable. */
function mark(el,state,peak){
 if(!el.dataset)return;
 el.dataset.wave=state;
 if(peak>=0)el.dataset.wavePeak=peak.toFixed(4);
}

// Live regions have an immutable media reference, not a saved Studio clip ID.
// Logic reports both source edges in project frames, even after resampling.
export async function paintLogicWave(el,region,ppq,host,attempt=0){
 const project=host?.getProjectId?.(),match=/^m:([0-9a-f]{64})\.([a-z0-9]+)$/i.exec(region.f),sha=match?.[1];
 if(!project||!sha||!(region.sr>0))return;
 const limit=limitFor(match[2]);
 const id=key(project,sha),task=cache.get(id)||remember(id,()=>download(host,project,sha,limit),limit);
 const wave=await task;
 if(!el.isConnected||host.getProjectId?.()!==project)return;
 if(!wave){
  if(cache.get(id)===task)cache.delete(id);
  // Logic publishes the region before the desktop has stored its media.
  if(attempt<RETRY_MS.length){
   mark(el,'waiting');
   setTimeout(()=>{
    if(el.isConnected&&host.getProjectId?.()===project)paintLogicWave(el,region,ppq,host,attempt+1).catch(()=>{});
   },RETRY_MS[attempt]);
  }else{mark(el,'unavailable');el.title+=' · Waveform unavailable';}
  return;
 }
 if(wave.unreadable){
  mark(el,'unavailable');el.title+=' · Waveform unavailable: this browser cannot read the audio format';
  return;
 }
 if(wave.flat){
  mark(el,'large');
  el.title+=' · Large file: waveform not drawn';
  el.append(paintFlat(Math.min(8192,Math.ceil(el.clientWidth*devicePixelRatio)),'#c5ffeb'));
  return;
 }
 const {low,high,duration}=wave;
 const start=(region.o??0)/region.sr;
 const span=region.frames>0?region.frames/region.sr:region.l*60/(ppq*region.bpm);
 if(!(span>0&&start>=0&&start<duration)){mark(el,'unavailable');return;}
 const canvas=document.createElement('canvas');
 canvas.setAttribute('aria-hidden','true');
 const width=canvas.width=Math.min(8192,Math.max(1,Math.ceil(el.clientWidth*devicePixelRatio)));
 const half=(canvas.height=120)/2,ctx=canvas.getContext('2d');
 const bin=x=>(start+span*x/width)*low.length/duration;
 ctx.fillStyle='#c5ffeb';
 for(let x=0;x<width;x++){
  const left=Math.floor(bin(x)),right=Math.min(low.length,Math.ceil(bin(x+1)));
  if(left>=right)continue;
  let min=low[left],max=high[left];
  for(let i=left+1;i<right;i++){min=Math.min(min,low[i]);max=Math.max(max,high[i]);}
  ctx.fillRect(x,(1-max)*half,1,Math.max(1,(max-min)*half));
 }
 mark(el,'ready',wave.peak);
 el.append(canvas);
}

/** A clip too large to decode on this device: a flat block at the clip's level. */
function paintFlat(canvasWidth,fill){
 const canvas=document.createElement('canvas');
 canvas.setAttribute('aria-hidden','true');
 const width=canvas.width=Math.max(1,canvasWidth),ctx=canvas.getContext('2d');
 canvas.height=120;ctx.fillStyle=fill;ctx.fillRect(0,56,width,8);
 return canvas;
}
