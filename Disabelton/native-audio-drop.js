// Use the same verified sync blob contract as Vegetable Studio's fl-audio-drop.
// Publish the native edit only when the project can fetch these exact bytes.
const int=Number.isSafeInteger,fail=message=>new Error(message);
const BLOCK=4<<20;
const blockId=index=>btoa(`block-${String(index).padStart(8,'0')}`);
async function json(response){try{return await response.json();}catch{return null;}}
/** Puts the file where desktop members of the project can fetch it by its hash (the session's live media):
 * `POST /api/v1/sync/projects/{id}/media {sha256, size, ext}` answers `stored` or `missing`; a missing file is uploaded
 * (`POST blobs/{sha}/uploads {size}` gives a signed storage URL, `PUT` there, `POST blobs/{sha}/commit`, then
 * `GET blobs/{sha}` until `stored`) and listed again. Returns `{state: 'stored'}` or
 * `{state: 'unavailable', reason}`; never throws (the caller decides what a file FL cannot fetch means).
 * `apiFetch(path, init)` is the host's authenticated fetch; `put(url, init)` reaches storage (plain fetch). */
export async function publishMedia({apiFetch,put=(url,init)=>globalThis.fetch(url,init),projectId,file,sha256,ext,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)),verifyTries=40}){
 const root='/api/v1/sync/',post=(path,body)=>apiFetch(root+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body??{})});
 const unavailable=reason=>({state:'unavailable',reason});
 try{
  const list=async()=>{const response=await post(`projects/${encodeURIComponent(projectId)}/media`,{sha256,size:file.size,ext});return response.ok?(await json(response))?.state??null:`http_${response.status}`;};
  let state=await list();if(state==='stored')return{state:'stored',uploaded:false};if(state!=='missing')return unavailable(state||'no_answer');
  const opened=await post(`blobs/${sha256}/uploads`,{size:file.size});if(!opened.ok)return unavailable(`upload_http_${opened.status}`);
  const session=await json(opened)||{};
  if(session.state!=='stored'&&session.state!=='verifying'){
   const url=typeof session.uploadUrl==='string'?session.uploadUrl:null;if(!url||new URL(url).protocol!=='https:')return unavailable('no_upload_url');
   const size=file.size,block=Math.max(64<<10,int(session.blockSizeBytes)?session.blockSizeBytes:BLOCK),checked=response=>{if(!response.ok)throw fail(`storage_${response.status}`,'storage');};
   if(size<=block)checked(await put(url,{method:'PUT',credentials:'omit',redirect:'error',headers:{'x-ms-blob-type':'BlockBlob','Content-Type':'application/octet-stream'},body:file}));
   else{
    const ids=[],at=new URL(url);
    for(let index=0,offset=0;offset<size;index++,offset+=block){const id=blockId(index),target=new URL(at);target.searchParams.set('comp','block');target.searchParams.set('blockid',id);ids.push(id);checked(await put(target.href,{method:'PUT',credentials:'omit',redirect:'error',headers:{'Content-Type':'application/octet-stream'},body:file.slice(offset,Math.min(size,offset+block))}));}
    const target=new URL(at);target.searchParams.set('comp','blocklist');
    checked(await put(target.href,{method:'PUT',credentials:'omit',redirect:'error',headers:{'Content-Type':'application/xml','x-ms-blob-content-type':'application/octet-stream'},body:`<?xml version="1.0" encoding="utf-8"?><BlockList>${ids.map(id=>`<Latest>${id}</Latest>`).join('')}</BlockList>`}));
   }
   const committed=await post(`blobs/${sha256}/commit`);if(!committed.ok)return unavailable(`commit_http_${committed.status}`);
   session.state=(await json(committed))?.state;
  }
  // The server reads the file back and checks its hash before it counts.
  for(let tries=0,wait=250;session.state!=='stored';tries++){
   if(tries>=verifyTries)return unavailable('verification_timeout');
   await sleep(wait);wait=Math.min(3000,wait*1.5);
   const status=await apiFetch(`${root}blobs/${sha256}`,{method:'GET'});if(!status.ok)return unavailable(`verify_http_${status.status}`);
   const body=await json(status)||{};if(body.state==='rejected')return unavailable(`rejected_${body.reason||'unknown'}`);session.state=body.state;
  }
  state=await list();return state==='stored'?{state:'stored',uploaded:true}:unavailable(state||'no_answer');
 }catch(error){return unavailable('upload_failed');}
}

const extensions='.wav,.aiff,.aif,.mp3,.m4a,.ogg,.flac,.aac';
const busy=new WeakSet();
const round=x=>Math.round(x*10000)/10000;

