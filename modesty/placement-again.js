/** Instrument clips when the timeline had moved on. Every placement write goes out for the revision this view saw last; Freestyle finishes a
 * recorded take a few seconds after Stop, so the next one can be refused (412: nothing was written). It is about one clip: when that is as
 * it was, the same write holds for the revision of now. */
import {MOVED_ON_MS,movedOn} from './audacity-edit-queue.js';
const WRITES=new Set(['create_pattern_placement','update_pattern_placement','delete_pattern_placement','restore_pattern_placement','split_pattern_placement']);
const FIELDS=['patternId','laneId','startMs','durationMs','loopDurationMs','repeatCount','offsetMs','loopPhaseMs','windowMs'];
const empty=value=>value==null||value===0||value===false||value===''||typeof value==='object'&&!Object.keys(value).length;
const plain=value=>Array.isArray(value)?value.map(plain):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,plain(value[key])])):value;
/** Its place and its length, and every field that is sent: a repeat must not put an older value back that somebody has changed meanwhile. A
 * value that is not known here counts as different, unless nothing is set there. */
const same=(before,row,sent={})=>[...new Set([...FIELDS,'sourceBusOverrides',...Object.keys(sent)])].every(key=>key==='id'||near(before[key],row[key])||empty(before[key])&&empty(row[key])||JSON.stringify(plain(before[key]))===JSON.stringify(plain(row[key])));
const near=(a,b)=>a===b||a==null&&b==null||Number.isFinite(Number(a))&&a!=null&&b!=null&&Math.abs(Number(a)-Number(b))<1;
const answered=result=>{const r=result?.structuredContent??result?.data??result;return r?.response&&typeof r.response==='object'?{...r,...r.response}:r;};
/** What Freestyle confirmed about a clip. The project of this view is read again only later: a copy that is undone at once, or a clip that is
 * moved twice, is known from here. Without a clip in the answer: the one that was sent, with what is known of it. */
export function noteWritten(known,name,args,result){
 const r=answered(result)||{};if(r.ok===false||r.error)return;const keep=row=>{const id=row?.id;if(id)known.set(String(id),{...known.get(String(id)),...Object.fromEntries(Object.entries(row).filter(([,value])=>value!==undefined))});};
 const id=r.placement?.id??r.placementId??r.placement_id??args?.placement_id??r.id;
 if(name==='create_pattern_placement'||name==='update_pattern_placement')keep({...args?.placement,id});
 for(const row of [r.placement,r.left,r.right,name==='delete_pattern_placement'?null:r])if(row?.startMs!==undefined)keep(row);
}
/** May `name` be sent again for the project `now`? `was`: the instrument clips as this view had them; `known`: as Freestyle confirmed them. */
export function holdsNow(name,args,was,now,known){
 if(name==='create_pattern_placement'||name==='restore_pattern_placement')return true;// a clip that comes stands beside whatever else was saved
 const id=args?.placement_id,before=was?.find(row=>row.id===id),row=now?.find(entry=>entry.id===id);
 if(name==='split_pattern_placement'&&args.undo)return !!row;
 if(!row)return false;if(before&&same(before,row,args.placement))return true;
 const written=known?.get(String(id));return written?.startMs!==undefined&&same(written,row,args.placement);
}
/** `send(more)` writes; after a 412 it is called with a key of its own, because Freestyle takes a key for one request only.
 * `read()` gives the saved clips with all their fields; reading the project before that tells the view the new revision. */
export async function repeatPlacement(name,args,{was,send,read,known=new Map(),pauses=MOVED_ON_MS,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}){
 if(!WRITES.has(name)||args?.if_match!=null||args?._studio?.if_match!=null)return send({});
 const rows=structuredClone(was()||[]),confirmed=new Map(known);let more={};
 for(let tries=0;;tries++)try{const result=await send(more);noteWritten(known,name,args,result);return result;}
  catch(error){
   if(!movedOn(error)||tries>=pauses.length)throw error;if(pauses[tries])await sleep(pauses[tries]);
   let now;try{now=(await read())?.placements;}catch{throw error;}
   if(!Array.isArray(now)||!holdsNow(name,args,rows,now,confirmed))throw error;more={idempotency_key:globalThis.crypto.randomUUID()};
  }
}
