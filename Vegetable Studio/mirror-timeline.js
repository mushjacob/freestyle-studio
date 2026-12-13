/** DAW mirror playback timing (PROTOCOL_DAW_MIRROR.md section 7). Pure, no audio objects.
 *
 *  Each block is played at `time + D` on the streamer's session timeline. Streamer time maps to audio context time by
 *  `ctx = time - offset`, with `offset` taken from the fastest path seen in the last 5 s (the largest
 *  `packet.time - arrival`, i.e. the smallest network delay, as LiveNoteReceiver does; see "Browser notes" in the
 *  protocol: the section 7 wording "minimum" names the same path in the other sign convention). D covers the jitter.
 *  The applied offset moves only between silences (nothing scheduled ahead), on an underrun, or when the estimate has
 *  been more than 40 ms away for 5 s (clock drift), so network jitter never moves audio that is playing.
 *  D starts at 120 ms, is raised by 20 ms on an underrun, lowered by 5 ms after every 10 s without one, floor 60 ms.
 *
 *  An anchor `(sourceTime, presentationCtxTime)` is kept for every played block, presentation = scheduled ctx time plus
 *  the output latency: the moment the block's first sample reaches the speakers, in `ctx.currentTime` units. */
import {PACKET_SECONDS} from './daw-mirror-wire.js';

export const START_DELAY=.12,MIN_DELAY=.06,MAX_DELAY=.5,RAISE_STEP=.02,LOWER_STEP=.005,CLEAN_SECONDS=10,OFFSET_WINDOW=5,DRIFT_LIMIT=.04,SAFETY=.006;

export class MirrorTimeline{
 constructor({delay=START_DELAY,floor=MIN_DELAY,max=MAX_DELAY,window=OFFSET_WINDOW,anchorSeconds=8}={}){
  Object.assign(this,{delay,floor,max,window,anchorSeconds});
  this.samples=[];this.offset=null;this.lastEnd=null;this.lastUnderrun=-Infinity;this.lastLower=-Infinity;this.driftSince=null;this.anchors=[];this.underruns=0;this.started=null;
 }
 reset(){this.samples=[];this.offset=null;this.lastEnd=null;this.driftSince=null;this.anchors=[];this.started=null;}
 /** One packet arrived at audio context time `arrival`. */
 observe(time,arrival){
  if(!Number.isFinite(time)||!Number.isFinite(arrival))return;
  this.samples.push({at:arrival,offset:time-arrival});
  while(this.samples.length&&arrival-this.samples[0].at>this.window)this.samples.shift();
 }
 /** The current offset estimate: the fastest path of the window (null before any packet). */
 estimate(){let best=null;for(const s of this.samples)if(best===null||s.offset>best)best=s.offset;return best;}
 /** Nothing scheduled ahead of `now`: a silence, where the offset may move. */
 idle(now){return this.lastEnd===null||this.lastEnd<=now;}
 /** Where a block of streamer time `time` (duration `duration`) plays: {ctxTime, late, reanchored}. `now` is
  *  ctx.currentTime, `outputLatency` the context's output latency (for the anchor). */
 schedule(time,now,{duration=PACKET_SECONDS,outputLatency=0,dropIfLate=false}={}){
  if(dropIfLate&&(this.offset===null||time-this.offset+this.delay<now+SAFETY))return {ctxTime:null,late:true,reanchored:false,delay:this.delay};
  const estimate=this.estimate();if(this.started===null)this.started=now;
  let reanchored=false;
  if(this.offset===null||this.idle(now)){if(estimate!==null&&estimate!==this.offset){this.offset=estimate;reanchored=true;}if(this.offset===null)this.offset=time-now;}
  else if(estimate!==null&&Math.abs(estimate-this.offset)>DRIFT_LIMIT){
   if(this.driftSince===null)this.driftSince=now;
   else if(now-this.driftSince>=this.window){this.offset=estimate;this.driftSince=null;reanchored=true;}
  }else this.driftSince=null;
  // Lower D slowly while clean.
  if(now-this.lastUnderrun>=CLEAN_SECONDS&&now-this.lastLower>=CLEAN_SECONDS&&now-this.started>=CLEAN_SECONDS&&this.delay>this.floor){this.delay=Math.max(this.floor,this.delay-LOWER_STEP);this.lastLower=now;}
  let ctxTime=time-this.offset+this.delay;
  // Keep consecutive blocks sample-contiguous (sub-2 ms differences are rounding, not timing).
  if(!reanchored&&this.lastEnd!==null&&Math.abs(ctxTime-this.lastEnd)<.002)ctxTime=this.lastEnd;
  let late=false;
  if(ctxTime<now+SAFETY){
   late=true;this.underruns++;this.lastUnderrun=now;this.lastLower=now;this.delay=Math.min(this.max,this.delay+RAISE_STEP);
   // Re-anchor on the fastest path with the larger D; if even that is past, on this packet (it plays D after now).
   const fastest=estimate??time-now;
   this.offset=time-fastest+this.delay>=now+SAFETY?fastest:time-now;ctxTime=time-this.offset+this.delay;reanchored=true;this.driftSince=null;
  }
  this.lastEnd=ctxTime+duration;
  this.anchors.push({sourceTime:time,scheduled:ctxTime,presentation:ctxTime+(Number.isFinite(outputLatency)?outputLatency:0),duration});
  while(this.anchors.length>1&&this.anchors[0].presentation<now-this.anchorSeconds)this.anchors.shift();
  return {ctxTime,late,reanchored,delay:this.delay};
 }
 /** Underrun reported after scheduling (the decode finished after the block's time). */
 underrun(now){this.underruns++;this.lastUnderrun=now;this.lastLower=now;this.delay=Math.min(this.max,this.delay+RAISE_STEP);this.lastEnd=null;}
 /** The anchor heard at ctx time `at` (latest presentation <= at; the first one before anything is heard). */
 anchorAt(at){let found=null;for(const anchor of this.anchors){if(anchor.presentation<=at)found=anchor;else break;}return found||this.anchors[0]||null;}
 /** Streamer time at the speakers at ctx time `now` (`ctx.currentTime`), or null before any block. */
 audibleAt(now){const anchor=this.anchorAt(now);return anchor?anchor.sourceTime+(now-anchor.presentation):null;}
}

