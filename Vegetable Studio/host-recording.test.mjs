import test from 'node:test';
import assert from 'node:assert/strict';
import {HostRecorder,TakeClips,installHostRecording,keepKeyboard,linearLevel} from './host-recording.js';

test('the live waveform is drawn from the linear level, as high as the stored one',()=>{
 assert.equal(linearLevel(null),null);assert.equal(linearLevel(0),0);assert.ok(Math.abs(linearLevel(1)-10**(-6/20))<1e-9);
 let level=null;const recorder=new HostRecorder({level:()=>level});assert.equal(recorder.level(),null);
 level=0;assert.equal(recorder.level(),0);level=.5;assert.ok(Math.abs(recorder.level()-3*10**(-33/20))<1e-9);level=1;assert.equal(recorder.level(),1);
 assert.equal(new HostRecorder({level(){throw new Error('closed');}}).level(),null);
});

function page({focused=true}={}){
 const body={},frame={},listeners=new Set(),timers=[];
 const outside={body,activeElement:frame},view={focused,parent:{document:outside},document:{hasFocus:()=>view.focused},focus(){view.focused=true;outside.activeElement=frame;},
  addEventListener:(name,run)=>listeners.add(run),removeEventListener:(name,run)=>listeners.delete(run),setTimeout:(run,ms)=>{timers.push({run,ms});return timers.length;},clearTimeout(id){if(timers[id-1])timers[id-1].run=()=>{};}};
 return{view,outside,listeners,blur(to=body){view.focused=false;outside.activeElement=to;for(const run of [...listeners])run();for(const timer of timers.splice(0))if(timer.ms===0)timer.run();else timers.push(timer);}};
}
test('the keyboard stays with the view when the page around it takes it at the end of a take',()=>{
 const at=page();const done=keepKeyboard(at.view);at.blur();assert.equal(at.view.focused,true);at.blur();assert.equal(at.view.focused,true);
 done();at.blur();assert.equal(at.view.focused,false);
});
test('it does not take the keyboard from a field the person went to, nor when it never had it',()=>{
 const at=page();keepKeyboard(at.view);at.blur({tagName:'INPUT'});assert.equal(at.view.focused,false);
 const other=page({focused:false});keepKeyboard(other.view);assert.equal(other.listeners.size,0);
 keepKeyboard({});
});
test('a take ends with the clip Freestyle names, and the keyboard is only kept meanwhile',async()=>{
 const states=[],recorder=new HostRecorder({start:async()=>({laneId:null,startSec:2}),stop:async()=>({status:'saved',trackId:'clip-1',laneId:'lane-9',startSec:2,durationSec:3})});recorder.addEventListener('state',event=>states.push(event.detail.state));
 await recorder.start({startSec:2});const take=await recorder.stop();assert.deepEqual([take.clipId,take.laneId,take.startSec,take.saving],['clip-1','lane-9',2,false]);assert.deepEqual(states,['connecting','recording','stopping','stopped']);
 await assert.rejects(recorder.stop(),/No take is being recorded/);
});

test('two takes in a row: each gets its own clip, however late the first one is',()=>{
 const clips=new TakeClips(),first={laneId:'v',startSec:0,clipId:null},second={laneId:'v',startSec:0,clipId:null};clips.add(first,{heardSec:10});clips.add(second,{heardSec:4});
 clips.give({id:'b',laneId:'v',startSec:0,durationSec:4.1},true);assert.deepEqual([first.clipId,second.clipId],[null,'b']);clips.give({id:'b',laneId:'v',startSec:0,durationSec:4.1});assert.equal(first.clipId,null,'a clip another take has is never taken');
 clips.give({id:'a',laneId:'v',startSec:0,durationSec:10});assert.equal(first.clipId,'a');
 // Stop itself names the clip: a guess gives way.
 const other=new TakeClips(),one={laneId:'v',startSec:0,clipId:null},two={laneId:'v',startSec:0,clipId:null};other.add(one);const entry=other.add(two);other.give({id:'b',laneId:'v',startSec:0},true);assert.equal(one.clipId,'b');other.name(entry,'b');assert.deepEqual([one.clipId,two.clipId],[null,'b']);
});
test('a clip that was there before, on another track or somewhere else is not the take; one Freestyle names is',()=>{
 const clips=new TakeClips(),take={laneId:'v',startSec:8,clipId:null};clips.add(take,{known:new Set(['old'])});
 for(const clip of [{id:'old',laneId:'v',startSec:8},{id:'x',laneId:'w',startSec:8},{id:'import',laneId:'v',startSec:30}])assert.equal(clips.give(clip),null,clip.id);
 assert.equal(clips.give({id:'t',laneId:'v',startSec:30},true).take,take);
});
test('a take that is still being saved when Stop returns is found later, by its name or as the new clip of its track',async()=>{
 for(const named of [true,false]){
  const raw={lanes:[{id:'v'}],clips:[{id:'old',laneId:'v',startMs:0,durationSec:2}]},heard=new Map();let reads=0;
  const host={capabilities:{hostRecording:true},on:(name,run)=>heard.set(name,run),recording:{start:async()=>({laneId:'v',startSec:0}),stop:async()=>({status:'pending'}),state:()=>({phase:'idle'})}};
  const engine={projectId:'p',project:{bpm:120},recorder:null,session:{rawProject:raw,trackId:'t',positionAt:()=>({playing:false,seconds:0}),refresh:async()=>{if(++reads===2){if(named)heard.get('recording-take')({trackId:'clip',laneId:'v',startSec:0,durationSec:3});raw.clips.push({id:'clip',laneId:'v',startMs:0,durationSec:3});}}}};
  assert.equal(installHostRecording(engine,{host}),true);await engine.startRecording({laneId:'v'});const result=await engine.stopRecording();
  assert.equal(result.canonicalClip.id,'clip');assert.equal(result.clipId,'clip');assert.equal(result.take.saving,!named);
 }
});
