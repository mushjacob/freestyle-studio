/** A note take makes its pattern longer for as long as it is played, and the pattern's clip on the Playlist with it.
 * Pure: beats and project data in, beats out. Freestyle's own studio does the same (whole bars, up to 64). */
import {patternLengthBeats} from './pattern-preview.js';
export const MAX_TAKE_BARS=64;
const close=.02;
/** The clip a take in the song grows: the only one of its pattern, with the playhead in it or right behind it. */
function clipAt(project,pattern,beat){
 const clips=(project.clips||[]).filter(clip=>clip.patternId===pattern.id),clip=clips[0],length=patternLengthBeats(pattern),raw=clip?.cloudRaw||{};
 if(clips.length!==1||clip.muted||raw.muted||Number(raw.offsetMs??raw.offset_ms)>0||Number(raw.loopPhaseMs??raw.loop_phase_ms)>0)return null;
 return Math.abs(clip.length-length)<=close&&beat>=clip.start-close&&beat<=clip.start+length+close&&(beat-clip.start)/4<MAX_TAKE_BARS?clip:null;
}
/** A take in the song that needs a clip of its own, placed at the bar the playhead is in. `pattern`: a new pattern, too. That is so when
 * the selected one stands in the song more than once, repeats or is cut (a longer pattern would change all of that), or stands elsewhere.
 * Null: the take goes into the clip under the playhead. */
export function ownTakeClip(project,pattern,{mode='song',beat=0}={}){
 if(mode!=='song'||!(beat>=0)||!pattern||clipAt(project,pattern,beat))return null;
 return{start:Math.floor(beat/4+1e-6)*4,pattern:!patternIsEmpty(pattern)||(project.clips||[]).some(clip=>clip.patternId===pattern.id)};
}
/** Where in the pattern the take begins, and the clip that grows. Null: the take goes round in the pattern as it is (overdubbing a
 * loop that already plays). `beat`: the song position (song mode) or the pattern position (pattern mode) the take begins at. */
export function growingTake(project,pattern,{mode='song',beat=0,playing=false}={}){
 const length=patternLengthBeats(pattern);if(!(length>0)||!(beat>=0))return null;
 if(mode==='pattern')return playing?null:{startBeat:beat%length,clipId:null};
 const clip=clipAt(project,pattern,beat);return clip?{startBeat:Math.max(0,beat-clip.start),clipId:clip.id}:null;
}
export function patternIsEmpty(pattern){return !Object.values(pattern?.notes||{}).some(notes=>notes?.length)&&!Object.values(pattern?.steps||{}).some(steps=>Object.values(steps||{}).some(Boolean));}
/** The bars the pattern needs while the take is at `beat`: a new bar comes just before the take reaches it. */
export function takeBars(beat,bars,ahead=.25){return Math.max(bars,Math.min(MAX_TAKE_BARS,Math.floor((Math.max(0,beat)+ahead)/4)+1));}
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
