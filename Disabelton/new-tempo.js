/** Freestyle sets the tempo of a new project by its first take. The pattern clips follow a few seconds later: each keeps its beats, so its
 * lengths in milliseconds become those of the new tempo (2000 ms at 120 are 2034 ms at 118). Its start follows too, or stays where it is in time. Nobody edited anything: Undo steps
 * made before that stay usable, and they carry the new places from then on. */
const finite=value=>typeof value==='number'&&Number.isFinite(value),object=value=>!!value&&typeof value==='object';
const PLACES=['startMs','durationMs','loopDurationMs','loopPhaseMs','offsetMs','windowMs'],STAMPS=['timingBpm','updatedAt','updated_at'];

/** Is `after` the same saved pattern clip as `before`, only moved to the tempo `bpm`? Null, or how much longer a beat has become. The clip
 * says which tempo its places were for; one that never followed a tempo was made at `was`, the one a new project plays at. Without a
 * change of the tempo no place may differ. Freestyle rounds to whole milliseconds before and after: half a millisecond of the old tempo, as
 * long as it is at the new one, and half a millisecond of the new. Anything further off is somebody's own move. */
export function tempoFactor(before,after,bpm,was=null){
 if(!object(before)||!object(after)||before.id!==after.id||!finite(bpm)||after.timingBpm!==bpm||before.timingBpm===bpm)return null;
 const from=finite(before.timingBpm)?before.timingBpm:finite(was)?was:bpm,factor=from/bpm,rounding=.5+.5*factor+.01;
 for(const key of new Set([...Object.keys(before),...Object.keys(after)])){
  if(STAMPS.includes(key))continue;const a=before[key],b=after[key];
  if(key==='startMs'&&a===b)continue;
  if(factor!==1&&PLACES.includes(key)&&finite(a)&&finite(b)?Math.abs(b-a*factor)>rounding:JSON.stringify(a)!==JSON.stringify(b))return null;
 }
 return factor;
}
/** The pattern clips that followed the tempo between two saved lists: id → {from,to,factor,starts}. `starts`: what became of a start, the
 * factor or 1 (it stayed in time, as all do unless one of them moved). */
export function retimedRows(before,after,bpm,was=null){
 const now=new Map((after||[]).map(row=>[row?.id,row])),out=new Map();
 for(const row of before||[]){const factor=tempoFactor(row,now.get(row?.id),bpm,was);if(factor!==null)out.set(row.id,{from:row,to:now.get(row.id),factor,starts:1});}
 const moved=[...out.values()].some(({from,to})=>from.startMs!==to.startMs);if(moved)for(const row of out.values())row.starts=row.factor;return out;
}
/** Puts the new places into everything that was retained of these pattern clips. */
export function carryRetimed(value,rows,depth=0){
 if(!rows?.size||!object(value)||depth>12)return value;
 // One side of a retained step keeps the clip three times: as it was read, without its dates, and what would be written.
 const side=rows.get(value.placementId);if(side&&object(value.canonical)&&value.canonical.timingBpm!==side.to.timingBpm)for(const part of[value.canonical,value.document,value.write])if(object(part))retime(part,side);
 const own=rows.get(value.id);if(own&&'startMs' in value&&'durationMs' in value&&value.timingBpm!==own.to.timingBpm)retime(value,own);
 for(const item of Array.isArray(value)?value:Object.values(value))carryRetimed(item,rows,depth+1);return value;
}
function retime(row,{from,to,factor,starts}){for(const key of PLACES)if(finite(row[key]))row[key]=row[key]===from[key]?to[key]:Math.round(row[key]*(key==='startMs'?starts:factor));if('timingBpm' in row)row.timingBpm=to.timingBpm;}
/** The tempo itself can arrive after the take. `baseline` (the project the Undo list goes by) at the tempo of `next`: the tempo, its time map
 * and the lengths in beats that follow from it. Null: the tempo is the same, or the time map has more than one tempo. */
export function atNewTempo(baseline,next){
 const from=baseline?.outside?.bpm,to=next?.outside?.bpm;if(!finite(from)||!finite(to)||from===to)return null;
 const plain=map=>{if(!object(map))return map;const {fingerprint,tempo,...rest}=structuredClone(map);return{...rest,tempo:(tempo||[]).map(({bpm,...point})=>point)};};
 const was=baseline.savedMetadata?.timingMap,now=next.savedMetadata?.timingMap;if((now?.tempo?.length||0)>1||JSON.stringify(plain(was))!==JSON.stringify(plain(now)))return null;
 const out=structuredClone(baseline);out.outside.bpm=to;if(out.savedMetadata){out.savedMetadata.bpm=next.savedMetadata?.bpm;if(now)out.savedMetadata.timingMap=structuredClone(now);}
 for(const list of['clips','audioClips']){
  const rows=new Map((next.outside[list]||[]).map(row=>[row?.id,row]));
  for(const row of out.outside[list]||[])for(const [key,value]of Object.entries(rows.get(row?.id)||{}))if(/start|length|offset|phase/i.test(key)&&finite(value)&&finite(row[key])&&Math.abs(row[key]*to/from-value)<=.01)row[key]=value;
 }
 return out;
}
