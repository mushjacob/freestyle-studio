// Arrangement clips refer to immutable room media. Never request a factory
// pack path, a local file name or a peer-provided URL.
const maxBytes=32*1024*1024;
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
function remember(id,load){
 const task=queue.then(async()=>{
  if(cache.get(id)!==task)return;
  const bytes=await load();
  if(bytes?.byteLength&&bytes.byteLength<=maxBytes)return peaks(bytes);
 }).catch(()=>null);
 queue=task.then(()=>{});
 cache.set(id,task);
 if(cache.size>64)cache.delete(cache.keys().next().value);
 return task;
}

// A successful upload already supplied these exact bytes and their hash.
export function cacheUploadedWave(project,{data,sha256}){
 if(data.byteLength<=maxBytes)remember(key(project,sha256),()=>data.slice(0));
}

async function download(host,project,sha){
 if(host.getProjectId?.()!==project)return;
 const response=await host.apiFetch('/api/v1/sync/blobs/'+sha+'/content',{method:'GET',signal:AbortSignal.timeout(20000)});
 if(!response.ok||Number(response.headers.get('content-length'))>maxBytes){
  await response.body?.cancel();return;
 }
 const reader=response.body.getReader(),parts=[];
 let size=0;
 while(true){
  const {value,done}=await reader.read();
  if(done)break;
  size+=value.byteLength;
  if(size>maxBytes){await reader.cancel();return;}
  parts.push(value);
 }
 const bytes=await new Blob(parts).arrayBuffer();
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 if(digest===sha)return bytes;
}

function sourceTime(clip,tempo){
 const markers=clip.mk;
 if(clip.w&&(!Array.isArray(markers)||markers.length<2))return null;
 if(!clip.w&&!(tempo>0))return null;
 return beat=>{
  let pos=clip.sm+beat*(clip.w?1:60/tempo);
  if(clip.l&&clip.le>clip.ls&&pos>=clip.le)pos=clip.ls+(pos-clip.ls)%(clip.le-clip.ls);
  if(!clip.w)return pos;
  let lo=0,hi=markers.length-1;
  while(hi-lo>1){
   const mid=(lo+hi)>>1;
   if(markers[mid][0]<=pos)lo=mid;else hi=mid;
  }
  const [a,t]=markers[lo],[b,u]=markers[hi];
  return t+(pos-a)*(u-t)/(b-a);
 };
}

export async function paintLiveWave(block,clip,tempo,host){
 const project=host?.getProjectId?.(),sha=/^m:([0-9a-f]{64})\.[a-z0-9]+$/i.exec(clip.f)?.[1];
 const at=sourceTime(clip,tempo);
 if(!project||!sha||!at)return;
 const id=key(project,sha);
 const wave=await (cache.get(id)||remember(id,()=>download(host,project,sha)));
 if(!wave||!block.isConnected||host.getProjectId?.()!==project)return;
 const canvas=document.createElement('canvas');
 const width=canvas.width=Math.min(4096,Math.max(1,Math.ceil(block.clientWidth*devicePixelRatio)));
 const half=(canvas.height=120)/2,ctx=canvas.getContext('2d');
 const {low,high,duration}=wave;
 const bin=x=>at((clip.e-clip.s)*x/width)*low.length/duration;
 ctx.fillStyle='rgba(0,0,0,.78)';
 for(let x=0;x<width;x++){
  const start=Math.floor(bin(x)),end=Math.ceil(bin(x+1));
  if(start<0||start>=low.length)continue;
  let min=low[start],max=high[start];
  for(let i=start+1;i<Math.min(end,low.length);i++){
   min=Math.min(min,low[i]);max=Math.max(max,high[i]);
  }
  ctx.fillRect(x,(1-max)*half,1,Math.max(1,(max-min)*half));
 }
 canvas.className='als-wave';canvas.setAttribute('aria-hidden','true');
 block.querySelector('.als-caption')?.replaceWith(canvas);
}
