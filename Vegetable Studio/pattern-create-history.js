/** Undo and Redo of a new pattern that was saved together with its clips (a note take, New pattern, Clone), and of new clips on
 * Playlist rows that have no Freestyle track yet (Freestyle makes one for them). */
const problem=(message,extra={})=>Object.assign(new Error(message),extra);
const list=value=>Array.isArray(value)?value:[];
const eventsOf=pattern=>list((pattern?.pattern?.events?pattern:pattern?.data||pattern)?.pattern?.events);

/** One new pattern, with clips of it or none: its id on this page and the project without them, to compare with the one before. */
export function newPatternOf(before,next){
 const known=new Set(before.patterns.map(pattern=>pattern.id)),made=next.patterns.filter(pattern=>!known.has(pattern.id)&&pattern.id!=='empty');if(made.length!==1)return null;
 const localId=made[0].id,rest={...next,patterns:next.patterns.filter(pattern=>pattern!==made[0]),clips:next.clips.filter(clip=>clip.patternId!==localId)};
 return{localId,clips:next.clips.length-rest.clips.length,rest};
}

/** New clips and nothing else: their ids on this page, or null. */
export function newClipsOf(before,next,same){
 const known=new Map(before.clips.map(clip=>[clip.id,clip])),added=next.clips.filter(clip=>!known.has(clip.id));
 return added.length&&next.clips.length===known.size+added.length&&next.clips.every(clip=>!known.has(clip.id)||same(known.get(clip.id),clip))?added.map(clip=>clip.id):null;
}

/** `placements`: [{id, body}], the clips as Freestyle saved them and how to make each again. `patternId` null: only clips are new. */
export function patternCreateStep({engine,patternId=null,eventIds=[],placements}){
 // A track that Freestyle made for the clip goes with it: made again, the clip gets a new one.
 const made=new Set(eventIds.map(String)),clips=placements.map(({id,body})=>{const again={...body};if(String(again.laneId).startsWith('pattern-'))delete again.laneId;return{id,body:again};});
 const read=async()=>{await engine.refresh();return engine.session.rawProject;},key=()=>globalThis.crypto?.randomUUID?.()||`pattern-create-${Date.now()}-${Math.random().toString(36).slice(2)}`;
 const options=extra=>({refresh:false,expectedContext:{projectId:engine.projectId,trackId:engine.session.trackId,contextVersion:engine.session.contextVersion||0},idempotencyKey:key(),...extra}),match=raw=>raw.timelineRevision!==undefined?{ifMatch:JSON.stringify(raw.timelineRevision)}:{};
 const own=raw=>list(raw.placements).filter(row=>patternId?row.patternId===patternId:clips.some(clip=>clip.id===row.id));
 const undo=async()=>{
  const raw=await read(),saved=list(raw.patterns).find(row=>row.id===patternId),events=eventsOf(saved),rows=own(raw);
  if(patternId&&(!saved||events.length!==made.size||events.some(event=>!made.has(String(event.id))))||rows.length!==clips.length||rows.some(row=>!clips.some(clip=>clip.id===row.id&&row.patternId===clip.body.patternId&&Math.abs(Number(row.startMs)-Number(clip.body.startMs))<2)))throw problem('That pattern or its clips changed after it was made. Undo will not overwrite newer data.',{dispatched:false});
  let now=raw;for(const clip of clips){await engine.session.action('delete_pattern_placement',{placement_id:clip.id},options({confirmedDestructive:true,...match(now)}));now=await read();}
  if(patternId)await engine.session.action('delete_pattern',{pattern_id:patternId},options({confirmedDestructive:true}));
  now=await read();if(patternId&&list(now.patterns).some(row=>row.id===patternId)||own(now).length)throw problem('Freestyle has not confirmed that this is undone.',{operationUncertain:true});
  return{patternId};
 };
 const redo=async()=>{
  let raw=await read();if(patternId?list(raw.patterns).some(row=>row.id===patternId):own(raw).length)throw problem('It is there already. Redo will not make it twice.',{dispatched:false});
  if(patternId){await engine.session.action('restore_pattern',{pattern_id:patternId},options());raw=await read();}
  const taken=new Set(),like=(raw,clip)=>list(raw.placements).find(row=>!taken.has(row.id)&&row.patternId===clip.body.patternId&&Math.abs(Number(row.startMs)-Number(clip.body.startMs))<2);
  // Clips that were there before are not these; with its pattern Freestyle may bring a clip back by itself.
  if(!patternId)for(const row of list(raw.placements))taken.add(row.id);
  for(const clip of clips){
   let row=patternId?like(raw,clip):null;if(!row){await engine.session.action('create_pattern_placement',{placement:clip.body},options(match(raw)));raw=await read();row=like(raw,clip);}
   if(!row)throw problem('Freestyle has not confirmed the pattern clip.',{operationUncertain:true});taken.add(row.id);clip.id=row.id;
  }
  if(patternId&&!list(raw.patterns).some(row=>row.id===patternId))throw problem('Freestyle has not confirmed that the pattern is back.',{operationUncertain:true});
  return{patternId};
 };
 // What the step looks like, shown before Freestyle has answered.
 let gone=null;const previewModel=(direction,raw)=>{
  if(!Array.isArray(raw.patterns)||!Array.isArray(raw.placements))return false;const pattern=raw.patterns.find(row=>row.id===patternId),rows=own(raw);
  if(direction==='undo'){if(patternId?!pattern:rows.length!==clips.length)return false;gone=structuredClone({pattern,rows});raw.patterns=raw.patterns.filter(row=>row!==pattern);raw.placements=raw.placements.filter(row=>!rows.includes(row));return true;}
  if(!gone||pattern||rows.length)return false;if(gone.pattern)raw.patterns.push(structuredClone(gone.pattern));raw.placements.push(...structuredClone(gone.rows));return true;
 };
 return{undo,redo,previewModel,detail:{patternId,clips:clips.length,notes:made.size}};
}
