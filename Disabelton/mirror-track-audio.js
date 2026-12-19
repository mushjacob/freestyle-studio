import {tuneAudioReceiver} from './mirror-profile.js';
/** DAW mirror audio as a WebRTC track (desktop 0.4.43 and later).
 *
 *  A browser that sends `caps.audioTrack: true` in its `want` gets FL Studio's mix as a send-only Opus track (48 kHz
 *  stereo, 192 kbit/s) on the mirror's peer connection instead of `FA` packets on `mirror-audio`. The streamer names
 *  the track on the `mirror` channel after every offer/answer round:
 *
 *    {"t":"audio","mid":"3","codec":"opus","sampleRate":48000,"channels":2,"bitrate":192000,"sessionMinusWall":0.0123}
 *
 *  `sessionMinusWall` is in SECONDS: the streamer's session clock minus its wall clock (both Unix seconds). The track's
 *  RTCP sender reports carry the streamer's wall clock, so
 *
 *    session time at the speakers (s) = (remoteTimestamp + (now - timestamp) - jitter buffer - playout) / 1000
 *                                       + sessionMinusWall
 *
 *  with the `remote-outbound-rtp` stat's `remoteTimestamp` / `timestamp` (ms) and the receiver's jitter-buffer and
 *  playout delays (ms). That time is on the clock of `pos.time` (seconds), so mirror-timeline.js `playheadTick` takes
 *  it as it takes the packet player's `audibleSourceTime()`.
 *
 *  The track plays through one hidden `<video playsinline>` element that a user gesture primes (autoplay policy).
 *  Everything that touches the page is injected, so the logic runs under node:test. */

// Match Default Studio's receiver capabilities. These are ceilings, not the sender's target bitrate.
const opusReceiveParams='stereo=1;sprop-stereo=1;maxplaybackrate=48000;maxaveragebitrate=510000';

/** The answer SDP with stereo Opus on the Opus `a=fmtp` line of every `m=audio` section
 *  (libwebrtc decodes to mono without `stereo=1` in the receiver's description). Other parameters are kept; an SDP
 *  without Opus is returned as it is. */
export function stereoOpusSdp(sdp){
 if(typeof sdp!=='string'||!sdp)return sdp;
 const newline=sdp.includes('\r\n')?'\r\n':'\n',lines=sdp.split(newline);
 for(let index=0;index<lines.length;index++){
  if(!lines[index].startsWith('m=audio'))continue;
  let end=index+1;while(end<lines.length&&!lines[end].startsWith('m='))end++;
  let payload=null,rtpmap=-1;
  for(let i=index+1;i<end;i++){const m=/^a=rtpmap:(\d+) opus\/48000/i.exec(lines[i]);if(m){payload=m[1];rtpmap=i;break;}}
  if(payload===null){index=end-1;continue;}
  const prefix=`a=fmtp:${payload} `;let at=-1;for(let i=index+1;i<end;i++)if(lines[i].startsWith(prefix)){at=i;break;}
  if(at>=0){
   const params=lines[at].slice(prefix.length).split(';').map(part=>part.trim()).filter(Boolean).filter(part=>!/^(?:(?:sprop-)?stereo|maxplaybackrate|maxaveragebitrate)\s*(?:=|$)/i.test(part));
   lines[at]=prefix+[...params,opusReceiveParams].join(';');
  }else{lines.splice(rtpmap+1,0,prefix+opusReceiveParams);end++;}
  index=end-1;
 }
 return lines.join(newline);
}

const finite=value=>typeof value==='number'&&Number.isFinite(value);
export const STATS_POLL_MS=100,CLOCK_ALPHA=.15;

/** Which streamer time is at the speakers, from the receiver's statistics.
 *  `update(stats, {mid, at})` takes one `getStats()` result (anything iterable over the stat objects, or an
 *  RTCStatsReport) polled at `at` (ms on any steady clock); `wallAt(at)` is the streamer's wall clock (Unix ms) of
 *  the sound at the speakers at `at`. The jitter-buffer and playout delays are the mean of each poll's new samples,
 *  smoothed (EWMA 0.15), as the default Studio smooths them. */
