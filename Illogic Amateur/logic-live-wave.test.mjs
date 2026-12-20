import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {paintLogicWave} from './logic-live-wave.js';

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
// One second of source at 8 kHz, two beats long at 120 BPM.
const region=f=>({k:'a',tr:'track-one',t:0,l:1920,bpm:120,o:0,frames:8000,sr:8000,f});
// Waits for the retry a timer started: until `done()` holds (downloads and digests finish on other threads, so a
// fixed number of turns is not enough on a slow machine), at most five seconds.
const settle=async done=>{
 const until=Date.now()+5000;
 for(let i=0;done?!done()&&Date.now()<until:i<20;i++)await new Promise(resolve=>setImmediate(resolve));
};

// A region element, a canvas that records its bars, timers run by hand and a browser that (like Chrome) cannot decode AIFF.
function stage(responses){
 const timers=[],bars=[],requests=[];
 const previous={document:globalThis.document,setTimeout:globalThis.setTimeout,dpr:globalThis.devicePixelRatio,offline:globalThis.OfflineAudioContext};
 globalThis.devicePixelRatio=1;
 globalThis.setTimeout=(fn,ms)=>{if(ms!==20000)timers.push({fn,ms});return 0;};
 globalThis.OfflineAudioContext=class{decodeAudioData(){return Promise.reject(new Error('EncodingError'));}};
 globalThis.document={createElement:()=>({setAttribute(){},getContext:()=>({fillRect:(x,y,w,h)=>bars.push(h)})})};
 const el={isConnected:true,title:'Take',dataset:{},clientWidth:100,painted:0,append(){el.painted++;}};
 const host={getProjectId:()=>'project-one',apiFetch:async path=>{
  requests.push(path);const body=responses.shift();
  return body?new Response(body,{status:200}):new Response(null,{status:404});
 }};
 const restore=()=>{
  globalThis.document=previous.document;globalThis.setTimeout=previous.setTimeout;
  globalThis.devicePixelRatio=previous.dpr;globalThis.OfflineAudioContext=previous.offline;
 };
 return {el,host,timers,bars,requests,restore};
}

test('a take stored 40 seconds after its region key is drawn without another room edit',async()=>{
 const bytes=wav(.5,.1),{el,host,timers,bars,requests,restore}=stage([null,null,null,null,bytes]);
 try{
  await paintLogicWave(el,region(ref(bytes,'wav')),960,host);
  assert.equal(el.dataset.wave,'waiting');
  const waits=[];
  while(timers.length){const {fn,ms}=timers.shift();waits.push(ms);fn();await settle(()=>timers.length>0||el.dataset.wave!=='waiting');}
  assert.deepEqual(waits,[1000,3000,9000,27000]);
  assert.equal(requests.length,5);
  assert.equal(el.painted,1);assert.equal(el.dataset.wave,'ready');
  assert.ok(!el.title.includes('unavailable'));
  assert.ok(Math.max(...bars)>40,'half-scale audio fills about half of the 120 px canvas');
  assert.ok(Math.abs(Number(el.dataset.wavePeak)-.5)<.01);
 }finally{restore();}
});

test('media that never arrives stops after a bounded number of requests',async()=>{
 const bytes=wav(.5,.2),{el,host,timers,requests,restore}=stage([]);
 try{
  await paintLogicWave(el,region(ref(bytes,'wav')),960,host);
  let total=0;
  while(timers.length){const {fn,ms}=timers.shift();total+=ms;fn();await settle(()=>timers.length>0||el.dataset.wave!=='waiting');}
  assert.equal(requests.length,9);assert.ok(total<=300000);
  assert.equal(el.painted,0);assert.equal(el.dataset.wave,'unavailable');assert.ok(el.title.endsWith('Waveform unavailable'));
 }finally{restore();}
});

test('a region removed while waiting stops asking',async()=>{
 const bytes=wav(.5,.3),{el,host,timers,requests,restore}=stage([]);
 try{
  await paintLogicWave(el,region(ref(bytes,'wav')),960,host);
  el.isConnected=false;timers.shift().fn();await settle();
  assert.equal(requests.length,1);assert.equal(timers.length,0);
 }finally{restore();}
});

test('an AIFF take is drawn where the browser cannot decode AIFF',async()=>{
 const bytes=aiff(.5,.4),{el,host,timers,bars,requests,restore}=stage([bytes]);
 try{
  await paintLogicWave(el,region(ref(bytes,'aif')),960,host);
  assert.equal(timers.length,0);assert.equal(requests.length,1);
  assert.equal(el.painted,1);assert.ok(Math.max(...bars)>40);
  assert.ok(Math.abs(Number(el.dataset.wavePeak)-.5)<.01);
 }finally{restore();}
});

test('verified bytes in an unreadable format are not downloaded again',async()=>{
 const bytes=new TextEncoder().encode('synthetic container the browser cannot decode').buffer;
 const {el,host,timers,requests,restore}=stage([bytes]);
 try{
  await paintLogicWave(el,region(ref(bytes,'caf')),960,host);
  assert.equal(timers.length,0);assert.equal(requests.length,1);
  assert.equal(el.painted,0);assert.equal(el.dataset.wave,'unavailable');
  assert.ok(el.title.includes('cannot read the audio format'));
 }finally{restore();}
});
