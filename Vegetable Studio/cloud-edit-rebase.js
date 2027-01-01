import {finishedClip,finishingChange} from './finished-clips.js';
import {tempoFactor} from './new-tempo.js';
import {projectedSamplerId} from './fl-sampler-notes.js';
import {isStepPianoNote,resolvedStepPianoPattern} from './step-piano.js';
import {growPatternForNotes,setPatternLengthBars} from './pattern-length.js';
import {flNoteKeyId} from './fl-live-notes.js';
import {flSourceRef} from './fl-channel-ref.js';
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
 * the whole score) with the confirmed channel settings, unless the confirmed one also holds somebody else's change: then
 * only the notes and steps changed here are put onto it. Other rows keep only their locally changed fields. A local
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

const patternDto=pattern=>pattern?.cloudRaw?.data?.pattern?pattern.cloudRaw.data:pattern?.cloudRaw;
const savedSources=pattern=>{const dto=patternDto(pattern);return Array.isArray(dto?.pattern?.sources)?dto.pattern.sources:null;};
/** The sources after both sides changed them: `mine` (from `old`) keeps only what was changed in it, on top of `saved`. */
const mergeSource=(mine,old,saved)=>same(mine,old)?clone(saved):{...fieldMerge(mine,old,saved),id:mine.id};
/** A pattern changed here keeps its own score. The channels stored with it follow Freestyle, except for the fields changed
 * here: writing the pattern must not bring back what a channel's settings were before. */
function mergePattern(row,before,confirmed){
 if(!sameScore(before,confirmed))return mergeScore(row,before,confirmed);
 const out=clone(row),mine=savedSources(out),old=savedSources(before),saved=savedSources(confirmed);if(!mine||!old||!saved)return out;
 const byId=list=>new Map(list.map(source=>[String(source?.id),source])),was=byId(old),now=byId(saved);
 mine.forEach((source,index)=>{const a=was.get(String(source?.id)),b=now.get(String(source?.id));if(a&&b&&!same(a,b))mine[index]=mergeSource(source,a,b);});
 return out;
}

/** What a note is, as FL compares it: its place and length in ticks, key, velocity in 1/127 and flags. Not its id. */
const noteValue=(note,ppq)=>JSON.stringify([Math.round(Number(note.start??0)*ppq),Math.max(1,Math.round(Number(note.duration??.25)*ppq)),Number(note.pitch??60),Math.round(Number(note.velocity??.8)*127),!!note.muted,!!note.slide]);
const ppqOf=pattern=>Number(patternDto(pattern)?.ppq)>0?Number(patternDto(pattern).ppq):96;
const drawnNotes=(pattern,channel)=>(pattern.notes?.[channel]||[]).filter(note=>!isStepPianoNote(note));
const stepValue=step=>step===true?Math.round(100/128*127):Math.round((Number(step)||0)*127);
const channelsOf=pattern=>[...new Set([...Object.keys(pattern.steps||{}),...Object.keys(pattern.notes||{})])];
/** Which source of `confirmed` is a source of `before`: the same id, else the only one with the same FL channel or channel
 * key. FL Studio's bridge gives a new channel's source another id when it saves it. */
