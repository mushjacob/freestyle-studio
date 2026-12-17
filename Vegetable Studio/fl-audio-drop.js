/** An audio file dropped on FL Studio's Playlist from the page (docs/HOST_CONTRACT.md, "Live DAW room").
 *
 * FL Studio members make an audio clip from two room keys, in this order:
 *
 *  - `cs/<channel>` = `{f: "m:<sha256>.<ext>", k: "audio_clip", n: <file name>}`: the new Channel Rack channel and its
 *    file. `<channel>` must be the next free channel index (an index FL already has would replace that channel's
 *    sample). `f` names the file by its content; an FL member fetches it from the session's live media
 *    (`GET /api/v1/sync/blobs/<sha256>/content`), so the file is put there first (`publishFlMedia`).
 *  - `pl/<track>/<id>` = `{a: <channel>, s: <start tick>, l: <length ticks>}`: the clip on FL's Playlist track.
 *
 *
 * The Studio's own clip is then made by `POST /api/v1/media/upload` with `daw_clip_key: "pl/<track>/<id>"`
 * (`uploadFlPairedAudio`): Freestyle saves the file as the clip paired with that room key, on the channel's lane, at
 * FL's start. Uploading without the key and publishing the keys afterwards would leave FL's clip unpaired, and a
 * desktop member then uploads the same audio a second time.
 *
 * Everything here is pure except `publishFlMedia` and `uploadFlPairedAudio`, which talk to Freestyle through the
 * fetch they are given.
 */
import {flRoomChannelCount} from './fl-room.js';

const int=value=>Number.isSafeInteger(value);
const fail=(message,code='fl_audio_drop_invalid')=>Object.assign(new Error(message),{code});
const AUDIO_EXTENSIONS=new Set(['wav','mp3','m4a','aac','flac','aif','aiff','ogg']);

/** The file's extension as FL members name media (`wav`, `mp3`, ...), or null for a file FL cannot take. */
export function flMediaExtension(name){const ext=typeof name==='string'?/\.([A-Za-z0-9]{1,8})$/.exec(name)?.[1]?.toLowerCase():null;return ext&&AUDIO_EXTENSIONS.has(ext)?ext:null;}
/** `m:<sha256>.<ext>`: how the room names a file by its content. */
export function flMediaRef(sha256,ext){
 if(typeof sha256!=='string'||!/^[0-9a-f]{64}$/.test(sha256))throw fail('The audio file has no content hash.');
 if(typeof ext!=='string'||!/^[a-z0-9]{1,8}$/.test(ext))throw fail('FL Studio cannot take this kind of audio file.');
 return `m:${sha256}.${ext}`;
}
/** Lowercase hex SHA-256 of bytes (ArrayBuffer or typed array). */
export async function sha256Hex(bytes,{subtle=globalThis.crypto?.subtle}={}){
 if(!subtle?.digest)throw fail('This browser cannot hash the audio file.','fl_audio_drop_no_hash');
 return [...new Uint8Array(await subtle.digest('SHA-256',bytes))].map(byte=>byte.toString(16).padStart(2,'0')).join('');
}
/** The file name FL shows for the channel: no path, no control characters, at most 128 characters. */
export function flMediaName(name){const clean=String(name??'').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,128);return clean||null;}

/** Ops that add a dropped audio file to FL Studio: its channel (the next free index) and its Playlist clip.
 * `state` is the room's picture; `playlistTrack` FL's 1-based track; ticks are FL's (`ppq` per beat).
 * Returns `{channel, key, ops}`. */
export function flAudioDropOps(state,{sha256,ext,name,playlistTrack,startTick,lengthTicks,id}){
 if(!int(playlistTrack)||playlistTrack<1||playlistTrack>500)throw fail('Choose an FL Studio Playlist track (1 to 500) for the audio clip.');
 if(typeof id!=='string'||!/^[A-Za-z0-9_-]{4,64}$/.test(id))throw fail('The audio clip needs an id.');
 if(!Number.isFinite(startTick)||startTick<0||!Number.isFinite(lengthTicks)||!(lengthTicks>0))throw fail('The audio clip needs a start and a length.');
 const key=`pl/${playlistTrack}/${id}`;if(state?.[key]!=null)throw fail('FL Studio already has a clip with this id on that track.','fl_room_clip_conflict');
 const channel=flRoomChannelCount(state),label=flMediaName(name);
 return{channel,key,ops:[[`cs/${channel}`,{f:flMediaRef(sha256,ext),k:'audio_clip',...(label?{n:label}:{})}],[key,{a:channel,s:Math.round(startTick),l:Math.max(1,Math.round(lengthTicks))}]]};
}

/** A late refusal may arrive after another member moved the clip, replaced its sample or
 * reused the channel. Only undo a definite refusal of a drop we still recognize in full. */
export function flDropRollbackOps(state,made,error){
 const status=error?.status;
 if(!int(status)||status<400||status>=500||status===408||status===409&&error.code!=='daw_clip_not_in_room'||error.operationUncertain)return [];
 for(const [key,expected] of made.ops){
  const current=state?.[key];
  if(!current||Object.keys(current).length!==Object.keys(expected).length||Object.keys(expected).some(field=>expected[field]!==current[field]))return [];
 }
 const shared=Object.entries(state).some(([key,value])=>key!==made.key&&key.startsWith('pl/')&&value?.a===made.channel);
 return shared?[[made.key,null]]:[[made.key,null],[`cs/${made.channel}`,null]];
}

