/** DAW mirror playback timing: packets of one sequence play back to back (mirror-timeline.js). */
import test from 'node:test';
import assert from 'node:assert/strict';
import {MirrorTimeline,PacketSequencer,START_DELAY,RAISE_STEP,DRIFT_LIMIT} from './mirror-timeline.js';
import {PACKET_SECONDS} from './daw-mirror-wire.js';

const near=(a,b,eps=1e-9)=>assert.ok(Math.abs(a-b)<eps,`${a} is not ${b}`);
// The streamer's stamps: 20 ms apart, each off by the capture callback's jitter.
const jitter=[0,.003,-.004,.005,-.003,.004,-.005,.002,0,-.002];

test('packets of one sequence play back to back whatever the jitter of their stamps',()=>{
 const timeline=new MirrorTimeline();let end=null;
 for(let i=0;i<50;i++){
  const time=100+i*PACKET_SECONDS+jitter[i%jitter.length],now=1+i*PACKET_SECONDS;
  timeline.observe(time,now);
  const slot=timeline.schedule(time,now,{contiguous:i>0});
  assert.equal(slot.late,false);
  if(end!==null)near(slot.ctxTime,end);
  end=slot.ctxTime+PACKET_SECONDS;
 }
 assert.equal(timeline.underruns,0);assert.equal(timeline.delay,START_DELAY);
 assert.ok(timeline.chained>20,'the jittered stamps were chained');assert.equal(timeline.placed,50);
});

test('without the sequence the same stamps leave holes and overlaps (what was heard before)',()=>{
 const timeline=new MirrorTimeline();let end=null,breaks=0;
 for(let i=0;i<50;i++){
  const time=100+i*PACKET_SECONDS+jitter[i%jitter.length],now=1+i*PACKET_SECONDS;
  timeline.observe(time,now);
  const slot=timeline.schedule(time,now);
  if(end!==null&&Math.abs(slot.ctxTime-end)>1e-6)breaks++;
  end=slot.ctxTime+PACKET_SECONDS;
 }
 assert.ok(breaks>20);assert.equal(timeline.chained,0);
});

test('a chain that drifted past the limit goes back to its time',()=>{
 const timeline=new MirrorTimeline();
 timeline.observe(100,1);
 const first=timeline.schedule(100,1);
 // The next packet of the sequence is stamped 50 ms later than the end of the first: more than the stamps' jitter.
 const time=100+PACKET_SECONDS+DRIFT_LIMIT+.01;
 timeline.observe(time,1.02);
 const second=timeline.schedule(time,1.02,{contiguous:true});
 near(second.ctxTime,first.ctxTime+PACKET_SECONDS+DRIFT_LIMIT+.01);
 assert.equal(timeline.chained,0);
});

test('a block after a lost packet is placed by its time, not chained',()=>{
 const timeline=new MirrorTimeline();
 timeline.observe(100,1);
 const first=timeline.schedule(100,1);
 const time=100+2*PACKET_SECONDS+.003;
 timeline.observe(time,1.04);
 const next=timeline.schedule(time,1.04,{contiguous:false});
 near(next.ctxTime,first.ctxTime+2*PACKET_SECONDS+.003);
});

test('a burst of late blocks raises the delay once',()=>{
 const timeline=new MirrorTimeline();
 timeline.observe(100,1);timeline.schedule(100,1);
 // The page stalled for 400 ms: five packets arrive together, all past their time.
 let now=1.4;
 for(let i=1;i<=5;i++){timeline.underrun(now);now+=.001;}
 near(timeline.delay,START_DELAY+RAISE_STEP);assert.equal(timeline.underruns,5);
 // A later stall is a new burst.
 timeline.underrun(now+1);
 near(timeline.delay,START_DELAY+2*RAISE_STEP);
});

test('a late block raises the delay once and plays after now',()=>{
 const timeline=new MirrorTimeline();
 timeline.observe(100,1);timeline.schedule(100,1);
 const slot=timeline.schedule(100+PACKET_SECONDS,1.5,{contiguous:true});
 assert.equal(slot.late,true);assert.ok(slot.ctxTime>1.5);
 near(timeline.delay,START_DELAY+RAISE_STEP);assert.equal(timeline.underruns,1);
});

test('the sequencer marks which frames directly follow the one before',()=>{
 const sequencer=new PacketSequencer(),packet=(seq,previous=[1])=>({kind:'audio',stream:7,seq,time:10+seq*PACKET_SECONDS,current:[seq],previous});
 assert.deepEqual(sequencer.accept(packet(1)).map(f=>[f.seq,f.contiguous]),[[1,false]]);
 assert.deepEqual(sequencer.accept(packet(2)).map(f=>[f.seq,f.contiguous]),[[2,true]]);
 // Packet 3 is lost: 4 brings it along, and both follow on.
 assert.deepEqual(sequencer.accept(packet(4)).map(f=>[f.seq,f.recovered,f.contiguous]),[[3,true,true],[4,false,true]]);
 // Two packets lost: nothing to recover, the next one does not follow on.
 assert.deepEqual(sequencer.accept(packet(7)).map(f=>[f.seq,f.contiguous]),[[7,false]]);
 // One lost with no redundant copy: a hole.
 assert.deepEqual(sequencer.accept(packet(9,[])).map(f=>[f.seq,f.contiguous]),[[9,false]]);
 assert.deepEqual(sequencer.accept(packet(9)),[]);
 // A new stream starts over.
 assert.deepEqual(sequencer.accept({...packet(1),stream:8}).map(f=>[f.seq,f.contiguous]),[[1,false]]);
});
