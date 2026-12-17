/** An audio file dropped on FL Studio's Playlist: the room keys, the session media and the paired upload (fl-audio-drop.js). */
import test from 'node:test';
import assert from 'node:assert/strict';
import {flAudioDropOps,flDropRollbackOps,flMediaRef,flMediaExtension,flMediaName,sha256Hex,publishFlMedia,uploadFlPairedAudio,bytesBase64} from './fl-audio-drop.js';
import {flRoomChannelCount,flMutedTracks,flTrackMuteOps} from './fl-room.js';

const sha='ab'.repeat(32);
const answer=(status,body)=>({ok:status>=200&&status<300,status,json:async()=>body});

test('the dropped file becomes the next free channel and a clip on the track under the pointer',()=>{
 // FL reports 6 channels; channel 6 was added by a sample key the count has not caught up with.
 const state={'ch/count':6,'ch/5/name':'loop','cs/6':{f:'m:'+'cd'.repeat(32)+'.wav',k:'sampler'},'pl/3/f1':{a:5,s:0,l:384}};
 assert.equal(flRoomChannelCount(state),7);
 const made=flAudioDropOps(state,{sha256:sha,ext:'wav',name:'/tmp/Vocal take.wav',playlistTrack:3,startTick:767.6,lengthTicks:1536.9,id:'s-0123456789abcdef'});
 assert.equal(made.channel,7);assert.equal(made.key,'pl/3/s-0123456789abcdef');
 assert.deepEqual(made.ops,[['cs/7',{f:`m:${sha}.wav`,k:'audio_clip',n:'Vocal take.wav'}],['pl/3/s-0123456789abcdef',{a:7,s:768,l:1537}]]);
 // The channel key comes first: FL makes the clip from a channel it already has.
 assert.equal(made.ops[0][0].startsWith('cs/'),true);
});

test('a drop that FL could not place is refused before anything is sent',()=>{
 const ok={sha256:sha,ext:'wav',name:'a.wav',playlistTrack:1,startTick:0,lengthTicks:96,id:'s-abcd'};
 assert.throws(()=>flAudioDropOps({},{...ok,playlistTrack:0}),/Playlist track/);
 assert.throws(()=>flAudioDropOps({},{...ok,playlistTrack:501}),/Playlist track/);
 assert.throws(()=>flAudioDropOps({},{...ok,lengthTicks:0}),/start and a length/);
 assert.throws(()=>flAudioDropOps({},{...ok,sha256:'nope'}),/content hash/);
 assert.throws(()=>flAudioDropOps({'pl/1/s-abcd':{a:0,s:0,l:1}},ok),error=>error.code==='fl_room_clip_conflict');
 assert.equal(flAudioDropOps({},ok).channel,0);
});

