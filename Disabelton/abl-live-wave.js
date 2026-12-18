// Arrangement and Session clips refer to immutable room media. Never request a factory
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

// The markers of unwarped clips are seconds. Warped clips use beats and
// Live's [beat, sampleTime] pairs, including the final tempo marker.
export function sourceWindow(clip,tempo){
 const {mk,sm,ls,le}=clip;
 const looping=clip.l&&le>ls;
 if(!Number.isFinite(sm))return;
 if(clip.w&&(!Array.isArray(mk)||mk.length<2||!mk.every((m,i)=>Array.isArray(m)&&Number.isFinite(m[0])&&Number.isFinite(m[1])&&(!i||m[0]>mk[i-1][0]))))return;
 // Session slots have no Arrangement start/end. Preview the first pass,
 // including the lead-in before the loop if there is one.
 const start=looping&&sm>=le?ls+(sm-ls)%(le-ls):sm;
 const span=clip.session?(looping?le:clip.em??le)-start:(clip.e-clip.s)*(clip.w?1:60/tempo);
 if(!(span>0&&Number.isFinite(span)))return;
 const seconds=pos=>{
  if(!clip.w)return pos;
  let lo=0,hi=mk.length-1;
  while(hi-lo>1){
   const mid=(lo+hi)>>1;
   if(mk[mid][0]<=pos)lo=mid;else hi=mid;
  }
  const [a,t]=mk[lo],[b,u]=mk[hi];
  return t+(pos-a)*(u-t)/(b-a);
 };
 return {start,span,seconds,looping,ls,le};
}

export async function paintLiveWave(block,clip,tempo,host,attempt=0){
 const project=host?.getProjectId?.(),match=/^m:([0-9a-f]{64})\.([a-z0-9]+)$/i.exec(clip.f),sha=match?.[1];
 const view=sourceWindow(clip,tempo);
 if(!project||!sha||!view)return;
 const id=key(project,sha),limit=limitFor(match[2]);
 const task=cache.get(id)||remember(id,()=>download(host,project,sha,limit),limit);
 const wave=await task;
 if(!wave&&cache.get(id)===task)cache.delete(id);
 const current=()=>block.isConnected&&host.getProjectId?.()===project;
 if(!current())return;
 if(!wave){
  // Live may publish the clip before its media upload is committed.
  if(attempt<3)setTimeout(()=>{
   if(current())paintLiveWave(block,clip,tempo,host,attempt+1).catch(()=>{});
  },1000*3**attempt);
  else block.title+=' · Waveform unavailable';
  return;
 }
 if(wave.flat){
  const flat=paintFlat(Math.min(4096,Math.ceil(block.clientWidth*devicePixelRatio)),'rgba(0,0,0,.5)');
  flat.className='als-wave';block.title+=' · Large file: waveform not drawn';
  block.querySelector('.als-caption')?.replaceWith(flat);
  return;
 }
 const canvas=document.createElement('canvas');
 const width=canvas.width=Math.min(4096,Math.max(1,Math.ceil(block.clientWidth*devicePixelRatio)));
 const half=(canvas.height=120)/2,ctx=canvas.getContext('2d');
 const {low,high,duration}=wave,{start,span,seconds,looping,ls,le}=view;
 const bin=pos=>seconds(pos)*low.length/duration;
 ctx.fillStyle='rgba(0,0,0,.78)';
 const step=span/width;
 for(let x=0;x<width;x++){
  let pos=start+step*x;
  if(looping&&pos>=le)pos=ls+(pos-ls)%(le-ls);
  let min=0,max=0;
  const sample=(a,b)=>{
   const from=Math.max(0,Math.floor(bin(a))),to=Math.min(low.length,Math.ceil(bin(b)));
   for(let i=from;i<to;i++){
    min=Math.min(min,low[i]);max=Math.max(max,high[i]);
   }
  };
  if(looping&&pos+step>le){
   // A pixel straddling the wrap includes the tail and the next attack.
   sample(pos,le);sample(ls,Math.min(le,ls+pos+step-le));
  }else sample(pos,pos+step);
  ctx.fillRect(x,(1-max)*half,1,Math.max(1,(max-min)*half));
 }
 canvas.className='als-wave';canvas.setAttribute('aria-hidden','true');
 block.querySelector('.als-caption')?.replaceWith(canvas);
}

/** A clip too large to decode on this device: a flat block at the clip's level. */
function paintFlat(canvasWidth,fill){
 const canvas=document.createElement('canvas');
 canvas.setAttribute('aria-hidden','true');
 const width=canvas.width=Math.max(1,canvasWidth),ctx=canvas.getContext('2d');
 canvas.height=120;ctx.fillStyle=fill;ctx.fillRect(0,56,width,8);
 return canvas;
}