export class TrackClock{
 constructor({alpha=CLOCK_ALPHA}={}){this.alpha=alpha;this.reset();}
 reset(){this.base=null;this.polledAt=null;this.jitter=null;this.playout=null;this.last=null;this.remoteTimestamp=null;}
 smooth(current,sample){return current===null?sample:current+(sample-current)*this.alpha;}
 update(stats,{mid=null,at}={}){
  const list=[];
  try{if(typeof stats?.values==='function')for(const s of stats.values())list.push(s);else if(stats&&typeof stats[Symbol.iterator]==='function')for(const s of stats)list.push(Array.isArray(s)?s[1]:s);}catch{return false;}
  const audio=s=>s&&(s.kind==='audio'||s.mediaType==='audio');
  const inbound=list.find(s=>s?.type==='inbound-rtp'&&audio(s)&&(mid==null||s.mid==null||String(s.mid)===String(mid)));
  if(!inbound||!finite(at))return false;
  const remote=list.find(s=>s?.type==='remote-outbound-rtp'&&(inbound.remoteId!=null?s.id===inbound.remoteId:audio(s)&&s.ssrc===inbound.ssrc))||null;
  const playout=list.find(s=>s?.type==='media-playout'&&(inbound.playoutId==null||s.id===inbound.playoutId))||null;
  const now={delay:inbound.jitterBufferDelay,emitted:inbound.jitterBufferEmittedCount,out:playout?.totalPlayoutDelay,samples:playout?.totalSamplesCount},last=this.last;
  // Per-poll means: (delay added) / (samples added) since the last poll; the lifetime mean seeds the first value.
  const mean=(total,count,lastTotal,lastCount)=>{
   if(!finite(total)||!finite(count)||count<=0)return null;
   if(finite(lastTotal)&&finite(lastCount)&&count>=lastCount&&total>=lastTotal)return count>lastCount?(total-lastTotal)/(count-lastCount):null;
   return total/count;
  };
  const jitter=mean(now.delay,now.emitted,last?.delay,last?.emitted);if(jitter!==null&&jitter>=0&&jitter<10)this.jitter=this.smooth(this.jitter,jitter);
  const out=mean(now.out,now.samples,last?.out,last?.samples);if(out!==null&&out>=0&&out<10)this.playout=this.smooth(this.playout,out);
  this.last=now;
  if(remote&&finite(remote.remoteTimestamp)&&finite(remote.timestamp)&&remote.remoteTimestamp>0){
   // `timestamp` is this page's clock when the sender report arrived, `remoteTimestamp` the streamer's wall clock
   // in it. The report's own `timestamp` of now (`inbound.timestamp`) stands for "now" on the statistics' clock.
   const statsNow=finite(inbound.timestamp)?inbound.timestamp:remote.timestamp;
   this.base=remote.remoteTimestamp+Math.max(0,statsNow-remote.timestamp);this.polledAt=at;this.remoteTimestamp=remote.remoteTimestamp;
  }
  return true;
 }
 get known(){return this.base!==null;}
 /** The streamer's wall clock (Unix ms) of what is at the speakers at `at`; null before the first sender report. */
 wallAt(at){
  if(this.base===null||!finite(at))return null;
  return this.base+(at-this.polledAt)-(this.jitter??0)*1000-(this.playout??0)*1000;
 }
 /** Session time (seconds, the clock of `pos.time`) at the speakers at `at`. `sessionMinusWall` is in seconds. */
 sessionAt(at,sessionMinusWall=0){const wall=this.wallAt(at);return wall===null?null:wall/1000+(finite(sessionMinusWall)?sessionMinusWall:0);}
}

/** Plays the mirror's audio track and knows its playhead.
 *  `offer({mid, track})` takes every audio track of the peer connection (`ontrack`); `announce({mid,
 *  sessionMinusWall})` is the streamer's `audio` message: only the track it names is played. `prime()` on a user
 *  gesture. `active` (a named, live track is attached) tells the caller to drop `FA` mix packets; without a track it
 *  stays false and the packet player goes on as before. */