// Preserve uncompressed WAV and AIFF bytes, sample rate and frame count.
function pcmInfo(data,ext){
 const v=new DataView(data),tag=i=>String.fromCharCode(...new Uint8Array(data,i,4));
 if(data.byteLength<12)return null;
 const wav=ext==='wav'&&tag(0)==='RIFF'&&tag(8)==='WAVE';
 if(!wav&&!(['aif','aiff'].includes(ext)&&tag(0)==='FORM'&&tag(8)==='AIFF'))return null;
 let sr,stride;
 for(let i=12;i+8<=v.byteLength;){
  const chunk=tag(i),size=v.getUint32(i+4,wav),p=i+8;
  if(size>v.byteLength-p)return null;
  if(wav&&chunk==='fmt '&&size>=16&&[1,3].includes(v.getUint16(p,true))){
   sr=v.getUint32(p+4,true);stride=v.getUint16(p+12,true);
  }
  if(wav&&chunk==='data'&&sr&&stride&&size>0&&size%stride===0)return {sr,frames:size/stride};
  if(!wav&&chunk==='COMM'&&size>=18){
   sr=Math.round(v.getUint32(p+10)*2**(v.getUint16(p+8)-16383-31));
   const frames=v.getUint32(p+2);
   if(sr>0&&sr<=768000&&frames)return {sr,frames};
  }
  i=p+size+(size&1);
 }
 return null;
}

// Compressed containers differ in decoder delay between hosts. Materialize the
// decoded signal as PCM so that both clip boundaries describe the same samples.
async function prepare(file){
 const name=file.name.split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g,'').trim();
 const ext=name.split('.').pop().toLowerCase();
 if(!file.size||!extensions.split(',').includes('.'+ext))throw fail('Choose a supported audio file.');
 const data=await file.arrayBuffer(),info=pcmInfo(data,ext);
 if(info)return {...info,data,file,name,ext};
 const buffer=await new OfflineAudioContext(1,1,48000).decodeAudioData(data);
 const {length:frames,sampleRate:sr,numberOfChannels:count}=buffer;
 if(!frames||count>2||frames*count*3>0xffffffff-36)throw fail('Use a mono or stereo WAV file.');
 const bytes=new ArrayBuffer(44+frames*count*3),view=new DataView(bytes);
 const text=(p,s)=>[...s].forEach((c,i)=>view.setUint8(p+i,c.charCodeAt(0)));
 const u16=(p,v)=>view.setUint16(p,v,true),u32=(p,v)=>view.setUint32(p,v,true);
 text(0,'RIFF');u32(4,bytes.byteLength-8);text(8,'WAVEfmt ');u32(16,16);u16(20,1);u16(22,count);
 u32(24,sr);u32(28,sr*count*3);u16(32,count*3);u16(34,24);text(36,'data');u32(40,bytes.byteLength-44);
 for(let i=0;i<count;i++){
  const channel=buffer.getChannelData(i);
  for(let j=0,p=44+i*3;j<frames;j++,p+=count*3){
   const n=Math.max(-8388608,Math.min(8388607,Math.round(channel[j]*8388608)));
   view.setUint8(p,n);view.setUint8(p+1,n>>8);view.setUint8(p+2,n>>16);
  }
 }
 return {data:bytes,sr,frames,name:name.replace(/\.[^.]+$/,'.wav'),ext:'wav',file:new Blob([bytes],{type:'audio/wav'})};
}

function clipOp({daw,trackId,beat,state,bpm,media,id}){
 const {sr,frames,name,ref}=media,seconds=frames/sr,beats=seconds*bpm/60;
 if(!Number.isFinite(beat)||beat<0||!Number.isFinite(beats)||beats<=0)throw fail('Wait for a timeline position and tempo.');
 const fn=name.length>120?name.slice(-120):name;
 const occupied=()=>{throw fail('Choose empty space on an audio track. No existing clip was replaced.');};
 if(daw==='logic'){
  const ppq=state['lg/ppq'];
  if(!int(ppq)||ppq<1)throw fail('Wait for the Logic Pro clock.');
  const t=Math.round(beat*ppq),l=Math.max(1,Math.round(beats*ppq)),key='lg/rg/'+id;
  if(state[key]||Object.entries(state).some(([k,c])=>k.startsWith('lg/rg/')&&c?.tr===trackId&&c.t<t+l&&c.t+c.l>t))occupied();
  return [key,{k:'a',tr:trackId,t,l,bpm,o:0,frames,sr,f:ref,fn,n:fn}];
 }
 const prefix='al/a/'+trackId+'/',s=round(beat),e=round(beat+beats);
 if(s>=e||round(seconds)<=0)throw fail('The audio file is too short for Live.');
 if(state[prefix+id]||Object.entries(state).some(([k,c])=>k.startsWith(prefix)&&!c?.ln&&c?.s<e&&c.e>s))occupied();
 return [prefix+id,{k:'a',s,e,f:ref,fn,w:0,l:0,ls:0,sm:0,le:round(seconds)}];
}

