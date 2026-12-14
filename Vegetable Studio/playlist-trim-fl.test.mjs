/** FL Studio projects: a pattern clip's left edge stops at the pattern's start, and its trim reaches FL as a whole
 * tick offset that never wraps to the pattern's end (playlist-trim.js, fl-room.js). */
import test from 'node:test';
import assert from 'node:assert/strict';
import {trimPlaylistClipStart,SOURCE_START_TOLERANCE_MS} from './playlist-trim.js';
import {flPlacementOffsetTicks} from './fl-room.js';

// 80 BPM, a 384-tick (one bar, 3000 ms) pattern at 96 PPQ: the rig project's numbers.
const bpm=80,pattern={id:'p',cloudId:'p',bars:1,steps:{},notes:{},cloudRaw:{id:'p',ppq:96,bars:1,lengthTicks:384,pattern:{sources:[],events:[]}}};
const clip=(overrides={},raw={})=>({id:'c',cloudId:'c',patternId:'p',laneId:'lane',track:2,start:16,length:4,...overrides,cloudRaw:{id:'c',patternId:'p',laneId:'lane',startMs:12000,durationMs:3000,loopDurationMs:3000,repeatCount:1,offsetMs:0,windowMs:null,loopPhaseMs:0,busId:'master',muted:false,...raw}});
const fl={snapBeats:0,bpm,pattern,stopAtSourceStart:true},ticks=placement=>flPlacementOffsetTicks(placement,{bpm,ppq:96});
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);

test('the left edge of an untrimmed clip does not move before the pattern\'s start',()=>{
 const before=clip();
 for(const deltaBeats of [-1,-.25,-4,-20])assert.equal(trimPlaylistClipStart(before,{...fl,deltaBeats}),before,`delta ${deltaBeats}`);
 // The Studio's own behaviour (no FL): the edge wraps into the previous cycle. One beat left is phase 2250 ms = tick 288.
 const wrapped=trimPlaylistClipStart(before,{snapBeats:0,bpm,pattern,deltaBeats:-1});
 close(wrapped.start,15);close(wrapped.cloudRaw.loopPhaseMs,2250);
});

test('an ordinary left trim is unchanged: in two beats is phase 1500 ms, FL offset 192',()=>{
 const next=trimPlaylistClipStart(clip(),{...fl,deltaBeats:2});
 close(next.start,18);close(next.length,2);close(next.cloudRaw.loopPhaseMs,1500);close(next.cloudRaw.windowMs,1500);assert.equal(next.cloudRaw.offsetMs,0);
 assert.equal(ticks(next.cloudRaw),192);
});

test('trimming in and back out ends at exactly 0, also from a phase Freestyle saved a millisecond off',()=>{
 const trimmed=trimPlaylistClipStart(clip(),{...fl,deltaBeats:2}),back=trimPlaylistClipStart(trimmed,{...fl,deltaBeats:-2});
 close(back.start,16);close(back.length,4);assert.equal(back.cloudRaw.loopPhaseMs,0);assert.equal(ticks(back.cloudRaw),0);
 for(const saved of [1501,1500.4,1500.0000001]){
  const out=trimPlaylistClipStart(clip({start:18,length:2},{loopPhaseMs:saved,windowMs:1500}),{...fl,deltaBeats:-2});
  assert.equal(out.cloudRaw.loopPhaseMs,0,`saved phase ${saved}`);close(out.start,16);assert.equal(ticks(out.cloudRaw),0);
 }
 // A saved phase short of the drag: the edge stops where the phase is 0 (never 2999 of 3000).
 const short=trimPlaylistClipStart(clip({start:18,length:2},{loopPhaseMs:1499,windowMs:1500}),{...fl,deltaBeats:-2});
 assert.equal(short.cloudRaw.loopPhaseMs,0);close(short.start,18-1499/750);
});

test('dragging far left of a trimmed clip stops at the pattern\'s start',()=>{
 const trimmed=trimPlaylistClipStart(clip(),{...fl,deltaBeats:1}),out=trimPlaylistClipStart(trimmed,{...fl,deltaBeats:-5});
 close(out.start,16);close(out.length,4);assert.equal(out.cloudRaw.loopPhaseMs,0);close(out.cloudRaw.windowMs,3000);
 const part=trimPlaylistClipStart(trimPlaylistClipStart(clip(),{...fl,deltaBeats:3}),{...fl,deltaBeats:-1});
 close(part.cloudRaw.loopPhaseMs,1500);close(part.start,18);
});

test('a phase already saved one millisecond short of the cycle counts as the start',()=>{
 const stuck=clip({},{loopPhaseMs:2999,windowMs:3000});
 assert.equal(trimPlaylistClipStart(stuck,{...fl,deltaBeats:-1}),stuck);
 assert.ok(SOURCE_START_TOLERANCE_MS>=1&&SOURCE_START_TOLERANCE_MS<60000/bpm/96,'the tolerance is under one FL tick');
});

test('FL\'s clip offset: whole ticks, and a phase that rounds to the full cycle is 0, not the pattern\'s end',()=>{
 assert.equal(ticks({loopPhaseMs:0,offsetMs:0,durationMs:3000}),0);
 assert.equal(ticks({loopPhaseMs:750,offsetMs:0,durationMs:3000}),96);
 assert.equal(ticks({loopPhaseMs:2250,offsetMs:0,durationMs:3000}),288);
 assert.equal(ticks({loopPhaseMs:2999,offsetMs:0,durationMs:3000}),0,'2999 of 3000 ms was sent as tick 384');
 assert.equal(ticks({loopPhaseMs:3000,offsetMs:0,durationMs:3000}),0);
 assert.equal(ticks({loop_phase_ms:1500,duration_ms:3000}),192);
 assert.equal(ticks({loopPhaseMs:0,offsetMs:1500,durationMs:3000}),192,'a source offset is absolute');
 assert.equal(ticks({loopPhaseMs:0,offsetMs:4500,durationMs:3000}),576,'and is not reduced to one cycle');
 assert.equal(ticks({}),0);assert.equal(ticks(null),0);assert.equal(ticks({loopPhaseMs:'x',offsetMs:-5}),0);
 assert.equal(flPlacementOffsetTicks({loopPhaseMs:500,durationMs:2000}),96,'120 BPM, 96 PPQ by default');
});
