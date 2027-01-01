/** A few seconds after a take or an import is saved, Freestyle finishes its clip: the clip gets its audio source, and its length the
 * exact value (3.387 becomes 3.386667 seconds), in any order. Nobody edited anything, so Undo steps made before that stay usable; they carry the
 * finished values from then on. */
const finite=value=>typeof value==='number'&&Number.isFinite(value),object=value=>!!value&&typeof value==='object';
const LENGTHS=['durationSec','sourceDurationSec','audioFullDurationSec'],WITHIN_SEC=.002;
const near=(a,b,within=WITHIN_SEC)=>finite(a)&&finite(b)&&Math.abs(a-b)<=within;

/** Freestyle keeps the start of a clip in whole milliseconds and its length and offset in millionths of a second: what is sent is already
 * the value that is saved, so that the saved clip is recognised again. */
export const storedMs=value=>Math.round(value),storedSeconds=value=>Math.round(value*1e6)/1e6;
/** The same start, once as it was worked out and once as it is saved. */
export const sameStart=(a,b)=>near(a,b,.5);

/** Is `after` the same saved clip as `before`, only finished? A take that was trimmed before its source arrived gets a source of the trimmed
 * length, at once or a second later (the rest of the recording is still there). One that arrives with any other length is another recording. */
export function finishedClip(before,after){
 if(!before||!after||before.id!==after.id)return false;
 const arrived=!before.audioSourceId&&typeof after.audioSourceId==='string'&&!!after.audioSourceId,same=!!before.audioSourceId&&before.audioSourceId===after.audioSourceId;
 if(!LENGTHS.every(key=>before[key]===after[key]||before[key]==null||near(before[key],after[key])||key!=='durationSec'&&(same||arrived&&near(after[key],after.durationSec))))return false;
 return arrived||(before.audioSourceId||null)===(after.audioSourceId||null)&&LENGTHS.some(key=>before[key]!==after[key]);
}
/** The clips Freestyle finished between two saved projects: id → {from,to}. */
export function finishedClips(before,after){
 const rows=new Map((after?.clips||[]).map(clip=>[clip.id,clip])),found=new Map();
 for(const clip of before?.clips||[])if(finishedClip(clip,rows.get(clip.id)))found.set(clip.id,{from:clip,to:rows.get(clip.id)});return found;
}
/** One difference between two views of a project (path from the clip on): does it come from finishing that clip? */
export function finishingChange(path,before,after){return /(?:^|\/)audioSourceId$/.test(path)?!before&&typeof after==='string':near(before,after,/Ms$/.test(path)?2:.01);}
/** Puts the finished values into everything that was retained of these clips: saved rows and Undo sides. */
export function carryFinished(value,clips,depth=0){
 if(!clips.size||!object(value)||depth>12)return value;
 const own=clips.get(value.id)||null;
 if(own&&'startMs' in value&&belongs(value,own))finish(value,own);
 const side=clips.get(value.clipId)||null;
 if(side&&object(value.geometry)&&object(value.metadata)&&belongs(value.metadata,side)){
  if(near(value.geometry.duration_sec,side.from.durationSec))value.geometry.duration_sec=side.to.durationSec;finish(value.metadata,side);
 }
 for(const item of Array.isArray(value)?value:Object.values(value))carryFinished(item,clips,depth+1);return value;
}
/** The curves of these clips end where the clip ends now. */
export function carryCurves(envelopes,clips){
 for(const row of envelopes||[]){const own=clips.get(row.clipId??row.clip_id);if(own)for(const point of row.points||[])if(near(point?.timeSec,own.from.durationSec,1e-5))point.timeSec=own.to.durationSec;}
 return envelopes;
}
/** The same recording: it has no source yet, or this one. */
const belongs=(row,{to})=>!row.audioSourceId||row.audioSourceId===to.audioSourceId;
function finish(row,{from,to}){if(to.audioSourceId)row.audioSourceId=to.audioSourceId;for(const key of LENGTHS)if(near(row[key],from[key]))row[key]=to[key];}
/** Freestyle finds the key of a project that has none from its first take (and forgets it with that take). */
const KEY=['key','scale'],found=(before,after)=>(before==null)!==(after==null)&&typeof (before??after)==='string';
export function detectedKey(path,before,after){return /^\/(?:savedMetadata|outside)\/(?:key|scale)$/.test(path)&&found(before,after);}
export function carryKey(before,after){for(const field of KEY)if(found(before?.[field],after?.[field]))before[field]=after[field];return before;}