function capture({getLive,getHost,trackId,daw,beatAt,assertSession},event){
 const live=getLive(),controller=live?.controller,host=getHost(),projectId=host?.getProjectId?.(),beat=beatAt(event);
 if(!projectId||!host?.apiFetch||!controller||!live.canEdit)throw fail('Connect to an editable desktop session to add audio.');
 const self=host.dawRoom?.selfId?.();
 return media=>{
  assertSession?.();
  const current=getHost();
  if(getLive()!==live||live.controller!==controller||!live.canEdit||current?.getProjectId?.()!==projectId||current?.dawRoom?.selfId?.()!==self)
   throw fail('The desktop session changed during import. Drop the file again.');
  const state=live.state(),track=state[(daw==='logic'?'lg/tk/':'al/t/')+trackId];
  if(track?.k!==(daw==='logic'?'audio':'a'))throw fail('Choose an existing audio track.');
  return {daw,trackId,beat,media,live,host,projectId,state,bpm:state.tempo??live.positionAt()?.bpm};
 };
}

async function insert(file,check,notice,onMedia){
 const {live,host,projectId,daw}=check();
 if(busy.has(live))throw fail('Wait for the current audio upload to finish.');
 busy.add(live);
 try{
  notice('Preparing audio…');
  const media=await prepare(file);
  media.sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',media.data)),b=>b.toString(16).padStart(2,'0')).join('');
  media.ref='m:'+media.sha256+'.'+media.ext;
  const id=crypto.randomUUID().replaceAll('-','').slice(0,daw==='logic'?12:8);
  clipOp({...check(media),id});
  notice('Uploading audio…');
  const result=await publishMedia({apiFetch:(...args)=>{check();return host.apiFetch(...args);},put:(url,init)=>{check();return globalThis.fetch(url,init);},projectId,...media});
  if(result.state!=='stored')throw fail('The project could not verify this audio upload ('+result.reason+'). No clip was added.');
  const op=clipOp({...check(media),id});
  onMedia?.(projectId,media);
  if(!live.sendOps([op]))throw fail('The desktop connection closed before the clip could be sent.');
  notice('Audio sent to '+(daw==='logic'?'Logic Pro':'Live')+'.');
 }finally{busy.delete(live);}
}

export function pickNativeAudio(options){
 const {notice}=options;
 try{
  const check=capture(options);check();
  const input=document.createElement('input');input.type='file';input.accept=extensions;
  input.onchange=()=>{if(input.files?.length)insert(input.files[0],check,notice,options.onMedia).catch(error=>notice(error.message));};
  input.click();
 }catch(error){notice(error.message);}
}

export function bindNativeAudioDrop(lane,options){
 lane.dataset.nativeAudioDrop='true';lane.title='Drop an audio file here';
 const receive=event=>{
  if(!Array.from(event.dataTransfer?.types||[]).includes('Files'))return;
  event.preventDefault();event.stopPropagation();
  if(event.type!=='drop'){event.dataTransfer.dropEffect='copy';return;}
  const files=event.dataTransfer.files,{notice}=options;
  if(files.length!==1)return notice('Drop one audio file at a time.');
  try{insert(files[0],capture(options,event),notice,options.onMedia).catch(error=>notice(error.message));}
  catch(error){notice(error.message);}
 };
 for(const name of ['dragenter','dragover','drop'])lane.addEventListener(name,receive);
}

export function prepareRecordedAudio(live,trackId,notice,assertSession){
 const options={assertSession,getLive:()=>live,getHost:freestyleHostForTake,trackId,daw:'ableton',beatAt:()=>live.positionAt()?.beat};
 // Pin the room before the permission sheet. The live controller can
 // be reused when switching projects while the browser waits for consent.
 const owner=live.controller,host=freestyleHostForTake(),projectId=host?.getProjectId?.(),self=host?.dawRoom?.selfId?.();
 if(!projectId||!owner||!live.connected||!live.canEdit)throw Error('Connect to an editable desktop session to record.');
 return ()=>{
  const current=freestyleHostForTake();
  if(!live.connected||owner!==live.controller||current?.getProjectId?.()!==projectId||current?.dawRoom?.selfId?.()!==self)
   throw Error('Desktop session changed.');
  const check=capture(options);
  const {beat}=check();
  if(!Number.isFinite(beat))throw Error('Wait for the desktop playhead.');
  // The recorder already holds these verified bytes: draw the take from them.
  return file=>insert(file,check,notice,cacheUploadedWave);
 };
}
import {freestyleHost as freestyleHostForTake} from './freestyle-host-transport.js';
import {cacheUploadedWave} from './abl-live-wave.js';