export class MirrorTrackAudio{
 constructor({document:doc=globalThis.document,createStream=tracks=>new MediaStream(tracks),getStats=()=>null,now=()=>performance.now(),
  setInterval:every=(fn,ms)=>globalThis.setInterval(fn,ms),clearInterval:stopEvery=id=>globalThis.clearInterval(id),
  audioSession=globalThis.navigator?.audioSession,onPlaying=()=>{},onBlocked=()=>{},log=()=>{}}={}){
  Object.assign(this,{doc,createStream,getStats,now,every,stopEvery,audioSession,onPlaying,onBlocked,log});
  this.element=null;this.tracks=new Map();this.mid=null;this.sessionMinusWall=0;this.attached=null;this.blocked=false;this.primed=false;
  this.volume=1;this.outputMuted=false;this.playing=false;this.timer=null;this.polling=false;this.clock=new TrackClock();this.off=[];this.closed=false;
 }
 /** The hidden `<video playsinline>` sink (made once). */
 sink(){
  if(this.element||this.closed||!this.doc?.createElement)return this.element;
  const el=this.element=this.doc.createElement('video');
  el.playsInline=true;el.autoplay=true;el.controls=false;
  try{el.setAttribute('playsinline','');el.setAttribute('aria-hidden','true');el.className='mirror-track-audio';
   el.style.cssText='position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none';}catch{}
  el.muted=this.outputMuted;el.volume=this.volume;
  for(const type of ['playing','pause','ended','emptied']){const fn=()=>this.refreshPlaying();try{el.addEventListener?.(type,fn);}catch{}}
  try{(this.doc.body||this.doc.documentElement)?.append?.(el);}catch{}
  return el;
 }
 /** A user gesture: make the element and start it, so a track that arrives later plays without another click. */
 prime(){
  if(this.closed)return;
  try{if(this.audioSession&&!['playback','play-and-record'].includes(this.audioSession.type))this.audioSession.type='playback';}catch{}
  const el=this.sink();if(!el)return;
  if(!el.srcObject){try{el.srcObject=this.createStream([]);}catch{}}
  this.primed=true;
  if(el.paused!==false||this.blocked)this.play();
 }
 play(){
  const el=this.element;if(!el||typeof el.play!=='function')return;
  let result;try{result=el.play();}catch(error){this.blocked=true;this.refreshPlaying();return;}
  if(result&&typeof result.then==='function')result.then(()=>{this.blocked=false;this.refreshPlaying();},error=>{
   // NotAllowedError: no gesture yet (the next one retries). AbortError: a newer srcObject replaced this one.
   if(error?.name!=='AbortError'){this.blocked=true;this.log('mirror audio track could not start',error?.name||error);}
   this.refreshPlaying();
  });
  else{this.blocked=false;this.refreshPlaying();}
 }
 /** An audio track of the peer connection (`ontrack`). */
 offer({mid,track,receiver}={}){
  if(this.closed||mid==null||!track)return;
  tuneAudioReceiver(receiver);
  const key=String(mid);this.tracks.set(key,track);
  if(this.mid===key)this.attach();
 }
 /** The streamer's `{t:"audio", mid, sessionMinusWall}`; `mid: null` means no track (back to `FA` packets). */
 announce({mid,sessionMinusWall}={}){
  if(this.closed)return;
  this.sessionMinusWall=finite(sessionMinusWall)?sessionMinusWall:0;
  const key=mid==null?null:String(mid);
  if(key!==this.mid){this.mid=key;this.clock.reset();}
  if(key===null)this.detach();else this.attach();
 }
 attach(){
  const track=this.mid!==null?this.tracks.get(this.mid):null;
  if(!track||track.readyState==='ended'){if(this.attached&&this.attached!==track)this.detach();return;}
  if(this.attached===track)return;
  this.detach();
  const el=this.sink();if(!el)return;
  this.attached=track;
  const refresh=()=>this.refreshPlaying(),ended=()=>{if(this.attached===track)this.detach();};
  for(const [type,fn]of [['mute',refresh],['unmute',refresh],['ended',ended]]){try{track.addEventListener?.(type,fn);this.off.push(()=>track.removeEventListener?.(type,fn));}catch{}}
  try{el.srcObject=this.createStream([track]);}catch(error){this.log('mirror audio track could not be attached',error);this.detach();return;}
  el.muted=this.outputMuted;el.volume=this.volume;
  this.play();
  if(this.timer===null)this.timer=this.every(()=>this.poll(),STATS_POLL_MS);
  this.poll();this.refreshPlaying();
 }
 detach(){
  for(const off of this.off.splice(0))try{off();}catch{}
  if(this.timer!==null)this.stopEvery(this.timer);this.timer=null;
  const had=!!this.attached;this.attached=null;this.clock.reset();
  if(had&&this.element){try{this.element.srcObject=this.primed?this.createStream([]):null;}catch{}}
  this.refreshPlaying();
 }
 poll(){
  this.refreshPlaying();
  if(this.polling||!this.attached)return;
  let pending;try{pending=this.getStats();}catch{return;}
  if(!pending||typeof pending.then!=='function')return;
  const track=this.attached,mid=this.mid;this.polling=true;
  pending.then(stats=>{if(this.attached===track&&this.mid===mid)this.clock.update(stats,{mid,at:this.now()});},()=>{}).finally(()=>{this.polling=false;});
 }
 /** A named live track is attached: `FA` mix packets are not played. */
 get active(){return !!this.attached&&this.attached.readyState!=='ended';}
 isPlaying(){const el=this.element;return this.active&&!!el&&el.paused===false&&!this.blocked&&this.attached.muted!==true;}
 refreshPlaying(){
  const blocked=this.active&&this.blocked;
  if(blocked!==this.reportedBlocked){this.reportedBlocked=blocked;this.onBlocked(blocked);}
  const playing=this.isPlaying();if(playing!==this.playing){this.playing=playing;try{this.onPlaying(playing);}catch(error){this.log('onPlaying failed',error);}}}
 /** Session time (seconds) at the speakers now; null without a track or before the first sender report. */
 audibleSourceTime(){return this.active?this.clock.sessionAt(this.now(),this.sessionMinusWall):null;}
 setVolume(value){this.volume=Math.max(0,Math.min(1,Number(value)||0));if(this.element)this.element.volume=this.volume;}
 /** The view is hidden: silent, still running. */
 setOutputMuted(on){this.outputMuted=!!on;if(this.element)this.element.muted=this.outputMuted;}
 /** The mirror dropped: forget its tracks (the primed element stays for the next connection). */
 reset(){this.tracks.clear();this.mid=null;this.sessionMinusWall=0;this.detach();}
 close(){
  this.reset();this.closed=true;
  const el=this.element;this.element=null;
  if(el){try{el.pause?.();el.srcObject=null;el.remove?.();}catch{}}
  if(this.playing){this.playing=false;try{this.onPlaying(false);}catch{}}
 }
}
