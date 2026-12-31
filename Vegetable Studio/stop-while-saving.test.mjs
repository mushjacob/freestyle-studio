/** Stop ends a take at once, however long Freestyle needs to save it: the transport is free, the next take can start and no take gets
 * another one's clip. */
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {createSlowTakes,undoneTakeNotice} from './slow-takes.js';
const views=['Vegetable Studio','Trashlab','Disabelton','Illogic Amateur','Illogic Amateur Classic','Street Band'],load=(view,name)=>import(new URL(`../${encodeURIComponent(view)}/${name}`,import.meta.url)),source=view=>readFileSync(new URL(`../${encodeURIComponent(view)}/app.js`,import.meta.url),'utf8');
const cut=(text,start,end)=>{const from=text.indexOf(start);assert.ok(from>=0,start);const to=text.indexOf(end,from+1);assert.ok(to>0,end);return text.slice(from,to);},pause=ms=>new Promise(done=>setTimeout(done,ms));
/** Freestyle's recorder: `stop()` answers before the clip is in the project; `save(n)` puts take n there. */
async function host(view){
 const {installHostRecording}=await load(view,'host-recording.js'),listeners={},raw={clips:[],lanes:[{id:'l'}]};let count=0;
 const recording=Object.freeze({start:async()=>({laneId:'l',startSec:count++*10}),stop:async()=>({status:'saving',laneId:'l',startSec:(count-1)*10,durationSec:.01}),level:()=>null,state:()=>({phase:'idle'})});
 const engine={projectId:'p',project:{bpm:120},session:{rawProject:raw,trackId:'t',refresh:async()=>{},positionAt:()=>({seconds:0,playing:false})}};
 assert.equal(installHostRecording(engine,{host:{capabilities:{hostRecording:true},recording,on:(name,run)=>{listeners[name]=run;}}}),true);
 const save=n=>{raw.clips.push({id:'clip-'+n,laneId:'l',startMs:n*10000,durationSec:.01});listeners['recording-take']?.({trackId:'clip-'+n,laneId:'l',startSec:n*10,durationSec:.01});};return{engine,save,raw};
}
for(const view of views)test(`${view}: Stop does not wait until the take is saved`,async()=>{
 const {engine,save}=await host(view),names={engine,mirrorUi:null,ablMidiTake:{active:false},paintRecordingButton(){},toggleRecord:async()=>{await engine.stopRecording();}};
 const finish=new Function(...Object.keys(names),cut(source(view),'async function finishRecordingForStop(){','\n}\n')+'\n}\nreturn finishRecordingForStop;')(...Object.values(names));
 await engine.startRecording({laneId:'l'});const context=engine.recordingContext;let landed=false;const done=finish();context.stopPromise.then(()=>{landed=true;});
 assert.equal(await Promise.race([done.then(()=>'free'),pause(150).then(()=>'waits')]),'free');assert.equal(landed,false);assert.equal(engine.recordingContext,null);
 await engine.startRecording({laneId:'l'});assert.equal(engine.recorder.recording,true,'the next take runs while the first is saved');const second=engine.stopRecording();save(1);save(0);
 assert.deepEqual([(await context.stopPromise).clipId,(await second).clipId],['clip-0','clip-1'],'each take has its own clip');
});
test('Disabelton ends a take like the other views: a slow one keeps nothing waiting and has its Undo step, one that never comes is not called saved',async()=>{
 const text=source('Disabelton'),stopText=cut(text,'async function stopHostTake(){','\n}\n')+'\n}\n';
 const run=async({saves=true,undo=false}={})=>{
  const {engine,save}=await host('Disabelton'),said=[],log=[],armed=[],clip={take:{id:'live'}};let hidden=0,timer=null,armedLane=null;
  const history={beginNow:()=>true,release:()=>true,commit:async(clipId,{undone})=>{log.push(['commit',clipId]);return{undoable:true,undone:undone()};},abort:()=>log.push(['abort'])};
  const slowTakes=createSlowTakes({top:()=>[null,0],later:run=>(timer=run),cancel(){}});
  const names={saving:{during:work=>work},engine,ablLiveTakeClip:clip,endLiveTakeClip:()=>{hidden++;clip.take=null;},paintRecordingButton(){},slowTakes,undoneTakeNotice,logicRegionTools:{recordTarget:()=>({laneId:armedLane}),arm:id=>{armedLane=id;armed.push(id);},paintTrackRecord(){}},clientLog(){},toast:message=>said.push(message)};
  const stop=new Function(...Object.keys(names),'let recordingHistory=arguments[arguments.length-1],audioRangeRevision=0;'+stopText+'return stopHostTake;')(...Object.values(names),history);
  await engine.startRecording({laneId:'l'});if(!saves)engine.session.rawProject=null;const context=engine.recordingContext,going=stop();await context.ended;await pause(5);assert.equal(slowTakes.any,false);timer();assert.equal(slowTakes.any,true,'other edits go on');assert.deepEqual(armed,saves?['l']:[],'the next Record goes to the same track');
  if(undo){assert.equal(slowTakes.press('undo'),true);assert.equal(hidden,1);}
  if(saves){save(0);await going;}else{engine.projectId='q';await going;}
  return{said,log,any:slowTakes.any};
 };
 assert.deepEqual(await run(),{said:['Recording saved in Freestyle.'],log:[['commit','clip-0']],any:false});assert.deepEqual(await run({undo:true}),{said:[],log:[['commit','clip-0']],any:false},'an undone take is not announced');
 const gone=await run({saves:false});assert.deepEqual(gone.log,[['abort']]);assert.equal(gone.any,false);assert.deepEqual(gone.said,['Recording saved in its original Freestyle project.']);
 assert.ok(text.includes('if(engine.recorder.recording&&engine.hostRecording===true&&engine.recordingReady){await stopHostTake();return;}'));
 const history=readFileSync(new URL('../Disabelton/cloud-pattern-history.js',import.meta.url),'utf8');assert.equal(history.match(/^ releaseExternalCreation\(/gm).length,1);assert.equal(history.match(/^ disownExternalCreation\(/gm).length,1);
});
