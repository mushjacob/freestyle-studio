/** A new tempo and the pattern clips on it, saved in one step: PUT /projects/{id}/tempo with {bpm, placements:'keep_beat'}. Pattern clips and the
 * automation drawn on them keep their beat, audio clips keep their time, all together or not at all. A server that does not know the field refuses it
 * or leaves it out of its answer; the view then writes the clips itself, as before. */
export const KEEP_BEAT='keep_beat';
const LENGTHS=['durationMs','loopDurationMs','loopPhaseMs','offsetMs','windowMs','repeatCount'],finite=value=>typeof value==='number'&&Number.isFinite(value),object=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const same=(a,b)=>{if(Object.is(a,b))return true;if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(key=>Object.hasOwn(b,key)&&same(a[key],b[key]));};

const moving=result=>{for(let body=result,depth=0;object(body)&&depth<4;body=body.response,depth++)if(body.placementsMode===KEEP_BEAT&&Array.isArray(body.placements))return body;return null;};
/** The saved pattern clips of an answer that moved them, by id. Null: this server left them where they were. */
export function keptBeats(result){const body=moving(result);return body&&new Map(body.placements.map(row=>[row?.id,row]));}
/** The tempo that this one replaced. Somebody else can have set it a moment before, so the server knows it and the view may not. */
export function replacedTempo(result,otherwise){const bpm=moving(result)?.previousBpm;return finite(bpm)?bpm:otherwise;}
// Nothing was carried out.
const REFUSED=new Set([400,401,403,404,409,412,422,423,428,429,503]);
/** An answer that got lost is asked for once more with the same key: the server repeats it and does nothing twice. */
async function answered(send,key=globalThis.crypto?.randomUUID?.()||`tempo-${Date.now()}-${Math.random().toString(36).slice(2)}`){
 try{return await send({idempotencyKey:key});}
 catch(error){if(error?.name==='AbortError'||error?.code==='action_scope_changed'||error?.dispatched===false||REFUSED.has(Number(error?.status)))throw error;return send({idempotencyKey:key});}
}
/** Sends the tempo that way, and once more the plain way when the field is refused (400, nothing saved). `memory` keeps that for the next time. */
export async function saveTempo(bpm,send,memory={}){
 if(memory.plainTempo!==true)try{return keptBeats(await answered(options=>send({bpm,placements:KEEP_BEAT},options)));}catch(error){if(Number(error?.status)!==400||error?.operationUncertain===true)throw error;}
 await send({bpm});memory.plainTempo=true;return null;
}
/** A pattern clip that was not edited itself: it is on its beat, and each length is the old one or what that is at the new tempo. */
export function onlyFollows(before,wanted,bpm,to){
 const factor=bpm/to,was=before?.cloudRaw,now=wanted?.cloudRaw;
 if(object(was)&&object(now))for(const key of LENGTHS){const a=was[key]??null,b=now[key]??null;if(a!==b&&!(key!=='repeatCount'&&finite(a)&&finite(b)&&Math.abs(b-a*factor)<=.5+.5*factor+.01))return false;}
 const own=row=>{const {start,length,cloudRaw,...rest}=row||{},raw=object(cloudRaw)?{...cloudRaw}:cloudRaw;if(object(raw))for(const key of[...LENGTHS,'startMs','timingBpm','updatedAt','updated_at'])delete raw[key];return{rest,raw};};
 const near=(a,b)=>a===b||finite(a)&&finite(b)&&Math.abs(a-b)*60000/bpm<=.51;
 return !!before&&!!wanted&&near(before.start,wanted.start)&&near(before.length,wanted.length)&&same(own(before),own(wanted));
}
/** A clip that was edited in the same save: the lengths it did not change itself are the ones saved with the tempo. */
export function withKeptLengths(dto,before,row){
 if(!object(row))return dto;const out={...dto};
 for(const key of LENGTHS)if(key in out&&row[key]!==undefined&&(out[key]===before[key]||finite(out[key])&&finite(row[key])&&Math.abs(out[key]-row[key])<=1))out[key]=row[key];
 return out;
}
/** Nothing but the tempo was edited (what the view works out for showing a pattern is no edit of it). */
export function tempoOnly(before,next){
 if(!object(before)||!object(next)||!finite(before.bpm)||!finite(next.bpm)||before.bpm===next.bpm)return false;
 const shown=value=>Array.isArray(value)?value.map(row=>{if(!object(row))return row;const {cloudStepPiano,...own}=row;return own;}):value;
 for(const key of new Set([...Object.keys(before),...Object.keys(next)]))if(!['bpm','bpmSource','clips','cloud','selectedPattern','loop'].includes(key)&&!same(shown(before[key]),shown(next[key])))return false;
 const was=new Map((before.clips||[]).map(clip=>[clip.id,clip]));return was.size===(next.clips||[]).length&&(next.clips||[]).every(clip=>onlyFollows(was.get(clip.id),clip,before.bpm,next.bpm));
}
/** Undo and Redo of a typed tempo: the same request with the other tempo. A tempo somebody set since is not written over. */
export function tempoStep({engine,from,to}){
 const notSent=message=>Object.assign(new Error(message),{dispatched:false}),now=()=>Number(engine.session.rawProject?.bpm);
 const set=async(bpm,expected)=>{
  const session=engine.session;await session.refresh();if(Math.abs(now()-expected)>.0005)throw notSent(`The tempo is ${now()} BPM by now. History will not overwrite it.`);
  const revision=session.rawProject?.timingMap?.revision;let result;
  try{result=await answered(options=>session.action('set_project_tempo',{bpm,placements:KEEP_BEAT},{refresh:false,...options,...Number.isInteger(revision)&&revision>=0?{ifMatch:JSON.stringify(String(revision))}:{}}));}
  catch(error){if(REFUSED.has(Number(error?.status)))error.dispatched=false;throw error;}
  if(!keptBeats(result))throw Object.assign(new Error('Freestyle saved the tempo without its pattern clips.'),{operationUncertain:true});
  await session.refresh();if(Math.abs(now()-bpm)>.0005)throw Object.assign(new Error('Freestyle has not confirmed the tempo.'),{operationUncertain:true});
  return{bpm,clips:keptBeats(result).size};
 };
 // Shown at once: the tempo, and the clips on their beats.
 const previewModel=(direction,raw)=>{
  const bpm=direction==='undo'?from:to,factor=(direction==='undo'?to:from)/bpm;if(!object(raw)||!(factor>0))return false;raw.bpm=bpm;if(Array.isArray(raw.timingMap?.tempo))for(const point of raw.timingMap.tempo)if(finite(point?.bpm))point.bpm=bpm;
  for(const row of raw.placements||[]){for(const key of['startMs','durationMs','loopDurationMs','loopPhaseMs','offsetMs','windowMs'])if(finite(row?.[key]))row[key]=Math.round(row[key]*factor);if(row&&'timingBpm' in row)row.timingBpm=bpm;}
  return true;
 };
 return{undo:()=>set(from,to),redo:()=>set(to,from),previewModel,detail:{from,to}};
}