const BLOCK=4<<20;
const blockId=index=>btoa(`block-${String(index).padStart(8,'0')}`);
async function json(response){try{return await response.json();}catch{return null;}}
/** Puts the file where FL Studio members of the project can fetch it by its hash (the session's live media):
 * `POST /api/v1/sync/projects/{id}/media {sha256, size, ext}` answers `stored` or `missing`; a missing file is uploaded
 * (`POST blobs/{sha}/uploads {size}` gives a signed storage URL, `PUT` there, `POST blobs/{sha}/commit`, then
 * `GET blobs/{sha}` until `stored`) and listed again. Returns `{state: 'stored'}` or
 * `{state: 'unavailable', reason}`; never throws (the caller decides what a file FL cannot fetch means).
 * `apiFetch(path, init)` is the host's authenticated fetch; `put(url, init)` reaches storage (plain fetch). */
export async function publishFlMedia({apiFetch,put=(url,init)=>globalThis.fetch(url,init),projectId,file,sha256,ext,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)),verifyTries=40}){
 const root='/api/v1/sync/',post=(path,body)=>apiFetch(root+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body??{})});
 const unavailable=reason=>({state:'unavailable',reason});
 try{
  const list=async()=>{const response=await post(`projects/${encodeURIComponent(projectId)}/media`,{sha256,size:file.size,ext});return response.ok?(await json(response))?.state??null:`http_${response.status}`;};
  let state=await list();if(state==='stored')return{state:'stored',uploaded:false};if(state!=='missing')return unavailable(state||'no_answer');
  const opened=await post(`blobs/${sha256}/uploads`,{size:file.size});if(!opened.ok)return unavailable(`upload_http_${opened.status}`);
  const session=await json(opened)||{};
  if(session.state!=='stored'&&session.state!=='verifying'){
   const url=typeof session.uploadUrl==='string'?session.uploadUrl:null;if(!url)return unavailable('no_upload_url');
   const size=file.size,block=Math.max(64<<10,int(session.blockSizeBytes)?session.blockSizeBytes:BLOCK),checked=response=>{if(!response.ok)throw fail(`storage_${response.status}`,'storage');};
   if(size<=block)checked(await put(url,{method:'PUT',headers:{'x-ms-blob-type':'BlockBlob','Content-Type':'application/octet-stream'},body:file}));
   else{
    const ids=[],at=new URL(url);
    for(let index=0,offset=0;offset<size;index++,offset+=block){const id=blockId(index),target=new URL(at);target.searchParams.set('comp','block');target.searchParams.set('blockid',id);ids.push(id);checked(await put(target.href,{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body:file.slice(offset,Math.min(size,offset+block))}));}
    const target=new URL(at);target.searchParams.set('comp','blocklist');
    checked(await put(target.href,{method:'PUT',headers:{'Content-Type':'application/xml','x-ms-blob-content-type':'application/octet-stream'},body:`<?xml version="1.0" encoding="utf-8"?><BlockList>${ids.map(id=>`<Latest>${id}</Latest>`).join('')}</BlockList>`}));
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
 }catch(error){return unavailable(String(error?.message||error).slice(0,80));}
}

/** Base64 of bytes, in chunks (a 25 MB file must not be spread into one call). */
export function bytesBase64(bytes){const view=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);let binary='';for(let i=0;i<view.length;i+=8192)binary+=String.fromCharCode(...view.subarray(i,i+8192));return btoa(binary);}
/** Saves the dropped file as the Studio clip paired with FL's Playlist clip `key` (`pl/<track>/<id>`, already in the
 * room). `409 daw_clip_not_in_room` means Freestyle has not heard the room op yet: tried again (`tries` times,
 * `waitMs` apart). The same `idempotencyKey` makes a repeat safe. Returns the answer (`{clipId, laneId, ...}`);
 * throws an Error with `status` and `code` otherwise. */
export async function uploadFlPairedAudio({apiFetch,projectId,key,filename,bytes,idempotencyKey,tries=8,waitMs=700,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}){
 if(typeof key!=='string'||!/^pl\/\d+\/[A-Za-z0-9_-]+$/.test(key))throw fail('The audio clip has no FL Studio Playlist key.');
 const body=JSON.stringify({base64:bytesBase64(bytes),project_id:projectId,kind:'audio',daw_clip_key:key,filename:String(filename||'audio').slice(0,160)});
 let uncertain=false;
 for(let attempt=0;;attempt++){
  let response;
  try{response=await apiFetch('/api/v1/media/upload',{method:'POST',headers:{'Content-Type':'application/json',...(idempotencyKey?{'Idempotency-Key':idempotencyKey}:{})},body});}
  catch(error){
   if(error?.name==='AbortError')throw error;
   if(!uncertain&&idempotencyKey&&attempt+1<tries){uncertain=true;await sleep(waitMs);continue;}
   throw Object.assign(new Error('Could not confirm the audio upload. Check the Playlist before dropping the file again.'),{operationUncertain:true,cause:error});
  }
  const data=await json(response);
  if(response.ok)return data||{};
  const code=data?.error?.code||data?.code||(typeof data?.error==='string'?data.error:null)||`http_${response.status}`;
  if(!uncertain&&idempotencyKey&&response.status>=500&&attempt+1<tries){uncertain=true;await sleep(waitMs);continue;}
  if(response.status===409&&code==='daw_clip_not_in_room'&&attempt+1<tries){await sleep(waitMs);continue;}
  throw Object.assign(new Error(data?.error?.message||data?.message||`Freestyle did not save the audio clip (${code}).`),{status:response.status,code,operationUncertain:uncertain||response.status>=500||response.status===408});
 }
}
