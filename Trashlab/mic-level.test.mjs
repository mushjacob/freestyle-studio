import assert from 'node:assert/strict';
import {MicLevelMeter,hostLevelToLinear} from './mic-level.js';
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
class Track{constructor(){this.kind='audio';this.readyState='live';this.copies=[];}clone(){const copy=new Track();this.copies.push(copy);return copy;}stop(){this.readyState='ended';}}
function processor(){const queue=[];let wake=null,cancelled=false,closed=0;const push=samples=>{queue.push({numberOfFrames:samples.length,copyTo(target){target.set(samples);},close(){closed++;}});wake?.();};
 class Processor{constructor({track}){this.track=track;this.readable={getReader:()=>({read:async()=>{while(!queue.length&&!cancelled)await new Promise(resolve=>{wake=resolve;});return queue.length?{value:queue.shift(),done:false}:{done:true};},cancel:async()=>{cancelled=true;wake?.();}})};}}
 return{Processor,push,get closed(){return closed;}};}
{const source=new Track(),feed=processor(),meter=MicLevelMeter.open(source,{Processor:feed.Processor});assert.equal(meter.take(),null,'silent until audio arrives');feed.push([0,.2,-.6,.1]);feed.push([.3]);await tick();assert.ok(Math.abs(meter.take()-.6)<1e-6,'the loudest sample of both signs');assert.equal(meter.take(),0,'then starts over');assert.equal(feed.closed,2,'every frame is released');meter.stop();assert.equal(source.copies[0].readyState,'ended');assert.equal(source.readyState,'live','the take itself is untouched');}
{const source=new Track(),feed=processor(),meter=MicLevelMeter.open(source,{Processor:feed.Processor});source.stop();feed.push([.1]);await tick();await tick();assert.equal(meter.stopped,true);assert.equal(source.copies[0].readyState,'ended','the microphone never stays open after the take');}
{assert.equal(MicLevelMeter.open(new Track(),{Processor:undefined}),null);const video=new Track();video.kind='video';assert.equal(MicLevelMeter.open(video,{Processor:processor().Processor}),null);const source=new Track();assert.equal(MicLevelMeter.open(source,{Processor:class{constructor(){throw new Error('no');}}}),null);assert.equal(source.copies[0].readyState,'ended');}
{const near=(value,want)=>assert.ok(Math.abs(value-want)<1e-9,`${value} is not ${want}`);
 near(hostLevelToLinear(1),10**(-6/20));near(hostLevelToLinear(.5),10**(-33/20));near(hostLevelToLinear(2),10**(-6/20));
 assert.equal(hostLevelToLinear(0),0,'the bottom of the scale is silence');assert.equal(hostLevelToLinear(-1),0);
 for(const none of [null,undefined,NaN])assert.equal(hostLevelToLinear(none),null,'nothing heard yet draws nothing');}
console.log('Microphone level: peak, reset, release, unsupported-browser and host-scale checks passed.');