function sourceMatcher(before,confirmed){
 const from=savedSources(before)||[],to=savedSources(confirmed)||[],keys=[(source,dto)=>flSourceRef(source,dto)?.channel,source=>source?.channelKey];
 return id=>{
  if(to.some(source=>String(source?.id)===id))return id;const mine=from.find(source=>String(source?.id)===id);if(!mine)return id;
  for(const key of keys){const value=key(mine,patternDto(before));if(value==null)continue;const hits=to.filter(source=>key(source,patternDto(confirmed))===value);if(hits.length===1&&from.filter(source=>key(source,patternDto(before))===value).length===1)return String(hits[0].id);}
  return id;};
}
/** Is the saved pattern what was sent, apart from channel settings and note ids? Then nobody else's change is in it. */
function sameScore(before,confirmed){
 if(!patternDto(before)?.pattern||!patternDto(confirmed)?.pattern)return true;
 const matched=sourceMatcher(before,confirmed),content=(pattern,name=id=>id)=>{const ppq=ppqOf(pattern),mapped=new Set((pattern.cloudMappedEventIds||[]).map(String)),score={};
  for(const channel of channelsOf(pattern)){const steps=(pattern.steps?.[channel]||[]).flatMap((step,index)=>step?[[index,stepValue(step)]]:[]),notes=drawnNotes(pattern,channel).map(note=>noteValue(note,ppq)).sort();if(steps.length||notes.length)score[name(String(pattern.cloudSources?.[channel]??channel))]=[steps,notes];}
  const sources=[...new Set([...savedSources(pattern)||[]].map(source=>name(String(source?.id))).concat(Object.values(pattern.cloudSources||{}).map(id=>name(String(id))),Object.keys(score)))].sort();
  return{name:pattern.name,length:patternLengthBeats(pattern),swing:Number(pattern.swing)||0,score,sources,raw:(patternDto(pattern).pattern.events||[]).filter(event=>!mapped.has(String(event?.id)))};};
 try{return same(content(resolvedStepPianoPattern(before),matched),content(resolvedStepPianoPattern(confirmed)));}catch{return false;}
}

/** Set one step cell of the saved pattern `out`. A step that got another id when it was saved is read back as a note of the
 * same place, length and key: it is still that step, so it is replaced or removed, never doubled. */
function setStep(out,at,step,value,{before,channel,was}){
 const steps=out.steps[at]??=[],ppq=ppqOf(out);
 if(!steps[step]){
  const drawn=new Set(drawnNotes(before,channel).map(note=>flNoteKeyId(note.id))),asNote=cell=>{const like=noteValue({start:step/4,velocity:typeof cell==='number'?cell:100/128},ppq);return drawnNotes(out,at).find(note=>!drawn.has(flNoteKeyId(note.id))&&noteValue(note,ppq)===like);};
  const old=was?asNote(was):null;if(old)out.notes[at].splice(out.notes[at].indexOf(old),1);else if(value&&asNote(value))return;
 }
 while(steps.length<step)steps.push(false);steps[step]=clone(value);
}
/** The notes and steps changed here (`before` -> `row`), put one by one onto the saved pattern somebody else changed too.
 * A note is found again by its id, by the id FL gives it, or by what it was. The same note changed on both sides, or a
 * channel the saved pattern no longer has, throws: neither version is written over the other. */
