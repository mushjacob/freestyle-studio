import {finishedClip,finishingChange} from './finished-clips.js';
import {tempoFactor} from './new-tempo.js';
import {isStepPianoNote,resolvedStepPianoPattern} from './step-piano.js';
/** Rebase local edits made while an earlier batch was in flight.
 *
 * `base` is the local model that batch sent, `confirmed` the saved project it
 * produced and `local` the newer local model derived from `base`. The result is
 * `confirmed` plus only the local changes made since `base`, so the next batch
 * diff contains just those newer edits. Server identities assigned by the batch
 * (`ids.patterns`, `ids.placements`: local id -> saved id) are honoured.
 *
 * Rows are merged by id. An unchanged local row adopts its confirmed row. A
 * locally changed pattern keeps its complete local score (pattern writes replace
 * the whole score), unless the confirmed one also holds somebody else's change: then
 * only what was changed here is put onto it. Other rows keep only their locally changed fields. A local
 * change to a row Freestyle no longer has (or renamed without a known mapping)
 * cannot be merged safely and throws `edit_rebase_conflict`: it is never
 * replayed as a new creation.
 */
const clone=value=>value==null?value:structuredClone(value);
const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const stable=value=>Array.isArray(value)?value.map(stable):object(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;
const same=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
const KEYED=['patterns','clips','channels','audioClips'];
export const conflict=(message='A queued edit targets an item Freestyle replaced while saving. It was not sent; repeat it on the current project.')=>Object.assign(new Error(message),{code:'edit_rebase_conflict'});

function fieldMerge(local,base,confirmed){
 const out=clone(confirmed);
 for(const key of new Set([...Object.keys(local),...Object.keys(base)])){
  if(key==='id')continue;
  if(!same(local[key],base[key])){if(Object.hasOwn(local,key))out[key]=clone(local[key]);else delete out[key];}
 }
 return out;
}

const isBlank=pattern=>[pattern.steps,pattern.notes,pattern.cloudSources].every(map=>!Object.keys(map||{}).length);
const cellsOf=list=>(list||[]).flatMap((step,index)=>step?[[index,step===true?100:Math.round(Number(step)*128)]]:[]);
/** Notes by their place in ticks, as they are saved: a note that was not on the grid comes back rounded. */
const notesOf=(list,ppq)=>(list||[]).map(note=>[Math.round(Number(note.start??0)*ppq),Math.max(1,Math.round(Number(note.duration??.25)*ppq)),Number(note.pitch??60),Math.round(Number(note.velocity??.8)*127),!!note.muted,!!note.slide].join()).sort();
const heardScore=({steps,notes},ppq)=>{const used=(map,read)=>Object.fromEntries(Object.entries(map||{}).map(([key,list])=>[key,read(list)]).filter(([,list])=>list.length));return[used(steps,cellsOf),used(notes,list=>notesOf(list,ppq))];};
/** What was entered in a new pattern while it was being saved, for the pattern as it came back. Its rows are named after
 * the project's channels, and a channel can have another name now: the pattern got rows of its own, or its sound became
 * shared by several patterns. A row goes to the channel that plays the same source. null (refuse the edit) when a row has
 * no certain place, or when what was sent is not exactly what was saved. */
function newPatternScore(row,before,saved,{local={},base={},confirmed={}}){
 const list=project=>Array.isArray(project.channels)?project.channels:[],mine=new Map(list(local).map(channel=>[channel.id,channel])),old=new Set(list(base).map(channel=>channel.id)),there=list(confirmed),known=new Set([...there.map(channel=>channel.id),...[...mine.keys()].filter(id=>!old.has(id))]);
 const own=new Map(Object.entries(saved.cloudSources||{}).map(([key,source])=>[String(source),key]));
 const place=key=>{
  const channel=mine.get(key),source=String(row.cloudSources?.[key]??before.cloudSources?.[key]??channel?.sourceId??key);if(own.has(source))return own.get(source);if(known.has(key))return key;
  const same=there.filter(item=>item.patternSource&&String(item.sourceId)===source);return(same.find(item=>channel?.patternId!=null&&item.patternId===channel.patternId)??(same.length===1?same[0]:null))?.id??null;
 };
 const moved=(map,holds)=>{const out={};for(const [key,value] of Object.entries(map||{})){const to=place(key);if(to===null){if(holds(value))return null;continue;}if(Object.hasOwn(out,to))return null;out[to]=clone(value);}return out;};
 const some=value=>(value||[]).some(Boolean),[oldSteps,oldNotes,steps,notes]=[before.steps,before.notes,row.steps,row.notes].map(map=>moved(map,some));if(!oldSteps||!oldNotes||!steps||!notes)return null;
 if(isBlank(before)&&isBlank(saved)){
  const out={steps,notes};if(Object.keys(row.cloudSources||{}).length){out.cloudSources=moved(row.cloudSources,()=>true);if(!out.cloudSources)return null;}
  if(row.cloudStepPiano?.length){out.cloudStepPiano=row.cloudStepPiano.map(state=>({...clone(state),channelId:place(state.channelId)}));if(out.cloudStepPiano.some(state=>state.channelId===null))return null;}
  return out;
 }
 const dto=saved.cloudRaw?.data?.pattern?saved.cloudRaw.data:saved.cloudRaw,ppq=Number(dto?.ppq)>0?Number(dto.ppq):96;
 if(!same(row.cloudSources,before.cloudSources)||!same(row.cloudStepPiano,before.cloudStepPiano)||!same(heardScore({steps:oldSteps,notes:oldNotes},ppq),heardScore(saved,ppq)))return null;
 // Rows that did not change here stay as they were saved (their notes have saved ids).
 const merge=(now,was,stored)=>{const out=clone(stored||{});for(const key of new Set([...Object.keys(now),...Object.keys(was)]))if(!same(now[key],was[key]))out[key]=now[key]??[];return out;};
 return {steps:merge(steps,oldSteps,saved.steps),notes:merge(notes,oldNotes,saved.notes)};
}
/** A pattern changed here while somebody else changed it too: only the steps, notes and rows changed here are put onto the saved one, so
 * theirs stay. Where both changed the same step or note, the one made here is the newer. */
function mergePattern(row,before,saved){
 const heard=pattern=>heardScore(pattern,ppqOf(pattern));
 if(same(heard(resolvedStepPianoPattern(before)),heard(resolvedStepPianoPattern(saved)))&&['cloudSources','name','bars','swing'].every(key=>same(before[key],saved[key]))||!same(row.cloudRaw,before.cloudRaw))return clone(row);
 const [mine,was,theirs]=[row,before,saved].map(resolvedStepPianoPattern),rest=({steps,notes,cloudRaw,cloudSources,cloudMappedEventIds,cloudStepPiano,...own})=>own;
 const out={...fieldMerge(rest(mine),rest(was),theirs),id:saved.id},ppq=ppqOf(out),value=note=>noteValue(note,ppq);for(const name of['steps','notes','cloudSources'])out[name]??={};
 // A row is found again by the sound it plays: somebody else may have added the same one meanwhile.
 const sourceOf=key=>String(mine.cloudSources?.[key]??was.cloudSources?.[key]??key),place=key=>Object.keys(out.cloudSources).find(at=>String(out.cloudSources[at])===sourceOf(key))??key;
 const rows=pattern=>new Set([pattern.steps,pattern.notes,pattern.cloudSources].flatMap(map=>Object.keys(map||{})));
 for(const key of rows(was))if(!rows(mine).has(key)){const at=place(key);for(const map of[out.steps,out.notes,out.cloudSources])delete map[at];}
 for(const key of rows(mine)){
  const at=place(key),old=drawnNotes(was,key),now=drawnNotes(mine,key),oldById=new Map(old.map(note=>[String(note.id),note])),nowIds=new Set(now.map(note=>String(note.id))),oldSteps=was.steps?.[key]||[],steps=mine.steps?.[key]||[];
  const known=[out.steps,out.notes,out.cloudSources].some(map=>Object.hasOwn(map,at)),cells=[];
  for(let step=0;step<Math.max(oldSteps.length,steps.length);step++)if(!same(oldSteps[step]||false,steps[step]||false))cells.push(step);
  const changed=now.filter(note=>!same(note,oldById.get(String(note.id)))),removed=old.filter(note=>!nowIds.has(String(note.id)));
  if(!known){if(rows(was).has(key)&&!cells.length&&!changed.length&&!removed.length)continue;// they took this row away
   if(Object.hasOwn(mine.cloudSources||{},key))out.cloudSources[at]=clone(mine.cloudSources[key]);out.steps[at]=clone(steps);out.notes[at]=clone(now);continue;}
  if(Object.hasOwn(mine.cloudSources||{},key)&&!Object.hasOwn(out.cloudSources,at))out.cloudSources[at]=clone(mine.cloudSources[key]);
  for(const step of cells)setStep(out,at,step,steps[step]||false,{before:was,channel:key,was:oldSteps[step]||false});
  if(!changed.length&&!removed.length)continue;
  const notes=out.notes[at]??=[],theirsOf=note=>notes.find(item=>String(item.id)===String(note.id))??notes.find(item=>!oldById.has(String(item.id))&&value(item)===value(note));
  for(const note of removed){const hit=theirsOf(note);if(hit)notes.splice(notes.indexOf(hit),1);}
  for(const note of changed){const from=oldById.get(String(note.id)),hit=from?theirsOf(from):notes.find(item=>String(item.id)===String(note.id)||value(item)===value(note));if(hit){if(from)Object.assign(hit,fieldMerge(note,from,hit),{id:hit.id});}else notes.push(clone(note));}
 }
 return out;
}
function mergeRows(kind,local=[],base=[],confirmed=[],map={},project={}){
 const baseById=new Map(base.map(row=>[row.id,row])),confirmedById=new Map(confirmed.map(row=>[row.id,row])),used=new Set(),out=[];
 for(const row of local){
  const before=baseById.get(row.id);
  if(!before){out.push(clone(row));continue;}
  const savedId=confirmedById.has(row.id)?row.id:map[row.id],saved=savedId==null?undefined:confirmedById.get(savedId);
  const unchanged=same(row,before);
  if(!saved){if(unchanged)continue;throw conflict();}
  used.add(saved.id);
  if(unchanged){out.push(clone(saved));continue;}
  if(kind==='patterns'){
   if(saved.id===row.id){out.push(mergePattern(row,before,saved));continue;}
   // A new pattern got its saved id meanwhile. Its own values (length, name) carry over, and so does the score entered
   // since. Any other change names what was replaced.
   const score=['steps','notes','cloudSources','cloudStepPiano'],changed=Object.keys({...before,...row}).filter(key=>key!=='id'&&!same(row[key],before[key])&&[row[key],before[key]].some(value=>value&&typeof value==='object'));
   if(changed.length){
    const moved=changed.every(key=>score.includes(key))?newPatternScore(row,before,saved,project):null;if(!moved)throw conflict();
    const own=clone(row),was=clone(before);for(const key of score){delete own[key];delete was[key];}
    out.push({...fieldMerge(own,was,saved),...moved,id:saved.id});continue;
   }
   out.push({...fieldMerge(row,before,saved),id:saved.id});continue;
  }
  if(saved.id!==row.id&&kind!=='clips'&&kind!=='audioClips')throw conflict();
  out.push({...fieldMerge(row,before,saved),id:saved.id});
 }
 const mappedFromBase=new Set(Object.entries(map).filter(([from])=>baseById.has(from)).map(([,to])=>to));
 for(const row of confirmed){
  if(used.has(row.id))continue;
  // Present when the batch was sent, then removed locally: stay removed.
  if(baseById.has(row.id)||mappedFromBase.has(row.id))continue;
  out.push(clone(row));
 }
 return inSavedOrder(out,local,base,confirmed);
}
/** The saved order counts (a track may have moved meanwhile) unless these edits changed the order themselves. New rows stay behind
 * the row they were added after. */
function inSavedOrder(rows,local,base,confirmed){
 const kept=new Set(local.map(row=>row.id)),old=new Set(base.map(row=>row.id));if(!same(local.filter(row=>old.has(row.id)).map(row=>row.id),base.filter(row=>kept.has(row.id)).map(row=>row.id)))return rows;
 const at=new Map(confirmed.map((row,index)=>[row.id,index])),out=rows.filter(row=>at.has(row.id)).sort((a,b)=>at.get(a.id)-at.get(b.id));
 rows.forEach((row,index)=>{if(!at.has(row.id))out.splice(index?out.indexOf(rows[index-1])+1:0,0,row);});return out;
}

export function rebaseLocalEdits(local,base,confirmed,ids={}){
 if(!object(local)||!object(base)||!object(confirmed))throw conflict('Reload the project before editing again.');
 const patternMap=ids.patterns||{},clipMap=ids.placements||{},out={};
 for(const key of new Set([...Object.keys(confirmed),...Object.keys(local),...Object.keys(base)])){
  if(KEYED.includes(key)&&(Array.isArray(local[key])||Array.isArray(confirmed[key]))){out[key]=mergeRows(key,local[key]||[],base[key]||[],confirmed[key]||[],key==='patterns'?patternMap:key==='clips'||key==='audioClips'?clipMap:{},{local,base,confirmed});continue;}
  if(key==='cloud'){if(Object.hasOwn(confirmed,key))out[key]=clone(confirmed[key]);continue;}
  const value=same(local[key],base[key])?confirmed[key]:local[key];
  if(value!==undefined||Object.hasOwn(same(local[key],base[key])?confirmed:local,key))out[key]=clone(value);
 }
 const remap=id=>Object.hasOwn(patternMap,id)?patternMap[id]:id;
 for(const clip of out.clips||[])if(clip.patternId!=null)clip.patternId=remap(clip.patternId);
 if(out.selectedPattern!=null)out.selectedPattern=remap(out.selectedPattern);
 return out;
}

/** QA round 19: may an edit refused with 412 (the timeline moved) be re-sent
 * once on a fresh read? Only when every entity the edit touches (a keyed row
 * it changes or removes, or a top-level field it changes) is still exactly as
 * the edit started from it. Server edit stamps are ignored; anything else that
 * differs means someone changed the target: no retry, a clear refusal.
 * Returns {ok:true} or {ok:false, ids, label}. */
const VOLATILE=new Set(['updatedAt','updated_at','timelineRevision']);
const stripVolatile=value=>Array.isArray(value)?value.map(stripVolatile):object(value)?Object.fromEntries(Object.entries(value).filter(([key])=>!VOLATILE.has(key)).map(([key,item])=>[key,stripVolatile(item)])):value;
/** After a take Freestyle completes things by itself: the clip gets its source and exact length (finished-clips.js), and a new project gets
 * the tempo of the take, which the pattern clips follow (new-tempo.js). `saved` is still the clip the edit was made on then. Not for a clip that
 * the edit (`wanted`) puts on another pattern: its copy was made from the old content. */
function completedMeanwhile(kind,row,wanted,saved,base,fresh){
 if(!['clips','audioClips'].includes(kind)||!object(row?.cloudRaw)||!object(saved?.cloudRaw)||wanted&&wanted.patternId!==row.patternId)return false;
 // The times of the notes are worked out from the pattern and the tempo with every read.
 const raw=item=>{const {notes,...own}=stripVolatile(item.cloudRaw);return own;},before=raw(row),after=raw(saved),near=(a,b)=>typeof a==='number'&&typeof b==='number'&&Math.abs(a-b)<=.01;
 const changed=(a,b)=>[...new Set([...Object.keys(a),...Object.keys(b)])].filter(key=>key!=='cloudRaw'&&!same(a[key],b[key])),finished=kind==='audioClips'&&finishedClip(before,after)&&changed(before,after).every(key=>finishingChange(key,before[key],after[key]));
 if(!same(before,after)&&!finished&&!(kind==='clips'&&tempoFactor(before,after,fresh.bpm,base.bpm)!==null))return false;
 // What the view shows in beats follows from that.
 return changed(stripVolatile(row),stripVolatile(saved)).every(key=>near(row[key],saved[key])||near(row[key]*fresh.bpm/base.bpm,saved[key])||finished&&finishingChange(key,row[key],saved[key]));
}
/** A typed tempo is saved first, then the pattern clips, which stay on their beats. The Freestyle page writes the same clips at that moment (their
 * lengths for the new tempo), so ours can be refused when the tempo is saved already. What is left of the edit on the project read since
 * (`fresh`): each clip starts on the beat it was meant to start on, and has the lengths that are saved by now. A clip that somebody else moved
 * meanwhile stays there. Null when more than the tempo and places of clips was edited. */
const LENGTHS=['durationMs','loopDurationMs','loopPhaseMs','offsetMs','windowMs','repeatCount'];
export function restOfTempoEdit(base,next,fresh){
 if(!object(base)||!object(next)||!object(fresh)||next.bpm===base.bpm||fresh.bpm!==next.bpm)return null;
 // What the view works out for showing a pattern is no edit of it.
 const shown=value=>Array.isArray(value)?value.map(row=>{if(!object(row))return row;const {cloudStepPiano,...own}=row;return own;}):value,own=row=>{const {start,length,cloudRaw,...rest}=stripVolatile(row),{startMs,timingBpm,notes,...raw}=stripVolatile(cloudRaw||{});for(const key of LENGTHS)delete raw[key];return{rest,raw};};
 for(const key of Object.keys(next))if(!['bpm','bpmSource','clips','cloud','selectedPattern','loop'].includes(key)&&!same(stripVolatile(shown(next[key])),stripVolatile(shown(base[key]))))return null;
 const rows=list=>new Map((Array.isArray(list)?list:[]).map(row=>[row?.id,row])),was=rows(base.clips),rest=clone(fresh),out=rows(rest.clips),near=(a,b)=>Math.abs(a-b)<=1;if(!Array.isArray(next.clips)||next.clips.length!==was.size)return null;
 for(const wanted of next.clips){
  const before=was.get(wanted.id),now=out.get(wanted.id);if(!before?.cloudRaw||!same(own(wanted),own(before)))return null;if(!now?.cloudRaw)continue;
  const a=before.cloudRaw,b=now.cloudRaw;if(near(b.startMs,a.startMs)||near(b.startMs,a.startMs*base.bpm/next.bpm))now.start=wanted.start;
  // Not followed yet, and this view scales the lengths itself.
  if(LENGTHS.every(key=>same(a[key]??null,b[key]??null))&&LENGTHS.some(key=>!same(wanted.cloudRaw?.[key]??null,a[key]??null))){now.length=wanted.length;for(const key of LENGTHS)if(key in wanted.cloudRaw)now.cloudRaw[key]=wanted.cloudRaw[key];}
 }
 return rest;
}
export function editTargetsUnchanged(base,next,fresh){
 if(!object(base)||!object(next)||!object(fresh))return{ok:false,ids:[],label:'The project'};
 const changedIds=[];let label=null;
 for(const key of KEYED){
  const before=new Map((Array.isArray(base[key])?base[key]:[]).map(row=>[row?.id,row])),after=new Map((Array.isArray(next[key])?next[key]:[]).map(row=>[row?.id,row])),saved=new Map((Array.isArray(fresh[key])?fresh[key]:[]).map(row=>[row?.id,row]));
  for(const [id,row]of before){
   if(after.has(id)&&same(stripVolatile(after.get(id)),stripVolatile(row)))continue;
   // A row this edit changes or removes must still be exactly the one it started from.
   if(!saved.has(id)||!same(stripVolatile(saved.get(id)),stripVolatile(row))&&!completedMeanwhile(key,row,after.get(id),saved.get(id),base,fresh)){changedIds.push(id);label??=row?.name?`“${row.name}”`:'An edited clip';}
  }
 }
 for(const key of Object.keys(next)){if(KEYED.includes(key)||['cloud','selectedPattern','loop'].includes(key))continue;if(!same(next[key],base[key])&&!same(fresh[key],base[key])){changedIds.push(key);label??='The project';}}
 return changedIds.length?{ok:false,ids:changedIds,label}:{ok:true};
}

const patternDto=pattern=>pattern?.cloudRaw?.data?.pattern?pattern.cloudRaw.data:pattern?.cloudRaw;
const ppqOf=pattern=>Number(patternDto(pattern)?.ppq)>0?Number(patternDto(pattern).ppq):96;
const drawnNotes=(pattern,channel)=>(pattern.notes?.[channel]||[]).filter(note=>!isStepPianoNote(note));
/** What a note is: its place and length in ticks, key, velocity in 1/127 and flags. Not its id. */
const noteValue=(note,ppq)=>JSON.stringify([Math.round(Number(note.start??0)*ppq),Math.max(1,Math.round(Number(note.duration??.25)*ppq)),Number(note.pitch??60),Math.round(Number(note.velocity??.8)*127),!!note.muted,!!note.slide]);
/** Set one step cell of the saved pattern `out`. A step that got another id when it was saved is read back as a note of the
 * same place, length and key: it is still that step, so it is replaced or removed, never doubled. */
function setStep(out,at,step,value,{before,channel,was}){
 const steps=out.steps[at]??=[],ppq=ppqOf(out);
 if(!steps[step]){
  const drawn=new Set(drawnNotes(before,channel).map(note=>String(note.id))),asNote=cell=>{const like=noteValue({start:step/4,velocity:typeof cell==='number'?cell:100/128},ppq);return drawnNotes(out,at).find(note=>!drawn.has(String(note.id))&&noteValue(note,ppq)===like);};
  const old=was?asNote(was):null;if(old)out.notes[at].splice(out.notes[at].indexOf(old),1);else if(value&&asNote(value))return;
 }
 while(steps.length<step)steps.push(false);steps[step]=clone(value);
}
/** When the edit is nothing but step cells (on, off or velocity) of patterns that still exist, those cells are put onto a clone of
 * the fresh project: every other change in it stays. Anything else returns null: another kind of edit, a pattern or channel the
 * fresh project no longer has, or no step change at all. */
export function rebaseRackStepEdit(base,next,fresh){
 if(!object(base)||!object(next)||!object(fresh)||!base.id||base.id!==next.id||base.id!==fresh.id)return null;
 const other=({patterns,selectedPattern,cloud,...rest})=>rest;
 if(!Array.isArray(base.patterns)||!Array.isArray(next.patterns)||!Array.isArray(fresh.patterns)||base.patterns.length!==next.patterns.length||!same(other(base),other(next)))return null;
 // The Piano roll shows rack steps as temporary notes that follow `steps`; only hand-drawn notes must be unchanged.
 const drawn=notes=>Object.fromEntries(Object.entries(notes||{}).map(([channel,list])=>[channel,(Array.isArray(list)?list:[]).filter(note=>!isStepPianoNote(note))]));
 const header=({steps,notes,cloudStepPiano,...rest})=>({...rest,notes:drawn(notes)});
 const cells=[];
 for(const [index,before] of base.patterns.entries()){
  const after=next.patterns[index];
  if(!object(before)||!object(after)||before.id!==after.id||!same(header(before),header(after)))return null;
  const from=object(before.steps)?before.steps:{},to=object(after.steps)?after.steps:{};
  if(!same(Object.keys(from).sort(),Object.keys(to).sort()))return null;
  for(const channel of Object.keys(to)){
   const a=Array.isArray(from[channel])?from[channel]:[],b=Array.isArray(to[channel])?to[channel]:[];
   for(let step=0;step<Math.max(a.length,b.length);step++){
    const was=a[step]??false,now=b[step]??false;
    if(!same(was,now))cells.push({pattern:before.id,cloudId:before.cloudId,before,channel,step,was,value:now});
   }
  }
 }
 if(!cells.length)return null;
 const rebased=clone(fresh);
 for(const cell of cells){
  const saved=rebased.patterns.find(row=>row.id===cell.pattern);
  if(!saved||saved.cloudId!==cell.cloudId||!object(saved.steps)||!Array.isArray(saved.steps[cell.channel]))return null;
  setStep(saved,cell.channel,cell.step,cell.value,cell);
 }
 return rebased;
}
/** Edits made while an earlier one was being saved, on top of what is saved now. Step cells are put onto the saved patterns one by
 * one, so a step someone else added meanwhile stays; any other edit writes its whole pattern (see `rebaseLocalEdits`). */
export function rebaseQueuedEdits(local,base,saved,ids={}){
 const steps=rebaseRackStepEdit(base,local,saved);if(!steps)return rebaseLocalEdits(local,base,saved,ids);
 if(!same(local.selectedPattern,base.selectedPattern))steps.selectedPattern=clone(local.selectedPattern);return steps;
}