/** Streamer source time heard at acoustic ctx time `at`, only inside a played block (recording, section 8.5). */
export function coveredSourceTime(anchors,at){
 for(let i=anchors.length-1;i>=0;i--){const a=anchors[i];if(a.presentation<=at){return at<a.presentation+a.duration?a.sourceTime+(at-a.presentation):null;}}
 return null;
}

/** Section 7 playhead: the tick drawn while playing. `pos` = {tick, ppq, playing, bpm, time}. */
export function playheadTick(pos,audible){
 if(!pos||!Number.isFinite(pos.tick))return null;
 if(!pos.playing||!Number.isFinite(audible)||!Number.isFinite(pos.time))return pos.tick;
 const ppq=pos.ppq>0?pos.ppq:96,bpm=pos.bpm>0?pos.bpm:120;
 return pos.tick+(audible-pos.time)*bpm/60*ppq;
}

/** Seq tracking with the redundant previous packet: which Opus frames to decode for an arriving packet.
 *  Returns [{seq, time, opus, recovered}] in play order; [] for duplicates / stale packets. */
export class PacketSequencer{
 constructor(){this.reset();}
 reset(){this.stream=null;this.last=null;}
 accept(packet){
  if(!packet)return [];
  if(packet.kind==='end'){if(this.stream===packet.stream)this.reset();return [];}
  if(this.stream!==packet.stream){this.stream=packet.stream;this.last=null;}
  const out=[];
  if(this.last!==null){
   if(packet.seq<=this.last)return [];
   if(packet.seq===this.last+2&&packet.previous.length)out.push({seq:packet.seq-1,time:packet.time-PACKET_SECONDS,opus:packet.previous,recovered:true});
  }
  out.push({seq:packet.seq,time:packet.time,opus:packet.current,recovered:false});
  this.last=packet.seq;return out;
 }
}