test('media references and names',async()=>{
 assert.equal(flMediaRef(sha,'flac'),`m:${sha}.flac`);
 assert.equal(flMediaExtension('Take 1.WAV'),'wav');assert.equal(flMediaExtension('notes.txt'),null);assert.equal(flMediaExtension('noext'),null);
 assert.equal(flMediaName('C:\\Samples\\kick\u0007.wav'),'kick.wav');assert.equal(flMediaName(''),null);
 assert.equal(await sha256Hex(new TextEncoder().encode('abc')),'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
 assert.equal(bytesBase64(new TextEncoder().encode('hello')),'aGVsbG8=');
});

test('a file the session already holds is only listed',async()=>{
 const calls=[];
 const result=await publishFlMedia({projectId:'p1',file:{size:10},sha256:sha,ext:'wav',apiFetch:async(path,init)=>{calls.push([init.method,path,init.body]);return answer(200,{state:'stored'});}});
 assert.deepEqual(result,{state:'stored',uploaded:false});
 assert.deepEqual(calls,[['POST','/api/v1/sync/projects/p1/media',JSON.stringify({sha256:sha,size:10,ext:'wav'})]]);
});

test('a missing file is uploaded to the signed URL, committed, checked and listed again',async()=>{
 const calls=[],puts=[];let listed=0,checks=0;
 const apiFetch=async(path,init)=>{
  calls.push(`${init.method} ${path}`);
  if(path.endsWith('/media'))return answer(listed++?200:202,{state:listed>1?'stored':'missing'});
  if(path.endsWith('/uploads'))return answer(200,{state:'open',uploadUrl:'https://storage.example/blob?sig=1',blockSizeBytes:4<<20});
  if(path.endsWith('/commit'))return answer(202,{state:'verifying'});
  return answer(200,{state:checks++?'stored':'verifying'});
 };
 const file={size:100};
 const result=await publishFlMedia({projectId:'p1',file,sha256:sha,ext:'wav',apiFetch,put:async(url,init)=>{puts.push([url,init.method,init.headers['x-ms-blob-type'],init.body===file]);return answer(201,null);},sleep:async()=>{}});
 assert.deepEqual(result,{state:'stored',uploaded:true});
 assert.deepEqual(puts,[['https://storage.example/blob?sig=1','PUT','BlockBlob',true]]);
 assert.deepEqual(calls,['POST /api/v1/sync/projects/p1/media',`POST /api/v1/sync/blobs/${sha}/uploads`,`POST /api/v1/sync/blobs/${sha}/commit`,`GET /api/v1/sync/blobs/${sha}`,`GET /api/v1/sync/blobs/${sha}`,'POST /api/v1/sync/projects/p1/media']);
});

test('a large file goes up in blocks with a block list',async()=>{
 const puts=[];let listed=0;const slices=[];
 const file={size:150_000,slice:(from,to)=>{slices.push([from,to]);return `part ${from}-${to}`;}};
 const apiFetch=async path=>path.endsWith('/media')?answer(listed++?200:202,{state:listed>1?'stored':'missing'}):path.endsWith('/uploads')?answer(200,{uploadUrl:'https://storage.example/blob?sig=1',blockSizeBytes:65536}):answer(200,{state:'stored'});
 const result=await publishFlMedia({projectId:'p1',file,sha256:sha,ext:'wav',apiFetch,put:async(url,init)=>{puts.push([new URL(url).searchParams.get('comp'),new URL(url).searchParams.get('blockid'),init.body]);return answer(201,null);},sleep:async()=>{}});
 assert.equal(result.state,'stored');
 assert.deepEqual(slices,[[0,65536],[65536,131072],[131072,150000]]);
 assert.deepEqual(puts.map(put=>put[0]),['block','block','block','blocklist']);
 assert.equal(puts[0][1],btoa('block-00000000'));
 assert.match(puts[3][2],new RegExp(`<Latest>${btoa('block-00000002')}</Latest></BlockList>$`));
});

test('a server without session media, or a failed upload, says so instead of throwing',async()=>{
 assert.deepEqual(await publishFlMedia({projectId:'p1',file:{size:1},sha256:sha,ext:'wav',apiFetch:async()=>answer(404,null)}),{state:'unavailable',reason:'http_404'});
 assert.deepEqual(await publishFlMedia({projectId:'p1',file:{size:1},sha256:sha,ext:'wav',apiFetch:async path=>path.endsWith('/media')?answer(202,{state:'missing'}):answer(200,{uploadUrl:'https://storage.example/b'}),put:async()=>answer(403,null),sleep:async()=>{}}),{state:'unavailable',reason:'storage_403'});
 assert.deepEqual(await publishFlMedia({projectId:'p1',file:{size:1},sha256:sha,ext:'wav',apiFetch:async()=>{throw new Error('offline');}}),{state:'unavailable',reason:'offline'});
});

test('the Studio clip is saved paired with FL’s Playlist key, waiting for the room to hear of it',async()=>{
 const bodies=[],headers=[];let tries=0;
 const saved=await uploadFlPairedAudio({projectId:'p1',key:'pl/3/s-0123',filename:'Vocal take.wav',bytes:new TextEncoder().encode('hello'),idempotencyKey:'fl-drop-1234',sleep:async()=>{},
  apiFetch:async(path,init)=>{assert.equal(path,'/api/v1/media/upload');bodies.push(JSON.parse(init.body));headers.push(init.headers['Idempotency-Key']);return tries++<2?answer(409,{error:{code:'daw_clip_not_in_room'}}):answer(201,{clipId:'clip-1',laneId:'lane-9'});}});
 assert.deepEqual(saved,{clipId:'clip-1',laneId:'lane-9'});assert.equal(tries,3);
 assert.deepEqual(bodies[0],{base64:'aGVsbG8=',project_id:'p1',kind:'audio',daw_clip_key:'pl/3/s-0123',filename:'Vocal take.wav'});
 assert.deepEqual(headers,['fl-drop-1234','fl-drop-1234','fl-drop-1234']);
 await assert.rejects(uploadFlPairedAudio({projectId:'p1',key:'pl/3/s-0123',filename:'a.wav',bytes:new Uint8Array(1),sleep:async()=>{},apiFetch:async()=>answer(413,{error:{code:'file_too_large',message:'Too large.'}})}),error=>error.status===413&&error.code==='file_too_large'&&error.message==='Too large.');
 await assert.rejects(uploadFlPairedAudio({projectId:'p1',key:'pl/3/s-0123',filename:'a.wav',bytes:new Uint8Array(1),tries:2,sleep:async()=>{},apiFetch:async()=>answer(409,{error:{code:'daw_clip_not_in_room'}})}),error=>error.code==='daw_clip_not_in_room');
 await assert.rejects(uploadFlPairedAudio({projectId:'p1',key:'cs/3',filename:'a.wav',bytes:new Uint8Array(1),apiFetch:async()=>answer(201,{})}),/Playlist key/);
});

test('a Playlist track mute writes the whole list of muted tracks',()=>{
 assert.deepEqual([...flMutedTracks({'pt/muted':[5,2,'x',0,2]})],[5,2]);assert.deepEqual([...flMutedTracks({})],[]);
 assert.deepEqual(flTrackMuteOps({'pt/muted':[5,2]},3),[['pt/muted',[2,3,5]]]);
 assert.deepEqual(flTrackMuteOps({'pt/muted':[5,2]},5),[['pt/muted',[2]]]);
 assert.deepEqual(flTrackMuteOps({'pt/muted':[2]},2),[['pt/muted',[]]]);
 assert.deepEqual(flTrackMuteOps({},4,true),[['pt/muted',[4]]]);assert.deepEqual(flTrackMuteOps({'pt/muted':[4]},4,true),[['pt/muted',[4]]]);assert.deepEqual(flTrackMuteOps({'pt/muted':[4]},7,false),[['pt/muted',[4]]]);
 assert.throws(()=>flTrackMuteOps({},0),/Playlist track/);
});
test('an ambiguous upload retries with its original key and cannot erase the live clip',async()=>{
 const made=flAudioDropOps({},{sha256:sha,ext:'wav',name:'a.wav',playlistTrack:2,startTick:0,lengthTicks:96,id:'s-abcd'});
 const room=Object.fromEntries(made.ops),keys=[];
 const request={projectId:'p1',key:made.key,filename:'a.wav',bytes:new Uint8Array(1),idempotencyKey:'stable',sleep:async()=>{}};
 await assert.rejects(uploadFlPairedAudio({...request,apiFetch:async(_,init)=>{
  keys.push(init.headers['Idempotency-Key']);if(keys.length===1)throw new Error('offline');return answer(403,{});
 }}),error=>{assert.deepEqual(flDropRollbackOps(room,made,error),[]);return error.operationUncertain;});
 assert.deepEqual(keys,['stable','stable']);
 const refusal={status:413};
 assert.deepEqual(flDropRollbackOps(room,made,refusal),[[made.key,null],['cs/0',null]]);
 assert.deepEqual(flDropRollbackOps({...room,'pl/4/other':{a:0}},made,refusal),[[made.key,null]]);
 assert.deepEqual(flDropRollbackOps({...room,'cs/0':{f:'other'}},made,refusal),[]);
 assert.deepEqual(flDropRollbackOps({...room,[made.key]:null},made,refusal),[]);
 for(const status of [408,409,500,504])assert.deepEqual(flDropRollbackOps(room,made,{status}),[]);
});
