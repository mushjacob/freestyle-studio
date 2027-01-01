import {finishedClips,carryFinished,carryCurves,carryKey,sameStart} from './finished-clips.js';
/** Is the project still as an Undo step left it? Only what the step is about counts. Not in its way: what Freestyle fills in by itself a few
 * seconds after a take (its finished clip, the key it found), and what is set elsewhere and says nothing about clips (Mute, Solo, level, pan,
 * colours, the title). `state` is {project, placements, envelopes, …}; the result is a copy of `expected` with those taken from `actual`. */
const MIX=['volume','pan','muted','solo','soloed','mixExplicit','busId','sends','polarityInverted','stereoSeparation','swapLr','color','colorOrigin','updatedAt'];
export function asNow(expected,actual,{lanes='all'}={}){
 const kept=structuredClone(expected),was=kept.project,now=actual.project;if(!was||!now)return kept;
 const finished=finishedClips(structuredClone(was),now);carryFinished(was,finished);carryCurves(kept.envelopes,finished);carryKey(was,now);
 const saved=new Map((now.clips||[]).map(clip=>[clip.id,clip]));for(const clip of was.clips||[]){const row=saved.get(clip.id);if(row&&sameStart(row.startMs,clip.startMs))clip.startMs=row.startMs;}
 const rows=new Map((now.lanes||[]).map(lane=>[lane.id,lane])),own=(was.lanes||[]).map(lane=>{const row=rows.get(lane.id);if(!row)return lane;if(lanes==='all')return structuredClone(row);const out={...lane};for(const field of MIX){if(field in row)out[field]=structuredClone(row[field]);else delete out[field];}return out;});
 if(Array.isArray(kept.envelopes)&&Array.isArray(actual.envelopes))kept.envelopes=unsavedCurves(kept.envelopes,actual.envelopes,was.clips);
 kept.project={...structuredClone(now),clips:was.clips,...'placements'in was?{placements:was.placements}:{},...was.counts?{counts:was.counts}:{},lanes:own};return kept;
}
/** A clip nobody drew a curve for still has one: Freestyle works it out from the clip, so it ends where the clip ends now. It is nobody's edit. */
function unsavedCurves(expected,actual,clips=[]){
 const own=new Set(clips.map(clip=>clip.id)),workedOut=row=>row.persisted===false&&own.has(row.clipId??row.clip_id);
 return[...expected.filter(row=>!workedOut(row)),...structuredClone(actual.filter(workedOut))];
}
/** Only the clips `ids` and their envelopes: what an edit of these clips has to find as it left them. */
export function onlyClips(state,ids){
 const own=new Set(ids),{counts,placements,lanes,...project}=state.project;return{...state,project:{...project,lanes:[],clips:state.project.clips.filter(clip=>own.has(clip.id))},placements:[],envelopes:(state.envelopes||[]).filter(row=>own.has(row.clipId??row.clip_id))};
}
