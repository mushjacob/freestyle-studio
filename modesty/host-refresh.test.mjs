/** host-refresh.js: a change reported at a bad moment is read later, not lost. */
import test from 'node:test';import assert from 'node:assert/strict';
import {HostRefresh} from './host-refresh.js';
const setup=()=>{
 let time=0,next=1;const timers=new Map(),state={free:true,reads:[]};
 const watch=new HostRefresh({refresh:()=>state.reads.push(time),isFree:()=>state.free,setTimer:(run,ms)=>{timers.set(next,{run,at:time+ms});return next++;},clearTimer:id=>timers.delete(id)});
 const pass=ms=>{const end=time+ms;for(;;){const due=[...timers].filter(([,t])=>t.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!due)break;timers.delete(due[0]);time=due[1].at;due[1].run();}time=end;};
 return{watch,state,pass,timers};
};
test('several reports in a row are one read',()=>{const {watch,state,pass}=setup();watch.changed();pass(100);watch.changed();pass(100);watch.changed();pass(2000);assert.deepEqual(state.reads,[450]);});
test('a report during loading is read once, right after it',()=>{const {watch,state,pass}=setup();state.free=false;watch.changed();pass(3000);assert.equal(state.reads.length,0);state.free=true;pass(500);assert.equal(state.reads.length,1);pass(60000);assert.equal(state.reads.length,1);});
test('leaving the view ends the waiting, and a project that never opens is not asked for ever',()=>{const a=setup();a.state.free=false;a.watch.changed();a.pass(1000);a.watch.stop();a.state.free=true;a.pass(5000);assert.equal(a.state.reads.length,0);const b=setup();b.state.free=false;b.watch.changed();b.pass(120000);assert.equal(b.timers.size,0);});
