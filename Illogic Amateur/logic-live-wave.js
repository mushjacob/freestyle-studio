// Live Logic regions refer to immutable room media. Never request a factory
// pack path, a local file name or a peer-provided URL.
// Decoding is bounded for phones (iOS kills a tab that holds too much decoded
// audio): uncompressed media up to 24 MB, compressed media (which expands far
// more when decoded) up to 8 MB, and peaks of at most 24 clips kept. A bigger
// file is drawn as a flat block instead of being downloaded and decoded.
const maxBytes=24*1024*1024,maxCompressedBytes=8*1024*1024,maxClips=24;
const COMPRESSED=/^(mp3|m4a|aac|mp4|ogg|oga|opus|flac|webm|caf)$/i;
const limitFor=ext=>COMPRESSED.test(ext||'')?maxCompressedBytes:maxBytes;
const TOO_LARGE=Object.freeze({tooLarge:true}),FLAT=Object.freeze({flat:true});
const cache=new Map();
let queue=Promise.resolve();
const key=(project,sha)=>project+':'+sha;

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
 return {low,high,duration:audio.duration};
}
function remember(id,load,limit=maxBytes){
 const task=queue.then(async()=>{
  if(cache.get(id)!==task)return;
  const bytes=await load();
  if(bytes===TOO_LARGE||bytes?.byteLength>limit)return FLAT;
  if(bytes?.byteLength)return peaks(bytes);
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
 const response=await host.apiFetch('/api/v1/sync/blobs/'+sha+'/content',{method:'GET',signal:AbortSignal.timeout(20000)});
 if(!response.ok){await response.body?.cancel();return;}
 if(Number(response.headers.get('content-length'))>limit){await response.body?.cancel();return TOO_LARGE;}
 const reader=response.body.getReader(),parts=[];
 let size=0;
 while(true){
  const {value,done}=await reader.read();
  if(done)break;
  size+=value.byteLength;
  if(size>limit){await reader.cancel();return TOO_LARGE;}
  parts.push(value);
 }
 const bytes=await new Blob(parts).arrayBuffer();
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 if(digest===sha)return bytes;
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
  // A native drop can arrive before its upload completes.
  if(attempt<3){
   setTimeout(()=>{
    if(el.isConnected&&host.getProjectId?.()===project)paintLogicWave(el,region,ppq,host,attempt+1);
   },1000*3**attempt);
  }else el.title+=' · Waveform unavailable';
  return;
 }
 if(wave.flat){
  el.title+=' · Large file: waveform not drawn';
  el.append(paintFlat(Math.min(8192,Math.ceil(el.clientWidth*devicePixelRatio)),'#c5ffeb'));
  return;
 }
 const {low,high,duration}=wave;
 const start=(region.o??0)/region.sr;
 const span=region.frames>0?region.frames/region.sr:region.l*60/(ppq*region.bpm);
 if(!(span>0&&start>=0&&start<duration))return;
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
