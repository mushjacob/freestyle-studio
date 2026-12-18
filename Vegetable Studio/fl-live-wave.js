// Live FL clips refer to immutable room media. Never request a factory
// pack path, a local file name or a peer-provided URL.
const maxBytes=128*1024*1024;
const cache=new Map();
let queue=Promise.resolve();
const key=(project,sha)=>project+':'+sha;

function peaks(audio){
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

function remember(id,task){
 cache.set(id,task);
 if(cache.size>64)cache.delete(cache.keys().next().value);
 return task;
}

// Reuse the audio buffer already decoded for the drop's duration.
export function cacheFlWave(project,sha,audio){
 if(!cache.has(key(project,sha)))remember(key(project,sha),Promise.resolve(peaks(audio)));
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

// Native clips can be visible before upload finishes. Serialize decoding and
// share the pending work across clips, splits and successive room renders.
function load(id,host,project,sha){
 const task=queue.then(async()=>{
  if(cache.get(id)!==task)return;
  const bytes=await download(host,project,sha);
  if(bytes?.byteLength)return peaks(await new OfflineAudioContext(1,1,44100).decodeAudioData(bytes));
 }).catch(()=>null);
 queue=task.then(()=>{});
 return remember(id,task);
}

export async function paintFlWave(el,note,host,project,ref,start,end,width,attempt=0){
 const sha=/^m:([0-9a-f]{64})\.[a-z0-9]+$/i.exec(ref)?.[1]?.toLowerCase();
 if(!sha||!project||host?.getProjectId?.()!==project||!(end>start))return;
 const id=key(project,sha),task=cache.get(id)||load(id,host,project,sha);
 const wave=await task;
 if(!el.isConnected||host.getProjectId()!==project)return;
 if(!wave){
  if(cache.get(id)===task)cache.delete(id);
  if(attempt<3)setTimeout(()=>{
   if(el.isConnected)paintFlWave(el,note,host,project,ref,start,end,width,attempt+1);
  },1000*3**attempt);
  return;
 }
 const {low,high,duration}=wave;
 if(start>=duration)return;
 const canvas=el.ownerDocument.createElement('canvas');
 canvas.className='fl-take-wave';
 canvas.width=Math.max(1,Math.min(8192,Math.ceil(width*(globalThis.devicePixelRatio||1))));
 canvas.height=100;
 const ctx=canvas.getContext('2d');
 if(!ctx)return;
 ctx.fillStyle='#d4edf6';
 const origin=start*low.length/duration,step=(end-start)*low.length/duration/canvas.width;
 for(let x=0;x<canvas.width;x++){
  const limit=Math.min(low.length,Math.ceil(origin+(x+1)*step));
  const first=Math.floor(origin+x*step);
  if(first>=low.length)break;
  let min=0,max=0;
  for(let i=first;i<limit;i++){
   min=Math.min(min,low[i]);max=Math.max(max,high[i]);
  }
  ctx.fillRect(x,49-max*48,1,2+(max-min)*48);
 }
 note.remove();
 el.append(canvas);
}
