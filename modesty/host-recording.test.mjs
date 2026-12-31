import test from 'node:test';
import assert from 'node:assert/strict';
import {HostRecorder,keepKeyboard,linearLevel} from './host-recording.js';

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
