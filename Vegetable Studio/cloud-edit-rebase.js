import {projectedSamplerId} from './fl-sampler-notes.js';
import {isStepPianoNote} from './step-piano.js';
import {growPatternForNotes} from './pattern-length.js';
import {patternLengthBeats} from './pattern-preview.js';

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
 * the whole score) with the confirmed channel settings; other rows keep only their locally changed fields. A local
 * change to a row Freestyle no longer has (or renamed without a known mapping)
 * cannot be merged safely and throws `edit_rebase_conflict`: it is never
 * replayed as a new creation.
 */
const clone=value=>value==null?value:structuredClone(value);
const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const stable=value=>Array.isArray(value)?value.map(stable):object(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;
const same=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
const KEYED=['patterns','clips','channels','audioClips'];
const conflict=(message='A queued edit targets an item Freestyle replaced while saving. It was not sent; repeat it on the current project.')=>Object.assign(new Error(message),{code:'edit_rebase_conflict'});

function fieldMerge(local,base,confirmed){
 const out=clone(confirmed);
 for(const key of new Set([...Object.keys(local),...Object.keys(base)])){
  if(key==='id')continue;
  if(!same(local[key],base[key])){if(Object.hasOwn(local,key))out[key]=clone(local[key]);else delete out[key];}
 }
 return out;
}

const savedSources=pattern=>{const dto=pattern?.cloudRaw?.data?.pattern?pattern.cloudRaw.data:pattern?.cloudRaw;return Array.isArray(dto?.pattern?.sources)?dto.pattern.sources:null;};
/** A pattern changed here keeps its own score. The channels stored with it follow Freestyle, except for the fields changed
 * here: writing the pattern must not bring back what a channel's settings were before. */
function mergePattern(row,before,confirmed){
 const out=clone(row),mine=savedSources(out),old=savedSources(before),saved=savedSources(confirmed);if(!mine||!old||!saved)return out;
 const byId=list=>new Map(list.map(source=>[String(source?.id),source])),was=byId(old),now=byId(saved);
 mine.forEach((source,index)=>{const a=was.get(String(source?.id)),b=now.get(String(source?.id));if(a&&b&&!same(a,b))mine[index]=same(source,a)?clone(b):{...fieldMerge(source,a,b),id:source.id};});
 return out;
}

function mergeRows(kind,local=[],base=[],confirmed=[],map={}){
 const baseById=new Map(base.map(row=>[row.id,row])),confirmedById=new Map(confirmed.map(row=>[row.id,row])),used=new Set(),out=[];
 for(const row of local){
  const before=baseById.get(row.id);
  if(!before){out.push(clone(row));continue;}
  const savedId=confirmedById.has(row.id)?row.id:map[row.id],saved=savedId==null?undefined:confirmedById.get(savedId);
  const unchanged=same(row,before);
  if(!saved){if(unchanged)continue;throw conflict();}
  used.add(saved.id);
  if(unchanged){out.push(clone(saved));continue;}
  if(kind==='patterns'){if(saved.id!==row.id)throw conflict();out.push(mergePattern(row,before,saved));continue;}
  if(saved.id!==row.id&&kind!=='clips')throw conflict();
  out.push({...fieldMerge(row,before,saved),id:saved.id});
 }
 const mappedFromBase=new Set(Object.entries(map).filter(([from])=>baseById.has(from)).map(([,to])=>to));
 for(const row of confirmed){
  if(used.has(row.id))continue;
  // Present when the batch was sent, then removed locally: stay removed.
  if(baseById.has(row.id)||mappedFromBase.has(row.id))continue;
  out.push(clone(row));
 }
 return out;
}

export function rebaseLocalEdits(local,base,confirmed,ids={}){
 if(!object(local)||!object(base)||!object(confirmed))throw conflict('Reload the project before editing again.');
 const patternMap=ids.patterns||{},clipMap=ids.placements||{},out={};
 for(const key of new Set([...Object.keys(confirmed),...Object.keys(local),...Object.keys(base)])){
  if(KEYED.includes(key)&&(Array.isArray(local[key])||Array.isArray(confirmed[key]))){out[key]=mergeRows(key,local[key]||[],base[key]||[],confirmed[key]||[],key==='patterns'?patternMap:key==='clips'?clipMap:{});continue;}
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
// A saved clip row repeats its pattern's content (`pattern`, `notes`). A step
// someone else put in that pattern does not change the clip itself, so it must not refuse a clip move.
const ownFields=(key,row)=>key==='clips'&&object(row?.cloudRaw)?{...row,cloudRaw:(({pattern,notes,...own})=>own)(row.cloudRaw)}:row;
const stripVolatile=value=>Array.isArray(value)?value.map(stripVolatile):object(value)?Object.fromEntries(Object.entries(value).filter(([key])=>!VOLATILE.has(key)).map(([key,item])=>[key,stripVolatile(item)])):value;
// A pattern whose channels only have other settings now is the same target: the merge above takes those settings over.
const target=(kind,row)=>{const out=stripVolatile(row),sources=kind==='patterns'?savedSources(out):null;sources?.forEach((source,index)=>{sources[index]={id:source?.id??null};});return out;};
export function editTargetsUnchanged(base,next,fresh){
 if(!object(base)||!object(next)||!object(fresh))return{ok:false,ids:[],label:'The project'};
 const changedIds=[];let label=null;
 for(const key of KEYED){
  const before=new Map((Array.isArray(base[key])?base[key]:[]).map(row=>[row?.id,row])),after=new Map((Array.isArray(next[key])?next[key]:[]).map(row=>[row?.id,row])),saved=new Map((Array.isArray(fresh[key])?fresh[key]:[]).map(row=>[row?.id,row]));
  for(const [id,row]of before){
   if(after.has(id)&&same(stripVolatile(after.get(id)),stripVolatile(row)))continue;
   // A row this edit changes or removes must still be exactly the one it started from.
   // (Not for a clip put on another pattern, as "Make unique" does: its copy was made from the old content.)
   const own=after.has(id)&&after.get(id)?.patternId!==row?.patternId?value=>value:value=>ownFields(key,value);
   if(!saved.has(id)||!same(target(key,own(saved.get(id))),target(key,own(row)))){changedIds.push(id);label??=row?.name?`“${row.name}”`:'An edited clip';}
  }
 }
 for(const key of Object.keys(next)){if(KEYED.includes(key)||['cloud','selectedPattern','loop'].includes(key))continue;if(!same(next[key],base[key])&&!same(fresh[key],base[key])){changedIds.push(key);label??='The project';}}
 return changedIds.length?{ok:false,ids:changedIds,label}:{ok:true};
}

// A first sampler save can come back twice: first under the browser event ID,
// then under FL's canonical ID on a newer timeline revision. Never resend the
// original whole score. Recover only a single move/resize or deletion, applied
// to a clone of the fresh project so every unrelated edit stays intact.
export function rebaseProjectedSamplerEdit(base,next,fresh){
 if(!base?.id||base.id!==fresh?.id||base.id!==next?.id||
    [base,fresh].some(p=>p.cloud?.rawProject?.dawView?.daw!=='fl'))return null;
 const other=({patterns,selectedPattern,cloud,...rest})=>rest;
 if(!same(other(base),other(next))||base.patterns.length!==next.patterns.length)return null;
 const header=({notes,cloudStepPiano,...rest})=>rest;
 // The Piano shows rack steps as temporary notes. Their actual edits are in
 // pattern.steps, which must be unchanged, including velocities.
 const pitched=notes=>notes.filter(n=>!isStepPianoNote(n));
 let edit=null;
 for(const [i,p] of base.patterns.entries()){
  const changed=next.patterns[i];
  if(!same(Object.keys(p.notes).sort(),Object.keys(changed.notes).sort()))return null;
  for(const channel of Object.keys(p.notes)){
   const before=pitched(p.notes[channel]),after=pitched(changed.notes[channel]);
   if(same(before,after))continue;
   const old=before.find((note,j)=>!same(note,after[j]));
   if(edit||!old)return null;
   const moved=after.find(n=>n.id===old.id);
   const patch=moved?{start:moved.start,duration:moved.duration,pitch:moved.pitch}:null;
   const expected=before.flatMap(n=>n!==old?[n]:patch?[{...old,...patch}]:[]);
   if(!same(expected,after))return null;
   edit={p,old,patch};
  }
  // The first drag may extend a one-bar pattern. Reproduce only that
  // automatic extension, never copy a stale explicit length onto fresh data.
  const expected=header(p);
  if(edit?.p===p&&edit.patch){
   expected.cloudRaw=clone(p.cloudRaw);
   growPatternForNotes(expected,[edit.patch]);
  }
  if(!same(expected,header(changed)))return null;
 }
 if(!edit)return null;
 const {p,old,patch}=edit,rebased=clone(fresh),saved=rebased.patterns.find(row=>row.id===p.id);
 if(!saved||saved.cloudId!==p.cloudId)return null;
 const id=projectedSamplerId(p,saved,old.id);if(!id)return null;
 const matches=Object.values(saved.notes).flat().filter(note=>note.id===id);
 const note=matches[0];
 if(matches.length!==1||note.start!==old.start||note.duration!==old.duration||note.pitch!==old.pitch||
    !!note.slide!==!!old.slide||!!note.muted!==!!old.muted)return null;
 if(patch){
  if(patternLengthBeats(saved)<patternLengthBeats(p))return null;
  Object.assign(note,patch);
  growPatternForNotes(saved,[note]);
 }
 else for(const notes of Object.values(saved.notes)){const index=notes.indexOf(note);if(index>=0)notes.splice(index,1);}
 return rebased;
}

/** A Channel Rack step edit refused with 412 because the saved pattern moved under it.
 *
 * With FL Studio in the room a step click goes two ways: as a room op (`ch/<c>/g/<p>`), which Freestyle's bridge
 * writes into the saved pattern itself, and as this page's pattern save. The bridge's write moves the timeline, so
 * the save was refused; the saved pattern row then differs from the one the edit started from (it already holds
 * the step), `editTargetsUnchanged` says "changed elsewhere", and the page rolled a step back that was saved and
 * told FL to undo it (QA run 2026-12-20: three false "Not saved" toasts in seven clicks).
 *
 * When the edit is nothing but step cells (on, off or velocity) of patterns that still exist, those cells are put
 * onto a clone of the fresh project: every other change in it stays. A fresh project that already holds them is
 * returned unchanged, so the retry writes nothing and the edit counts as saved. Anything else returns null (no
 * retry): another kind of edit, a pattern or channel the fresh project no longer has, or no step change at all. */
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
    if(!same(was,now))cells.push({pattern:before.id,cloudId:before.cloudId,channel,step,value:now});
   }
  }
 }
 if(!cells.length)return null;
 const rebased=clone(fresh);
 for(const cell of cells){
  const saved=rebased.patterns.find(row=>row.id===cell.pattern);
  if(!saved||saved.cloudId!==cell.cloudId||!object(saved.steps)||!Array.isArray(saved.steps[cell.channel]))return null;
  const row=saved.steps[cell.channel];
  while(row.length<cell.step)row.push(false);
  row[cell.step]=clone(cell.value);
 }
 return rebased;
}

/** Edits queued behind a batch, on top of what that batch saved. Step cells are put onto the saved patterns one by one, so
 * a step someone else added meanwhile stays; any other edit writes its whole pattern (see `rebaseLocalEdits`). */
export function rebaseQueuedEdits(local,base,saved,ids={}){
 const steps=rebaseRackStepEdit(base,local,saved);if(!steps)return rebaseLocalEdits(local,base,saved,ids);
 if(!same(local.selectedPattern,base.selectedPattern))steps.selectedPattern=clone(local.selectedPattern);return steps;
}
/** Edits made while the project changed in Freestyle (`base` and `saved` are both saved projects). What they touch must be
 * unchanged there, apart from channel settings; step cells and a single sampler note go onto the new project one by one.
 * Anything else would write an old pattern over somebody's newer one: it throws. */
export function rebaseOntoSaved(local,base,saved){
 const targets=editTargetsUnchanged(base,local,saved);if(targets.ok)return rebaseLocalEdits(local,base,saved);
 const next=rebaseProjectedSamplerEdit(base,local,saved)||rebaseRackStepEdit(base,local,saved);
 if(!next)throw conflict(`Not saved: ${targets.label} changed in Freestyle after this edit started, so it was not overwritten. Repeat the edit.`);return next;
}
