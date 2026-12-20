/** A queued clip launch (abl-launch-queue.js) is cancelled by Stop: it must not start playback afterwards. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {LaunchQueue} from './abl-launch-queue.js';

function rig(){
 let blocked=true,now=0;const started=[],painted=[],sleepers=[];
 const queue=new LaunchQueue({blocked:()=>blocked,start:async id=>{started.push(id);return true;},onChange:id=>painted.push(id),now:()=>now,
  sleep:()=>new Promise(resolve=>sleepers.push(resolve))});
 const step=async()=>{for(const wake of sleepers.splice(0))wake();for(let i=0;i<6;i++)await Promise.resolve();};
 return {queue,started,painted,step,unblock(){blocked=false;},advance(ms){now+=ms;}};
}
test('a launch waits while blocked and fires once it can',async()=>{
 const {queue,started,step,unblock}=rig();
 const launched=queue.launch('clip-a');await step();
 assert.equal(queue.queuedId,'clip-a');assert.deepEqual(started,[]);
 unblock();await step();
 assert.equal(await launched,true);assert.deepEqual(started,['clip-a']);assert.equal(queue.queuedId,null);
});
test('Stop cancels the queued launch: nothing starts when the block lifts later',async()=>{
 const {queue,started,painted,step,unblock,advance}=rig();
 const launched=queue.launch('clip-a');await step();
 assert.equal(queue.cancel(),true);
 assert.equal(queue.queuedId,null);assert.equal(painted.at(-1),null);
 advance(9000);unblock();await step();
 assert.equal(await launched,false);assert.deepEqual(started,[]);
 assert.equal(queue.cancel(),false);
});