function mergeScore(row,before,confirmed){
 const refuse=()=>{throw conflict(`Not saved: “${row.name||'The pattern'}” changed in Freestyle after this edit started, so it was not overwritten. Repeat the edit.`);};
 row=resolvedStepPianoPattern(row);before=resolvedStepPianoPattern(before);
 const rest=({steps,notes,bars,cloudRaw,cloudSources,cloudMappedEventIds,cloudStepPiano,...own})=>own,out={...fieldMerge(rest(row),rest(before),confirmed),id:confirmed.id},ppq=ppqOf(confirmed),placed=[];
 for(const name of['steps','notes','cloudSources'])out[name]??={};
 // Channels are found by the source they play: the page may name them differently after a save.
 const matched=sourceMatcher(before,confirmed),sourceOf=channel=>matched(String(row.cloudSources?.[channel]??before.cloudSources?.[channel]??channel)),had=channel=>Object.hasOwn(before.cloudSources||{},channel)||Object.hasOwn(before.steps||{},channel)||Object.hasOwn(before.notes||{},channel);
 const place=channel=>{const found=Object.keys(out.cloudSources).find(key=>String(out.cloudSources[key])===sourceOf(channel));if(found)return found;if([out.steps,out.notes].some(map=>Object.hasOwn(map,channel)))return channel;if(had(channel))refuse();if(Object.hasOwn(row.cloudSources||{},channel))out.cloudSources[channel]=clone(row.cloudSources[channel]);return channel;};
 for(const channel of new Set([...channelsOf(before),...channelsOf(row)])){
  const was=before.steps?.[channel]||[],now=row.steps?.[channel]||[],cells=[];
  for(let step=0;step<Math.max(was.length,now.length);step++)if(!same(was[step]||false,now[step]||false))cells.push([step,now[step]||false]);
  if(cells.length){
   const at=place(channel);for(const [step,value]of cells)setStep(out,at,step,value,{before,channel,was:was[step]});
  }
  const old=drawnNotes(before,channel),mine=drawnNotes(row,channel),oldById=new Map(old.map(note=>[String(note.id),note])),mineById=new Map(mine.map(note=>[String(note.id),note]));
  const changed=mine.filter(note=>oldById.has(String(note.id))&&!same(note,oldById.get(String(note.id)))),removed=old.filter(note=>!mineById.has(String(note.id))),added=mine.filter(note=>!oldById.has(String(note.id)));
  if(!changed.length&&!removed.length&&!added.length)continue;
  const at=place(channel),notes=out.notes[at]??=[],free=new Set(notes.filter(note=>!isStepPianoNote(note))),pairs=new Map();
  // By id first, for every note; only then by content, so that a note alike does not take another one's place.
  for(const note of old){const hit=[...free].find(item=>String(item.id)===String(note.id)||flNoteKeyId(item.id)===flNoteKeyId(note.id));if(hit){pairs.set(note,hit);free.delete(hit);}}
  for(const note of old){if(pairs.has(note))continue;const value=noteValue(note,ppq),hit=[...free].find(item=>noteValue(item,ppq)===value);if(hit){pairs.set(note,hit);free.delete(hit);}}
  const untouched=(note,hit)=>noteValue(note,ppq)===noteValue(hit,ppq);
  const write=(hit,note,from)=>{const {id,cloudRaw}=hit;Object.assign(hit,fieldMerge(note,from,hit),{id});if(note.cloudRaw&&!same(note.cloudRaw,from.cloudRaw))hit.cloudRaw={...clone(note.cloudRaw),id:cloudRaw?.id??id};placed.push(hit);};
  for(const note of removed){const hit=pairs.get(note);if(!hit)continue;if(!untouched(note,hit))refuse();notes.splice(notes.indexOf(hit),1);}
  for(const note of changed){const from=oldById.get(String(note.id)),hit=pairs.get(from);if(!hit)refuse();if(untouched(note,hit))continue;if(!untouched(from,hit))refuse();write(hit,note,from);}
  for(const note of added){
   // With FL Studio in the room the note may already be saved through the room.
   const known=[...free].find(item=>flNoteKeyId(item.id)===flNoteKeyId(note.id))??[...free].find(item=>untouched(note,item));
   if(known){free.delete(known);if(!untouched(note,known))write(known,note,{});continue;}
   const drawn=clone(note);notes.push(drawn);placed.push(drawn);
  }
 }
 for(const channel of Object.keys(before.cloudSources||{}))if(!Object.hasOwn(row.cloudSources||{},channel)){const at=Object.keys(out.cloudSources).find(key=>String(out.cloudSources[key])===sourceOf(channel));if(at)for(const map of[out.cloudSources,out.steps,out.notes])delete map[at];}
 const dto=patternDto(out),mine=savedSources(row)||[],old=savedSources(before)||[],find=(list,id)=>list.findIndex(source=>String(source?.id)===id);
 if(Array.isArray(dto?.pattern?.sources)){
  const sources=dto.pattern.sources;
  for(const source of old){const id=String(source?.id),index=find(sources,matched(id)),own=mine[find(mine,id)];if(index<0)continue;if(!own)sources.splice(index,1);else sources[index]={...mergeSource(own,source,sources[index]),id:sources[index].id};}
  for(const source of mine)if(find(old,String(source?.id))<0&&find(sources,String(source?.id))<0)sources.push(clone(source));
 }
 // Set by hand: the length chosen here. Grown by a note: at least that long.
 const from=patternLengthBeats(before),to=patternLengthBeats(row);if(to<from||to>patternLengthBeats(out)&&to!==from)setPatternLengthBars(out,to/4);growPatternForNotes(out,placed);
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
// A saved clip row repeats its pattern's content (`pattern`, `notes`). A step
// someone else put in that pattern does not change the clip itself, so it must not refuse a clip move.
const ownFields=(key,row)=>key==='clips'&&object(row?.cloudRaw)?{...row,cloudRaw:(({pattern,notes,...own})=>own)(row.cloudRaw)}:row;
const stripVolatile=value=>Array.isArray(value)?value.map(stripVolatile):object(value)?Object.fromEntries(Object.entries(value).filter(([key])=>!VOLATILE.has(key)).map(([key,item])=>[key,stripVolatile(item)])):value;
// A pattern whose channels only have other settings now is the same target: the merge above takes those settings over.
const target=(kind,row)=>{const out=stripVolatile(row),sources=kind==='patterns'?savedSources(out):null;sources?.forEach((source,index)=>{sources[index]={id:source?.id??null};});return out;};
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
   // (Not for a clip put on another pattern, as "Make unique" does: its copy was made from the old content.)
   const own=after.has(id)&&after.get(id)?.patternId!==row?.patternId?value=>value:value=>ownFields(key,value);
   if(!saved.has(id)||!same(target(key,own(saved.get(id))),target(key,own(row)))&&!completedMeanwhile(key,own(row),after.get(id),own(saved.get(id)),base,fresh)){changedIds.push(id);label??=row?.name?`“${row.name}”`:'An edited clip';}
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

/** Nothing but notes and steps changed (a note may have made its pattern longer): such an edit can be put onto a pattern
 * somebody else changed too, note by note (see `mergeScore`). Not in a project linked to FL Studio: the room carries its
 * notes as well, and `rebaseProjectedSamplerEdit` knows which of them may be sent again. */
export function isScoreEdit(base,next){
 const other=({patterns,selectedPattern,cloud,...rest})=>rest;
 if(!object(base)||!object(next)||!Array.isArray(base.patterns)||!Array.isArray(next.patterns)||base.patterns.length!==next.patterns.length||!same(other(base),other(next)))return false;
 if([base,next].some(project=>project.cloud?.rawProject?.dawView?.daw==='fl'))return false;
 const header=({steps,notes,bars,cloudStepPiano,...rest})=>{const out=clone(rest),dto=patternDto(out);if(dto)for(const key of['bars','lengthTicks','length_ticks'])delete dto[key];return out;};
 return base.patterns.every((before,index)=>{const after=next.patterns[index];return same(before,after)||patternDto(before)?.pattern&&patternLengthBeats(after)>=patternLengthBeats(before)&&same(header(before),header(after));});
}

/** Edits queued behind a batch, on top of what that batch saved. Step cells are put onto the saved patterns one by one, so
 * a step someone else added meanwhile stays; any other edit writes its whole pattern (see `rebaseLocalEdits`). */
export function rebaseQueuedEdits(local,base,saved,ids={}){
 const steps=rebaseRackStepEdit(base,local,saved);if(!steps)return rebaseLocalEdits(local,base,saved,ids);
 if(!same(local.selectedPattern,base.selectedPattern))steps.selectedPattern=clone(local.selectedPattern);return steps;
}
/** Edits made while the project changed in Freestyle (`base` and `saved` are both saved projects). What they touch must be
 * unchanged there, apart from channel settings; step cells and notes go onto the new project one by one.
 * Anything else would write an old pattern over somebody's newer one: it throws. */
export function rebaseOntoSaved(local,base,saved){
 const targets=editTargetsUnchanged(base,local,saved);if(targets.ok)return rebaseLocalEdits(local,base,saved);
 const next=rebaseProjectedSamplerEdit(base,local,saved)||rebaseRackStepEdit(base,local,saved)||(isScoreEdit(base,local)?rebaseLocalEdits(local,base,saved):null);
 if(!next)throw conflict(`Not saved: ${targets.label} changed in Freestyle after this edit started, so it was not overwritten. Repeat the edit.`);return next;
}
