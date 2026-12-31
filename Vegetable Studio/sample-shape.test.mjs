import test from 'node:test';
import assert from 'node:assert/strict';
import {PlayCursor,SHAPE_REST,fadeLevel,outlinePath,outlines,pogoPart,sameSides,shapeOf,shapedSound,soundFromColumns,stretchFactor} from './sample-shape.js';
import {SampleSounds} from './sample-sounds.js';
import {CloudSampleAudition} from './cloud-sample-audition.js';

const RATE=1000,near=(a,b,by=.02)=>assert.ok(Math.abs(a-b)<=by,`${a} is not ${b}`);
const side=work=>Float32Array.from({length:RATE},(_,i)=>work(i/RATE,i)),flat=side((_,i)=>i%2?-.5:.5),ramp=side(t=>t);
const shaped=(sides,shape,rest={})=>shapedSound({sides,rate:RATE},{shape:{...SHAPE_REST,...shape},...rest});
const level=(result,part,index=0)=>{const data=result.sides[index],at=Math.min(data.length-2,Math.floor(part*data.length));return Math.max(Math.abs(data[at]),Math.abs(data[at+1]));};

test('a sample nobody has touched is drawn as it is',()=>{
 const made=shaped([ramp],{});assert.equal(made.sides[0].length,RATE);assert.equal(made.seconds,1);assert.equal(made.loop,null);near(level(made,.5),.5);
 assert.equal(shapedSound(null),null);assert.equal(shapedSound({sides:[],rate:RATE}),null);assert.equal(shapedSound({sides:[flat],rate:RATE},{start:.5,end:.5}),null);
});
test('In and Out fade the picture, and past 1 they leave silence',()=>{
 const inside=shaped([flat],{fadeIn:1});near(level(inside,0),0);near(level(inside,.5),.25);near(level(inside,.998),.5);
 const out=shaped([flat],{fadeOut:1});near(level(out,0),.5);near(level(out,.5),.25);near(level(out,.998),0);
 const deep=shaped([flat],{fadeIn:4});assert.equal(level(deep,.5),0);near(level(deep,.998),.5);assert.equal(fadeLevel(0,0),1);
});
test('Crossfade brings the beginning in over the end and marks its loop',()=>{
 const made=shaped([side(t=>t<.1?.8:0)],{crossfade:.4});assert.equal(level(made,.05),level(shaped([side(t=>t<.1?.8:0)],{}),.05),'the beginning stays');assert.deepEqual(made.loop,{start:.2,end:1});near(level(made,.85),.8*.25,.01);assert.equal(level(made,.95),0);
});
test('Trim cuts the silence at both ends, and leaves a silent sample alone',()=>{
 const made=shaped([side((t,i)=>t>.2&&t<.7?(i%2?-.5:.5):0)],{trim:.5});near(made.seconds,.5,.005);near(made.trimmed[0],.2,.005);near(level(made,0),.5);assert.equal(shaped([side(()=>0)],{trim:1}).seconds,1);
});
test('the switches: reverse, normalize, polarity, DC offset and the two sides',()=>{
 near(level(shaped([ramp],{reverse:true}),0),1);near(level(shaped([flat],{normalize:true}),.5),1,1e-6);near(shaped([ramp],{reversePolarity:true}).sides[0][500],-.5);near(shaped([side(()=>.4)],{removeDc:true}).sides[0][500],0,1e-6);
 const stereo=shaped([flat],{fadeStereo:true});assert.equal(stereo.sides.length,2);near(level(stereo,0),.5);near(level(stereo,0,1),0);near(level(stereo,.998),0);near(level(stereo,.998,1),.5);
 const swapped=shaped([ramp,flat],{swapStereo:true});near(level(swapped,.1),.5);assert.equal(sameSides([flat,flat]),true);assert.equal(sameSides([flat,ramp]),false);
});
test('the effects: boost, clip, EQ, filter, ring modulation, stereo delay, reverb and Pogo',()=>{
 near(level(shaped([flat],{'fx.boost':.0625}),.5),1);assert.equal(level(shaped([flat],{'fx.boost':1,'fx.clip':true}),.5),1);
 const slow=side(t=>.4*Math.sin(2*Math.PI*5*t)),top=made=>Math.max(...made.sides[0].subarray(300,700).map(Math.abs));assert.ok(top(shaped([slow],{'fx.eq':.8}))>.8);assert.ok(top(shaped([slow],{'fx.eq':-.8}))<.3);
 assert.ok(top(shaped([flat],{'fx.cut':.2}))<.05);assert.notDeepEqual([...shaped([flat],{'fx.ringMix':1}).sides[0]],[...flat]);
 const late=shaped([flat],{'fx.stereoDelay':1});assert.equal(late.sides[0][20],0);near(Math.abs(late.sides[1][20]),.5);assert.ok(late.seconds>1);
 const room=shaped([side(t=>t<.1?.8:0)],{'fx.reverb':1});assert.ok(room.seconds>1);assert.ok(level(room,.15)>0);
 for(const amount of[-1,-.4,.4,1]){near(pogoPart(amount,0),0,1e-9);near(pogoPart(amount,1),1,1e-9);}assert.ok(pogoPart(1,.5)>.5);assert.ok(pogoPart(-1,.5)>.5);assert.equal(pogoPart(0,.3),.3);
});
test('the time knobs change the length; Resample keeps the picture, the other modes keep the pitch',()=>{
 assert.equal(stretchFactor({...SHAPE_REST,'stretch.multiplier':2},1),2);assert.equal(stretchFactor({...SHAPE_REST,'stretch.timeBeats':4,'stretch.multiplier':2},1,.5),4);
 const fast=shaped([ramp],{'stretch.multiplier':2});assert.equal(fast.seconds,2);assert.equal(fast.sides[0].length,RATE);
 const long=shaped([ramp],{'stretch.mode':'auto','stretch.multiplier':2});near(long.seconds,2,1e-6);assert.equal(long.sides[0].length,2*RATE);near(level(long,.5),.5,.05);
 const high=shaped([ramp],{'stretch.mode':'auto','stretch.pitchCents':1200});assert.equal(high.seconds,1);near(level(high,.5),.5,.05);
 const both=shaped([ramp],{'loop.pingPong':true});assert.equal(both.seconds,2);near(level(both,.5),1);near(level(both,.998),0);
});
test('the outline has a value for every column, stays in its box and is drawn from stored columns meanwhile',()=>{
 const [line]=outlines([ramp],{columns:10});near(line.high[9],1);near(line.low[5],.5,.06);const [zoomed]=outlines([ramp],{from:.5,to:1,columns:10});near(zoomed.low[0],.5);
 const path=outlinePath(outlines([side((_,i)=>i%2?-9:9)],{columns:4})[0],40,20);assert.match(path,/^M5 0L15 0/);assert.match(path,/ 20Z$/);assert.doesNotMatch(path,/NaN|-/);
 const rough=soundFromColumns(new Array(100).fill(.3),2);assert.equal(rough.rough,true);assert.equal(rough.sides[0].length/rough.rate,2);near(outlines(rough.sides,{columns:50})[0].high[25],.3,1e-6);assert.equal(soundFromColumns(null),null);
});
test('settings the engine does not list count as untouched',()=>{const shape=shapeOf(name=>name==='fadeIn'?2:undefined);assert.equal(shape.fadeIn,2);assert.deepEqual({...shape,fadeIn:0},SHAPE_REST);});
test('the cursor waits for the sound, runs once over the sample and leaves',()=>{
 let time=0;const cursor=new PlayCursor({now:()=>time});assert.equal(cursor.part(),null);cursor.start({seconds:2,delaySec:.1});assert.equal(cursor.part(),null);assert.equal(cursor.active,true);
 time=1100;near(cursor.part(),.5,1e-9);time=2101;assert.equal(cursor.part(),null);assert.equal(cursor.active,false);
 cursor.start({seconds:1});time+=250;cursor.start({seconds:1});assert.equal(cursor.part(),0,'a second click starts it again');cursor.stop();assert.equal(cursor.part(),null);assert.equal(cursor.start({seconds:0}),false);
});
test('a sample is read once, only from Freestyle itself, and a failed read may be tried again',async()=>{
 const asked=[];let ok=false;const sounds=new SampleSounds({base:()=>'https://studio.test/views/',fetch:async url=>{asked.push(url);return{ok,headers:new Map(),arrayBuffer:async()=>new ArrayBuffer(8)};},decode:async()=>({length:8,numberOfChannels:3,sampleRate:44100,getChannelData:index=>new Float32Array(8).fill(index)})});
 const channel={audioFileId:'a',cloudRaw:{audioUrl:'/samples/a'}};assert.equal(await sounds.get('p',{audioFileId:'b',cloudRaw:{audioUrl:'https://elsewhere.test/b'}}),null);assert.equal(await sounds.get('p',{audioFileId:'c'}),null);assert.deepEqual(asked,[]);
 assert.equal(await sounds.get('p',channel),null);ok=true;const sound=await sounds.get('p',channel);assert.equal(sound.sides.length,2);assert.equal(await sounds.get('p',channel),sound);assert.deepEqual(asked,['https://studio.test/samples/a','https://studio.test/samples/a']);
});
test('opening a sample window connects and loads the sample silently, once',async()=>{
 const sent=[],calls=[],engine={ready:true,loading:false,projectId:'p',session:{},monitor:{projectId:null,state:'idle',peer:null,control:null,audio:null,sendControl:message=>sent.push(message)},prewarmMonitor:async()=>{calls.push('connect');Object.assign(engine.monitor,{projectId:'p',peer:{connectionState:'connected'},control:{readyState:'open'}});}};
 const audition=new CloudSampleAudition({engine}),channel={cloudRaw:{audioFileId:'kick',busId:'master'}};
 assert.equal(await audition.prime(channel),true);assert.deepEqual(calls,['connect']);assert.equal(sent.length,1);assert.equal(sent[0].gain,0);assert.equal(sent[0].audio_file_id,'kick');
 assert.equal(await audition.prime(channel),true);assert.equal(sent.length,1);assert.equal(await audition.prime({cloudRaw:{}}),false);
});
test('the play cursor starts when the sample is heard, also when the engine figure has been counting while nothing played',async()=>{
 const {readFileSync}=await import('node:fs'),text=readFileSync(new URL('./app.js',import.meta.url),'utf8'),start=text.indexOf('heardLag:()=>'),source=text.slice(start+'heardLag:'.length,text.indexOf(',hint:text',start));assert.ok(start>0);
 const {CloudEngine}=await import('./cloud-engine.js'),lag=(producerLagSec,before)=>{const engine={heardLagSec:before,session:{producerLagSec,positionAt:()=>({})},monitor:{stats:{receiverLagSec:null,playoutLagSec:null}},displayClockAt:at=>at,positionAt(...all){try{return CloudEngine.prototype.positionAt.apply(this,all);}catch{return{};}}};return new Function('engine','return('+source+')()')(engine);};
 assert.equal(lag(8.2),.18);assert.equal(lag(8.2,.25),.25,'the last delay that was measured while playing');assert.ok(Math.abs(lag(.1)-.16)<1e-9);assert.equal(lag(null),.18);
});
test('sounds are kept up to a size, and only those of the open project',async()=>{
 const asked=[],one=5.5*44100*60/12;const sounds=new SampleSounds({base:()=>'https://studio.test/views/',fetch:async url=>{asked.push(url.split('/').pop());return{ok:true,headers:new Map(),arrayBuffer:async()=>new ArrayBuffer(8)};},decode:async()=>({length:one,numberOfChannels:2,sampleRate:44100,getChannelData:()=>({byteLength:one*4})})});
 const get=async(id,project='p')=>{const sound=await sounds.get(project,{audioFileId:id,audioUrl:'/files/'+id});await Promise.resolve();return sound;},fits=Math.floor(64*1024*1024/(one*8));
 for(let n=0;n<=fits;n++)await get('s'+n);asked.length=0;await get('s'+fits);await get('s1');assert.deepEqual(asked,[]);await get('s0');assert.deepEqual(asked,['s0'],'the one used longest ago was dropped');
 asked.length=0;await get('s0','q');assert.deepEqual(asked,['s0']);assert.equal(sounds.sounds.size,1);
});
