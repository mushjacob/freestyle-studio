/** What an edit will do, laid over the picture until Freestyle has saved it.
 *
 * The project itself is only changed by what was saved. A layer is the difference an edit makes (clips and tracks that change,
 * go or come), so laying it over a project that already has the change does nothing. */
const near=(a,b)=>Math.abs(Number(a)-Number(b))<.02,fields=['start','length','offset','track','laneId','name','cloudRaw'],channelFields=['name','muted','color'],mixFields=[...channelFields,'volume','pan','mute','solo'];
const same=(a,b)=>a===b||JSON.stringify(a)===JSON.stringify(b),idOf=clip=>clip.cloudId||clip.id;
const placeOf=clip=>({track:clip.track,laneId:clip.laneId??null,start:clip.start,length:clip.length}),atPlace=(clip,place)=>near(clip.start,place.start)&&near(clip.length,place.length)&&(place.laneId!=null&&clip.laneId!=null?clip.laneId===place.laneId:clip.track===place.track);
/** A clip by its id; one that has no id of its own yet, in the edit or in the picture (its Redo waits), by its place. */
const find=(rows,row)=>{const own=rows.findIndex(clip=>idOf(clip)===row.id);return own>=0?own:rows.findIndex(clip=>(row.pending||clip.pending===true)&&!!row.place&&atPlace(clip,row.place));};
function difference(before=[],after=[],keys){
 const next=new Map(after.map(row=>[idOf(row),row])),old=new Set(before.map(idOf)),change=[],gone=[];
 for(const row of before){const now=next.get(idOf(row)),key={id:idOf(row),pending:row.pending===true,place:placeOf(row)};if(!now){gone.push(key);continue;}const set={};for(const name of keys)if(!same(row[name],now[name]))set[name]=structuredClone(now[name]);if(Object.keys(set).length)change.push({...key,set});}
 return{change,gone,added:after.filter(row=>!old.has(idOf(row))).map(row=>structuredClone({...row,pending:true}))};
}
/** A row of an edit whose track Freestyle has made in the meantime: from then on it is about that one. */
const onMade=(row,made)=>{const lane=made.get(row.place?.laneId??row.laneId);if(!lane)return row;return row.place?{...row,place:{...row.place,laneId:lane},...row.set?.laneId!=null?{set:{...row.set,laneId:made.get(row.set.laneId)??row.set.laneId}}:{}}:{...row,laneId:lane};};
function lay(rows=[],{change,gone,added},made=new Map()){
 if(made.size){[change,gone,added]=[change,gone,added].map(list=>list.map(row=>onMade(row,made)));}
 let now=rows.slice();for(const row of change){const at=find(now,row);if(at>=0)now[at]={...now[at],...structuredClone(row.set)};}
 for(const row of gone){const at=find(now,row);if(at>=0)now.splice(at,1);}
 for(const row of added)if(!now.some(clip=>idOf(clip)===idOf(row)||atPlace(clip,row)))now=[...now,structuredClone(row)];return now;
}
/** `mix`: the edit is one of the mixer (level, pan, Mute, Solo); others leave these values to it. */
export const projectDifference=(before,after,{mix=false}={})=>({laneOrder:orderOf(before,after),names:namesOf(before,after),clips:difference(before.clips,after.clips,fields),audioClips:difference(before.audioClips,after.audioClips,fields),channels:difference(before.channels,after.channels,mix?mixFields:channelFields),lanesGone:(before.cloud?.timelineLaneIds||[]).filter(id=>id&&!(after.cloud?.timelineLaneIds||[]).includes(id)),lanesAdded:(after.cloud?.timelineLaneIds||[]).filter(id=>id&&!(before.cloud?.timelineLaneIds||[]).includes(id)),lanesKnown:new Set(before.cloud?.timelineLaneIds||[]),bpm:after.bpm!==before.bpm?after.bpm:null});
/** The tracks in their new order, when the same ones stand in another. */
const lanesOf=project=>(project.cloud?.timelineLaneIds||[]).filter(Boolean);
function orderOf(before,after){const old=lanesOf(before),now=lanesOf(after);return old.length===now.length&&now.every(id=>old.includes(id))&&now.some((id,at)=>id!==old[at])?now:null;}
/** The tracks that have another name now, by lane. */
function namesOf(before,after){const old=before.cloud?.timelineLaneIds||[],out={};for(const [at,id]of(after.cloud?.timelineLaneIds||[]).entries()){const name=after.trackNames?.[at];if(id&&name!==undefined&&old.includes(id)&&before.trackNames?.[old.indexOf(id)]!==name)out[id]=name;}return out;}
function nameLanes(project,names){const lanes=project.cloud?.timelineLaneIds||[],changed=Object.entries(names||{}).filter(([id])=>lanes.includes(id));return changed.length?{...project,trackNames:{...project.trackNames,...Object.fromEntries(changed.map(([id,name])=>[lanes.indexOf(id),name]))}}:project;}
/** Tracks are rows by number: a new order gives the clips the number of their track. */
export function orderLanes(project,order){
 const lanes=project.cloud?.timelineLaneIds;if(!lanes)return project;const known=order.filter(id=>lanes.includes(id)),rest=lanes.filter(id=>id&&!known.includes(id)),next=[...known,...rest];
 if(!known.length||next.every((id,at)=>id===lanes[at])&&next.length===lanes.length)return project;const move=clip=>{const at=next.indexOf(clip.laneId);return at<0||at===clip.track?clip:{...clip,track:at};};
 const names=Object.fromEntries(next.flatMap((id,at)=>{const name=project.trackNames?.[lanes.indexOf(id)];return name===undefined?[]:[[at,name]];})),muted=(project.mutedTracks||[]).map(index=>lanes[index]?next.indexOf(lanes[index]):index);
 return{...project,...project.trackNames?{trackNames:names}:{},...project.mutedTracks?{mutedTracks:muted}:{},cloud:{...project.cloud,timelineLaneIds:next},clips:(project.clips||[]).map(move),audioClips:(project.audioClips||[]).map(move)};
}
/** `claimed`: new tracks of the project that stand for one shown before Freestyle had made it; `made`: which one stands for which. */
export function layOver(project,difference,claimed=new Set(),made=new Map()){
 project=layLanes(project,difference,claimed,made);const now=id=>made.get(id)??id,gone=difference.lanesGone.map(now);if(difference.laneOrder)project=orderLanes(project,difference.laneOrder.map(now));project=nameLanes(project,Object.fromEntries(Object.entries(difference.names||{}).map(([id,name])=>[now(id),name])));const lanes=project.cloud?.timelineLaneIds;return{...project,...difference.bpm?{bpm:difference.bpm}:{},clips:lay(project.clips,difference.clips,made),audioClips:lay(project.audioClips,difference.audioClips,made),channels:layChannels(project.channels,difference.channels,made),...lanes&&gone.length?withoutRows(project,lanes,gone):{}};
}
/** Names and Mute belong to a row by its number: a track that goes takes them along, or the next one in its row would wear them. */
function withoutRows(project,lanes,gone){
 const free=new Set(lanes.flatMap((id,at)=>gone.includes(id)?[at]:[]));
 return{cloud:{...project.cloud,timelineLaneIds:lanes.map((id,at)=>free.has(at)?null:id)},...project.trackNames?{trackNames:Object.fromEntries(Object.entries(project.trackNames).filter(([at])=>!free.has(Number(at))))}:{},...project.mutedTracks?{mutedTracks:project.mutedTracks.filter(at=>!free.has(at))}:{}};
}
/** The row a new track gets: the first one that is free, as in the saved project (see normalizeCloudProject). */
export const freeRow=lanes=>{let at=0;while(lanes[at])at++;return at;};
function layLanes(project,{lanesAdded=[],lanesKnown,channels},claimed,made){
 if(!lanesAdded.length||!project.cloud)return project;const lanes=[...project.cloud.timelineLaneIds||[]],rows=[...project.channels||[]];
 for(const id of lanesAdded){
  // Undo and Redo keep the track Freestyle made: it comes back as the same one.
  const same=made.get(id);if(same&&lanes.includes(same)){claimed.add(same);continue;}
  if(lanes.includes(id))continue;const own=same?null:lanes.find(lane=>lane&&!lanesKnown.has(lane)&&!claimed.has(lane)&&!String(lane).startsWith('pending-'));if(own){claimed.add(own);made.set(id,own);continue;}lanes[freeRow(lanes)]=same??id;const channel=channels.added.find(row=>(row.laneId||row.id)===id);if(channel)rows.push(structuredClone(same?{...channel,id:same,laneId:same}:channel));}
 return{...project,channels:rows,cloud:{...project.cloud,timelineLaneIds:lanes}};
}
function layChannels(rows=[],{change,gone},made=new Map()){const id=row=>made.get(row.id)??row.id,out=new Set(gone.map(id)),set=new Map(change.map(row=>[id(row),row.set]));return rows.filter(row=>!out.has(idOf(row))).map(row=>set.has(idOf(row))?{...row,...set.get(idOf(row))}:row);}
const copy=project=>({...project,...project.trackNames?{trackNames:{...project.trackNames}}:{},...project.mutedTracks?{mutedTracks:[...project.mutedTracks]}:{},clips:structuredClone(project.clips||[]),audioClips:structuredClone(project.audioClips||[]),channels:structuredClone(project.channels||[]),cloud:project.cloud&&{...project.cloud,timelineLaneIds:[...project.cloud.timelineLaneIds||[]]}});
/** `real()` gives the saved project, `paint()` draws the workspace again. */
export class ProjectLayers{
 constructor({real,paint=()=>{}}){Object.assign(this,{real,paint});this.list=[];this.became=new Map();this.lanes=new Map();this.drawing=0;this.draft=null;this.version=0;this.shown=null;}
 get any(){return this.list.length>0;}
 /** The saved project; while drawing, with everything that is still on its way. */
 project(){
  if(this.draft)return this.draft;const real=this.real();if(!this.drawing||!this.list.length||!real)return real;
  if(this.shown?.real!==real||this.shown.version!==this.version){const claimed=new Set(),made=new Map(this.lanes);this.shown={real,version:this.version,project:this.list.reduce((project,layer)=>{const before=new Set(claimed),next=layOver(project,layer,claimed,made);layer.claims=[...claimed].filter(id=>!before.has(id));return next;},real)};}
  return this.shown.project;
 }
 /** The saved project as it is now: an edit changes its clips in place. */
 asItIs(){const real=this.real();return real&&copy(real);}
 /** Runs `fn` with the project as it is on screen. */
 draw(fn){this.drawing++;try{return fn();}finally{this.drawing--;}}
 /** `change(project)` changes a copy of what is on screen; its difference shows at once.
  * Returns {end,undo,redo}: `end()` takes it away, `undo` and `redo` are the ways back and forth. */
 add(change,options){
  let redo,undo;try{const before=this.draw(()=>this.project());if(!before)return none();const draft=copy(before),was=this.draft;this.draft=draft;try{change(draft);}finally{this.draft=was;}for(const kind of ['clips','audioClips'])comes(before[kind],draft[kind]);redo=projectDifference(before,draft,options);undo=projectDifference(draft,before,options);}catch{return none();}
  return{end:this.lay(redo),undo,redo};
 }
 /** The way from one picture to the other and back, for values that are shown already. */
 between(first,second,options){try{const now=this.draw(()=>this.project()),from=copy(now),to=copy(now);first(from);second(to);return{redo:projectDifference(from,to,options),undo:projectDifference(to,from,options)};}catch{return{undo:null,redo:null};}}
 /** Lays a difference made before over the picture. */
 lay(difference){
  if(!difference)return()=>{};const layer={...difference};this.list.push(layer);this.version++;this.paint();
  return()=>{const at=this.list.indexOf(layer);if(at<0)return;this.list.splice(at,1);this.note(layer);for(const later of this.list.slice(at))if(layer.claims?.length)later.lanesKnown=new Set([...later.lanesKnown||[],...layer.claims]);this.version++;this.paint();};
 }
 /** Which saved clips the ones shown before them have become. */
 note(layer){const real=this.real();if(!real)return;const taken=new Set(this.lanes.values()),lanes=(real.cloud?.timelineLaneIds||[]).filter(id=>id&&!layer.lanesKnown?.has(id)&&!taken.has(id));for(const id of layer.lanesAdded||[])if(lanes.length)this.lanes.set(id,lanes.shift());for(const kind of ['clips','audioClips'])for(const row of layer[kind].added){const made=(real[kind]||[]).find(clip=>atPlace(clip,placeOf(row)));if(made)this.became.set(idOf(row),made.id);}}
 /** The lane Freestyle made for one that was shown before. */
 lane(id){return this.lanes.get(id)??id;}
 /** The id a clip has now: every Redo makes it anew, with another one. */
 known(id){for(let left=256;left--;){const next=this.became.get(id);if(next===undefined||next===id)break;id=next;}return id;}
 /** The clip of `project` that a clip on screen stands for. */
 find(shown,project=this.real()){
  const rows=(shown.patternId?project?.clips:project?.audioClips)||[],id=idOf(shown),now=this.known(id);
  return rows.find(clip=>clip.id===shown?.id&&idOf(clip)===id)||rows.find(clip=>idOf(clip)===id)||rows.find(clip=>clip.id===now)||(shown.pending?rows.find(clip=>atPlace(clip,placeOf(shown))):null)||null;
 }
 /** The clip of `project` (as it is on screen) that `id` stands for: itself, the one that took the place of a clip shown before Freestyle had
  * made it, or the one still shown for a clip that is made already (Undo and Redo of it are waiting). */
 standIn(id,project=this.draw(()=>this.project())){
  if(!id||!project)return null;const rows=[...project.clips||[],...project.audioClips||[]],now=this.known(id),own=rows.find(clip=>clip.id===id)||rows.find(clip=>clip.id===now)||rows.find(clip=>this.became.has(clip.id)&&this.known(clip.id)===now);if(own)return own;
  const row=this.coming.find(clip=>clip.id===id);return row&&rows.find(clip=>atPlace(clip,placeOf(row)))||null;
 }
 /** Clips on screen that Freestyle has not made yet. */
 get coming(){return this.list.flatMap(layer=>[...layer.clips.added,...layer.audioClips.added]);}
 clear(){if(!this.list.length)return;this.list=[];this.version++;this.paint();}
}
/** A clip that is new in the picture gets another id when it is saved: Undo finds it by its place. */
function comes(before=[],after=[]){const old=new Set(before.map(idOf));for(const row of after)if(!old.has(idOf(row)))row.pending=true;}
const none=()=>({end:()=>{},undo:null,redo:null});
/** The steps as they were pressed, so that Undo and Redo show at once too. A step gets the way back it really had once it is saved. */
export class ShownSteps{
 constructor(){this.past=[];this.future=[];}
 /** `step` waits until it is saved: then `record` says so. */
 edit(step){step.recorded=false;this.past.push(step);this.future.length=0;return step;}
 /** An edit without a picture of its own goes below the ones that still wait: it was saved before them. */
 record(step=null){
  if(step&&!step.recorded){step.recorded=true;return;}
  const at=this.past.findIndex(row=>row.recorded===false),done={undo:null,redo:null,recorded:true};if(at<0)this.past.push(done);else this.past.splice(at,0,done);this.future.length=0;
 }
 forget(step){for(const list of [this.past,this.future]){const at=list.indexOf(step);if(at>=0)list.splice(at,1);}}
 take(direction){const from=direction==='undo'?this.past:this.future,to=direction==='undo'?this.future:this.past,step=from.pop();if(step)to.push(step);return step||null;}
 giveBack(direction,step){if(!step)return;const from=direction==='undo'?this.future:this.past,to=direction==='undo'?this.past:this.future,at=from.indexOf(step);if(at>=0){from.splice(at,1);to.push(step);}}
 clear(){this.past.length=this.future.length=0;}
}
let serial=0;
/** A clip Freestyle has not made yet, cut from `clip`; `waveSource` names the clip whose waveform it shows. */
export const piece=(clip,start,length)=>({...structuredClone(clip),id:`pending-${++serial}`,cloudId:null,pending:true,waveSource:clip.waveSource||idOf(clip),start,offset:(clip.offset||0)+start-clip.start,length});
/** Split, delete (with or without closing the gap) and trim over a time range, in beats, on the lanes given. */
export function changeRange(project,{operation,laneIds,from,to,ripple=false}){
 const rows=[],lanes=new Set(laneIds),tiny=1e-6;
 for(const clip of project.audioClips||[]){
  const end=clip.start+clip.length;if(!lanes.has(clip.laneId)){rows.push(clip);continue;}
  if(operation==='split'){let rest=clip;for(const at of [...new Set([from,to])].sort((a,b)=>a-b))if(at>rest.start+tiny&&at<rest.start+rest.length-tiny){const until=rest.start+rest.length;rows.push({...rest,length:at-rest.start});rest=piece(rest,at,until-at);}rows.push(rest);continue;}
  const touches=clip.start<to-tiny&&end>from+tiny;
  if(operation==='trim-to-selection'){if(!touches){rows.push(clip);continue;}const start=Math.max(clip.start,from);rows.push({...clip,start,offset:(clip.offset||0)+start-clip.start,length:Math.min(end,to)-start});continue;}
  const shift=ripple?to-from:0;if(!touches){rows.push(clip.start>=to-tiny?{...clip,start:clip.start-shift}:clip);continue;}
  const left=clip.start<from-tiny,right=end>to+tiny;if(left)rows.push({...clip,length:from-clip.start});if(right){const rest=left?piece(clip,to,end-to):{...clip,start:to,offset:(clip.offset||0)+to-clip.start,length:end-to};rows.push({...rest,start:to-shift});}
 }
 project.audioClips=rows;
}
/** The clips of a time range as they are on screen, for a later paste: by lane, from the start of the range. */
export const pictureOf=(project,{laneIds,from,to})=>({length:to-from,lanes:laneIds.map(laneId=>(project.audioClips||[]).filter(clip=>clip.laneId===laneId&&clip.start<to-1e-6&&clip.start+clip.length>from+1e-6).map(clip=>{const start=Math.max(clip.start,from),part=piece(clip,start,Math.min(clip.start+clip.length,to)-start);return{...part,start:start-from};}))});
/** Paste: the selection goes, what is behind the cursor makes room, the copied clips go in. */
export function pastePicture(project,{picture,laneIds,from,to}){
 if(to>from)changeRange(project,{operation:'delete',laneIds,from,to,ripple:true});changeRange(project,{operation:'split',laneIds,from,to:from});
 const rows=project.audioClips.map(clip=>laneIds.includes(clip.laneId)&&clip.start>=from-1e-6?{...clip,start:clip.start+picture.length}:clip),lanes=project.cloud?.timelineLaneIds||[];
 for(const [at,laneId]of laneIds.entries())for(const clip of picture.lanes[picture.lanes.length===1?0:at]||[])rows.push({...piece(clip,clip.start,clip.length),offset:clip.offset,start:from+clip.start,laneId,track:lanes.includes(laneId)?lanes.indexOf(laneId):clip.track});
 project.audioClips=rows;
}
/** Join: clips of one lane that touch become the first of them. */
export function joinPicture(project,{laneIds,from,to}){
 for(const laneId of laneIds){
  const rows=project.audioClips.filter(clip=>clip.laneId===laneId&&clip.start<=to+1e-3&&clip.start+clip.length>=from-1e-3).sort((a,b)=>a.start-b.start);let first=rows[0];
  for(const clip of rows.slice(1)){if(near(first.start+first.length,clip.start)&&near((first.offset||0)+first.length,clip.offset||0)){first.length+=clip.length;project.audioClips.splice(project.audioClips.indexOf(clip),1);}else first=clip;}
 }
}
