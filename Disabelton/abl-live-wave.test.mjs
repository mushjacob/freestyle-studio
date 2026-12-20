import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {paintLiveWave,cacheUploadedWave} from './abl-live-wave.js';

// Synthetic mono 16-bit audio at 8 kHz: one second of a 200 Hz sine at `level`.
const samples=(level,salt)=>Array.from({length:8000},(_,i)=>Math.round(32767*level*Math.sin(i*Math.PI/20+salt)));
function wav(level,salt=0){
 const pcm=samples(level,salt),v=new DataView(new ArrayBuffer(44+pcm.length*2));
 const text=(at,s)=>[...s].forEach((c,i)=>v.setUint8(at+i,c.charCodeAt(0)));
 text(0,'RIFF');v.setUint32(4,36+pcm.length*2,true);text(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);
 v.setUint32(24,8000,true);v.setUint32(28,16000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);text(36,'data');v.setUint32(40,pcm.length*2,true);
 pcm.forEach((x,i)=>v.setInt16(44+2*i,x,true));
 return v.buffer;
}
function aiff(level,salt=0){
 const pcm=samples(level,salt),v=new DataView(new ArrayBuffer(54+pcm.length*2));
 const text=(at,s)=>[...s].forEach((c,i)=>v.setUint8(at+i,c.charCodeAt(0)));
 text(0,'FORM');v.setUint32(4,46+pcm.length*2);text(8,'AIFFCOMM');v.setUint32(16,18);v.setUint16(20,1);v.setUint32(22,pcm.length);v.setUint16(26,16);
 v.setUint16(28,16383+12);v.setUint32(30,8000*2**19);text(38,'SSND');v.setUint32(42,8+pcm.length*2);
 pcm.forEach((x,i)=>v.setInt16(54+2*i,x));
 return v.buffer;
}
const ref=(bytes,ext)=>'m:'+createHash('sha256').update(new Uint8Array(bytes)).digest('hex')+'.'+ext;
const clip=f=>({k:'a',f,s:0,e:2,w:0,l:0,ls:0,sm:0,le:1});
// Waits for the retry a timer started: until `done()` holds (downloads and digests finish on other threads, so a
// fixed number of turns is not enough on a slow machine), at most five seconds.
const settle=async done=>{
 const until=Date.now()+5000;
 for(let i=0;done?!done()&&Date.now()<until:i<20;i++)await new Promise(resolve=>setImmediate(resolve));
};

// A lane block, a canvas that records its bars, timers run by hand and a browser that (like Chrome) cannot decode AIFF.
function stage(responses,{slot=false}={}){
 const timers=[],bars=[],requests=[];
 const previous={document:globalThis.document,setTimeout:globalThis.setTimeout,dpr:globalThis.devicePixelRatio,offline:globalThis.OfflineAudioContext};
 globalThis.devicePixelRatio=1;
 globalThis.setTimeout=(fn,ms)=>{if(ms!==20000)timers.push({fn,ms});return 0;};
 globalThis.OfflineAudioContext=class{decodeAudioData(){return Promise.reject(new Error('EncodingError'));}};
 globalThis.document={createElement:()=>({setAttribute(){},getContext:()=>({fillRect:(x,y,w,h)=>bars.push(h)})})};
 const block={isConnected:true,title:'Take',dataset:{},clientWidth:100,painted:0,
  classList:{contains:name=>slot&&name==='als-audio-slot'},
  querySelector:()=>({replaceWith(){block.painted++;}})};
 const host={getProjectId:()=>'project-one',apiFetch:async path=>{
  requests.push(path);const body=responses.shift();
  return body?new Response(body,{status:200}):new Response(null,{status:404});
 }};
 const restore=()=>{
  globalThis.document=previous.document;globalThis.setTimeout=previous.setTimeout;
  globalThis.devicePixelRatio=previous.dpr;globalThis.OfflineAudioContext=previous.offline;
 };
 return {block,host,timers,bars,requests,restore};
}

