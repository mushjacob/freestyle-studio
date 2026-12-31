/** A note take makes its pattern longer for as long as it is played, and the pattern's clip on the Playlist with it.
 * Pure: beats and project data in, beats out. Freestyle's own studio does the same (whole bars, up to 64). */
import {patternLengthBeats} from './pattern-preview.js';
export const MAX_TAKE_BARS=64;
const close=.02;
/** The song loop in beats that a take at `beat` goes round in. Null: it is off, or the take is behind it already. */
export function takeLoop(clock,beat){
 const perSec=Number(clock?.bpm)/60,start=Number(clock?.loopStartSec)*perSec,end=Number(clock?.loopEndSec)*perSec;
 return clock?.loopEnabled===true&&start>=0&&end-start>close&&beat<end?{start,end}:null;
}
const barOf=beat=>Math.floor(beat/4+1e-6)*4;
/** The earliest beat the take comes to: with a loop around the playhead that is where the loop starts again. A pattern cannot hold a loop
 * of more than 64 bars; then the take is about what comes from the playhead on. */
const takeFrom=(beat,loop)=>loop&&beat>=loop.start&&loop.end-barOf(loop.start)<=MAX_TAKE_BARS*4+close?loop.start:beat;
/** The bar a take's own clip begins at. */
export const ownTakeStart=(beat,loop=null)=>barOf(takeFrom(beat,loop));
/** The clip a take in the song grows: the only one of its pattern, with the playhead in it or right behind it. */
function clipAt(project,pattern,beat,loop=null){
 const clips=(project.clips||[]).filter(clip=>clip.patternId===pattern.id),clip=clips[0],length=patternLengthBeats(pattern),raw=clip?.cloudRaw||{};
 if(clips.length!==1||clip.muted||raw.muted||Number(raw.offsetMs??raw.offset_ms)>0||Number(raw.loopPhaseMs??raw.loop_phase_ms)>0)return null;
 const from=takeFrom(beat,loop);
 return Math.abs(clip.length-length)<=close&&from>=clip.start-close&&from<=clip.start+length+close&&(beat-clip.start)/4<MAX_TAKE_BARS?clip:null;
}
/** A take in the song that needs a clip of its own, placed at the bar the playhead is in. `pattern`: a new pattern, too. That is so when
 * the selected one stands in the song more than once, repeats or is cut (a longer pattern would change all of that), or stands elsewhere.
 * Null: the take goes into the clip under the playhead. */
export function ownTakeClip(project,pattern,{mode='song',beat=0,loop=null}={}){
 if(mode!=='song'||!(beat>=0)||!pattern||clipAt(project,pattern,beat,loop))return null;
 return{start:ownTakeStart(beat,loop),pattern:!patternIsEmpty(pattern)||(project.clips||[]).some(clip=>clip.patternId===pattern.id)};
}
/** Where in the pattern the take begins, and the clip that grows. Null: the take goes round in the pattern as it is (overdubbing a
 * loop that already plays). `beat`: the song position (song mode) or the pattern position (pattern mode) the take begins at. */
export function growingTake(project,pattern,{mode='song',beat=0,playing=false,loop=null}={}){
 const length=patternLengthBeats(pattern);if(!(length>0)||!(beat>=0))return null;
 if(mode==='pattern')return playing?null:{startBeat:beat%length,clipId:null};
 const clip=clipAt(project,pattern,beat,loop);return clip?{startBeat:Math.max(0,beat-clip.start),clipId:clip.id}:null;
}
export function patternIsEmpty(pattern){return !Object.values(pattern?.notes||{}).some(notes=>notes?.length)&&!Object.values(pattern?.steps||{}).some(steps=>Object.values(steps||{}).some(Boolean));}
/** The bars the pattern needs while the take is at `beat`: a new bar comes just before the take reaches it. `end`: the beat of the
 * pattern at which the song's loop starts again; no bar comes after that. */
export function takeBars(beat,bars,{ahead=.25,end=Infinity}={}){return Math.max(bars,Math.min(MAX_TAKE_BARS,Math.ceil(end/4-1e-6),Math.floor((Math.max(0,beat)+ahead)/4)+1));}
/** Where a growing take is. `beat` only moves forward: how long a note is held. `at` is the place in the pattern, straight from the
 * song position: a loop may start again as often as it likes, or be switched on or off during the take. Below 0 the song is before the
 * take's clip: nothing can be kept there. `reach`: the furthest `at`.
 * A pattern that plays by itself starts again after `round` beats. */
export class TakePlace{
 constructor({raw,startBeat=0,round=0}){Object.assign(this,{raw,origin:raw-startBeat,round,beat:startBeat,at:startBeat,reach:startBeat});}
 /** The clock is at `raw`. Returns the place in the pattern where the loop ended when it has just started again, else null. */
 move(raw,clock=null){
  if(!Number.isFinite(raw))return null;const loop=this.round?null:takeLoop(clock,this.raw),span=loop?loop.end-loop.start:0;let ended=null;
  // The clock may run a moment past the end of the loop before it follows.
  if(loop&&raw>=loop.end)raw=loop.start+(raw-loop.end)%span;
  const back=this.raw-raw;
  if(back>Math.min(.5,loop?span/2:.5)){if(loop&&raw>=loop.start-close){this.beat+=loop.end-this.raw+Math.max(0,raw-loop.start);ended=loop.end-this.origin;}this.raw=raw;}
  else if(back<0){this.beat-=back;this.raw=raw;}
  const at=this.raw-this.origin;this.at=this.round?Math.max(0,at)%this.round:at>-close?Math.max(0,at):at;this.reach=Math.max(this.reach,this.at);return ended;
 }
}
/** How long a pattern clip is drawn while its pattern's new length is being saved: Freestyle keeps a clip that shows its whole
 * pattern as long as that pattern, but answers with the pattern first and with the clip a moment later.
 * length(clip, shown, saved): `saved` is the project as Freestyle has it, `shown` as it is on screen. */
export class ClipsFollowPattern{
 constructor({now=()=>performance.now(),waitMs=15000}={}){Object.assign(this,{now,waitMs});this.from=new Map();}
 length(clip,shown,saved){
  const now=shown?.patterns?.find(item=>item.id===clip.patternId),before=saved?.patterns?.find(item=>item.id===clip.patternId),raw=clip.cloudRaw||{};
  if(!now||Number(raw.offsetMs??raw.offset_ms)>0)return clip.length;
  const to=patternLengthBeats(now),is=before?patternLengthBeats(before):to,same=length=>Math.abs(clip.length-length)<=close;
  if(is!==to&&same(is))this.from.set(clip.id,{length:is,until:this.now()+this.waitMs});
  const from=this.from.get(clip.id);if(!from)return clip.length;
  if(same(to)||!same(from.length)||this.now()>from.until){this.from.delete(clip.id);return clip.length;}
  return to;
 }
}
