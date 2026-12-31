import test from 'node:test';import assert from 'node:assert/strict';
import {peaksOf,readAudioFile} from './incoming-audio.js';import {WaveformPyramid} from './waveform-pyramid.js';
const round=list=>[...list].map(value=>+value.toFixed(2));
test('the waveform of a file follows its sound, each channel by itself',()=>{
 const left=new Float32Array(1000),right=new Float32Array(1000);left.fill(.25,0,500);right.fill(-.75,500);
 const peaks=peaksOf([left,right],44100,10);assert.deepEqual([peaks.sampleRate,peaks.frameCount,peaks.bucketCount,peaks.channels.length],[44100,1000,10,2]);
 assert.deepEqual(round(peaks.channels[0].max),[.25,.25,.25,.25,.25,0,0,0,0,0]);assert.deepEqual(round(peaks.channels[1].min),[0,0,0,0,0,-.75,-.75,-.75,-.75,-.75]);
 assert.equal(peaksOf([new Float32Array(3)],44100,10).bucketCount,3,'never more columns than samples');
});
test('the saved clip shows the file waveform until its stored one has arrived',async()=>{
 const stored={revision:'r1',sampleRate:44100,channelCount:1,frameCount:4,startFrame:0,endFrame:4,bucketCount:4,channels:[{min:[0,0,0,0],max:[1,1,1,1],rms:[0,0,0,0]}],placement:null};let answer;
 const store=new WaveformPyramid({fetchPeaks:()=>new Promise(done=>{answer=()=>done(stored);})});
 store.setLive('clip',peaksOf([new Float32Array(4).fill(.5)],44100),{until:'stored'});assert.equal(store.info('clip').revision,'live');
 await new Promise(done=>setTimeout(done,5));answer();await new Promise(done=>setTimeout(done,5));assert.equal(store.info('clip').revision,'r1');
});
test('a file the browser cannot read keeps the plain clip',async()=>{
 const file={arrayBuffer:async()=>new ArrayBuffer(8)};
 assert.equal(await readAudioFile(file,{Context:class{decodeAudioData(){return Promise.reject(new Error('no'));}}}),null);
 const data=new Float32Array(44100).fill(.5),audio=await readAudioFile(file,{Context:class{async decodeAudioData(){return{duration:1,sampleRate:44100,numberOfChannels:1,getChannelData:()=>data};}}});
 assert.equal(audio.seconds,1);assert.equal(audio.peaks.channels[0].max[0],.5);
});
for(const view of ['Vegetable Studio','Trashlab','Disabelton','Illogic Amateur','Illogic Amateur Classic','Street Band'])test(`${view}: a finished take keeps its drawn waveform when its source changes before the stored one is there`,async()=>{
 const {WaveformPyramid}=await import(new URL(`../${encodeURIComponent(view)}/waveform-pyramid.js`,import.meta.url)),pause=()=>new Promise(done=>setTimeout(done,5)),answers=[];
 const stored=revision=>({revision,sampleRate:44100,channelCount:1,frameCount:4,startFrame:0,endFrame:4,bucketCount:4,channels:[{min:[0,0,0,0],max:[1,1,1,1],rms:[0,0,0,0]}],placement:null}),store=new WaveformPyramid({fetchPeaks:()=>new Promise(done=>{answers.push(revision=>done(stored(revision)));})});
 store.setLive('clip',peaksOf([new Float32Array(4).fill(.5)],44100),{until:'stored'});await pause();store.invalidate('clip');await pause();assert.equal(store.info('clip').revision,'live','never blank');
 answers[0]('old');await pause();assert.equal(store.info('clip').revision,'live','an answer from before the change does not count');answers.at(-1)('r2');await pause();assert.equal(store.info('clip').revision,'r2');
 store.setLive('other',peaksOf([new Float32Array(4).fill(.5)],44100));store.invalidate('other');assert.notEqual(store.clips.get('other').live?.until,'stored');assert.equal(store.clips.get('other').live,null,'a running recording is dropped as before');
});
