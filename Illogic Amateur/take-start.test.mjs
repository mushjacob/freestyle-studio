// A microphone take is placed where the playhead stood, or, over a rolling song, where the song was when the microphone ran.
import test from 'node:test';
import assert from 'node:assert/strict';
import {MIN_COUNT_IN_BEATS,installHostRecording} from './host-recording.js';

/** Freestyle's recorder as the host contract describes it. `opensInMs`: how long the microphone takes to open. */
function studio({playing=false,at=2,opensInMs=400,countInBeats,startSec}={}){
 let song=at,rolling=playing;const calls=[],host={capabilities:{hostRecording:true},on:()=>()=>{},recording:{level:()=>null,inputs:async()=>[],async start(options){
  calls.push(options);if(rolling)song+=opensInMs/1000;else if(!options.countInBeats)/* the song would start before the microphone runs */song+=opensInMs/1000;
  return{takeId:'take',laneId:options.laneId||'lane',startSec:options.startSec??at};},async stop(){return{status:'saved',trackId:'clip',laneId:'lane',startSec:2,durationSec:1};}}};
 const session={trackId:'t',rawProject:{lanes:[{id:'lane'}],clips:[]},positionAt:()=>({seconds:song,playing:rolling}),async refresh(){}};
 const engine={projectId:'p',project:{bpm:120},session,recorder:{},startRecording:async()=>assert.fail('the view\'s own recorder'),cancelRecording(){},stopRecording(){},positionAt:()=>({seconds:song,playing:rolling})};
 assert.notEqual(installHostRecording(engine,{host,mode:'record',request:options=>({laneId:options.laneId,startSec,countInBeats})}),false);
 return{engine,calls,song:()=>song};
}

test('from a stop: the take starts at the playhead, behind a count-in, so that a slow microphone cannot move it',async()=>{
 const s=studio({at:2});const live=await s.engine.startRecording({laneId:'lane'});
 assert.equal(s.calls[0].startSec,2);assert.equal(s.calls[0].countInBeats,4,'one bar when nobody chose');assert.equal(s.engine.recordingContext.songStartSec,2,'the clip is drawn there');assert.equal(live.startSec,2);assert.equal(live.startedTransport,true);
});
test('the count-in turned off still gives the microphone one beat to open',async()=>{
 const s=studio({countInBeats:0});await s.engine.startRecording({laneId:'lane'});assert.equal(MIN_COUNT_IN_BEATS,1);assert.equal(s.calls[0].countInBeats,1);assert.equal(s.engine.recordingContext.songStartSec,2);
});
test('two bars of count-in stay two bars, and the view\'s own start wins over the playhead',async()=>{
 const s=studio({countInBeats:8,startSec:6});await s.engine.startRecording({laneId:'lane'});assert.deepEqual([s.calls[0].countInBeats,s.calls[0].startSec,s.engine.recordingContext.songStartSec],[8,6,6]);
});
test('at the very beginning of the song the take starts at 0',async()=>{
 const s=studio({at:0});await s.engine.startRecording({laneId:'lane'});assert.equal(s.calls[0].startSec,0);assert.equal(s.engine.recordingContext.songStartSec,0);
});
test('over a rolling song: no count-in, and the clip is drawn from where the song is once the microphone runs',async()=>{
 const s=studio({playing:true,at:3,opensInMs:900,startSec:3});const live=await s.engine.startRecording({laneId:'lane'});
 assert.equal(s.calls[0].countInBeats,0);assert.equal(s.calls[0].startSec,undefined);assert.ok(Math.abs(s.engine.recordingContext.songStartSec-3.9)<1e-9,`drawn from ${s.engine.recordingContext.songStartSec}`);assert.equal(live.startedTransport,false);
});