test('a take stored 40 seconds after its clip key is drawn without another room edit',async()=>{
 const bytes=wav(.5,.1),{block,host,timers,bars,requests,restore}=stage([null,null,null,null,bytes]);
 try{
  await paintLiveWave(block,clip(ref(bytes,'wav')),120,host);
  assert.equal(block.dataset.wave,'waiting');
  const waits=[];
  while(timers.length){const {fn,ms}=timers.shift();waits.push(ms);fn();await settle(()=>timers.length>0||block.dataset.wave!=='waiting');}
  assert.deepEqual(waits,[1000,3000,9000,27000]);
  assert.equal(requests.length,5);
  assert.equal(block.painted,1);assert.equal(block.dataset.wave,'ready');
  assert.ok(!block.title.includes('unavailable'));
  assert.ok(Math.max(...bars)>40,'half-scale audio fills about half of the 120 px canvas');
  assert.ok(Math.abs(Number(block.dataset.wavePeak)-.5)<.01);
 }finally{restore();}
});

test('media that never arrives stops after a bounded number of requests',async()=>{
 const bytes=wav(.5,.2),{block,host,timers,requests,restore}=stage([]);
 try{
  await paintLiveWave(block,clip(ref(bytes,'wav')),120,host);
  let total=0;
  while(timers.length){const {fn,ms}=timers.shift();total+=ms;fn();await settle(()=>timers.length>0||block.dataset.wave!=='waiting');}
  assert.equal(requests.length,9);assert.ok(total<=300000);
  assert.equal(block.dataset.wave,'unavailable');assert.ok(block.title.endsWith('Waveform unavailable'));
 }finally{restore();}
});

test('a clip removed while waiting stops asking',async()=>{
 const bytes=wav(.5,.3),{block,host,timers,requests,restore}=stage([]);
 try{
  await paintLiveWave(block,clip(ref(bytes,'wav')),120,host);
  block.isConnected=false;timers.shift().fn();await settle();
  assert.equal(requests.length,1);assert.equal(timers.length,0);
 }finally{restore();}
});

test('an AIFF take is drawn where the browser cannot decode AIFF',async()=>{
 const bytes=aiff(.5,.4),{block,host,timers,bars,requests,restore}=stage([bytes]);
 try{
  await paintLiveWave(block,clip(ref(bytes,'aif')),120,host);
  assert.equal(timers.length,0);assert.equal(requests.length,1);
  assert.equal(block.painted,1);assert.ok(Math.max(...bars)>40);
  assert.ok(Math.abs(Number(block.dataset.wavePeak)-.5)<.01);
 }finally{restore();}
});

test('verified bytes in an unreadable format are not downloaded again',async()=>{
 const bytes=new TextEncoder().encode('synthetic container the browser cannot decode').buffer;
 const {block,host,timers,requests,restore}=stage([bytes]);
 try{
  await paintLiveWave(block,clip(ref(bytes,'caf')),120,host);
  assert.equal(timers.length,0);assert.equal(requests.length,1);
  assert.equal(block.painted,0);assert.equal(block.dataset.wave,'unavailable');
  assert.ok(block.title.includes('cannot read the audio format'));
 }finally{restore();}
});

test('a quiet take is lifted in a Session slot and stays to scale in the Arrangement',async()=>{
 const bytes=wav(.02,.5),lane=stage([bytes]);
 try{
  await paintLiveWave(lane.block,clip(ref(bytes,'wav')),120,lane.host);
  assert.ok(Math.max(...lane.bars)<4,'two percent of full scale is about 2 of 120 px');
 }finally{lane.restore();}
 const slot=stage([],{slot:true});
 try{
  await paintLiveWave(slot.block,{...clip(ref(bytes,'wav')),session:true,em:1},120,slot.host);
  assert.equal(slot.requests.length,0,'the peaks are shared with the Arrangement clip');
  assert.ok(Math.max(...slot.bars)>30);
 }finally{slot.restore();}
});

test('silence stays a flat line in a Session slot',async()=>{
 const bytes=wav(0,.6),{block,host,bars,restore}=stage([],{slot:true});
 try{
  cacheUploadedWave('project-one',{data:bytes,sha256:ref(bytes,'wav').slice(2,66),ext:'wav'});
  await paintLiveWave(block,{...clip(ref(bytes,'wav')),session:true,em:1},120,host);
  assert.equal(block.painted,1);assert.equal(Math.max(...bars),1);assert.equal(block.dataset.wavePeak,'0.0000');
 }finally{restore();}
});
