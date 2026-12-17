import test from 'node:test';
import assert from 'node:assert/strict';
import {MirrorNotes} from './mirror-notes.js';

test('a new streamer hears no held notes, repeats or delayed key-ups from the old streamer',()=>{
 const packets=[],timers=new Set();
 const notes=new MirrorNotes({send:(_,packet)=>packets.push(packet),now:()=>1,
  setTimeout:fn=>{timers.add(fn);return fn;},clearTimeout:fn=>timers.delete(fn)});
 const voice=notes.voice(2,64,.5);
 notes.reset();
 assert.deepEqual(packets.at(-1).h,[]);assert.equal(timers.size,0);
 packets.length=0;notes.voice(2,64,.9);voice.release();
 assert.equal(packets.length,1);assert.equal(packets[0].e.length,1);assert.deepEqual(packets[0].h,[[2,64]]);
});
