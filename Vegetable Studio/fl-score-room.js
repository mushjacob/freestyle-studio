import {flRoomPpq,flPatternNumbers,flNextPatternNumber,flPatternNameOps,flMergeStepRow} from './fl-room.js';
import {flPatternNumber} from './fl-playlist-rows.js';
import {isStepPianoNote} from './step-piano.js';
import {flSourceRef} from './fl-channel-ref.js';

const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const except=(a,keys)=>Object.fromEntries(Object.entries(a).filter(([k])=>!keys.includes(k)));
const number=(project,p)=>!p?null:p.roomNumber??flPatternNumber(p?.cloudRaw??{id:p?.id},project.cloud.rawProject);
const find=(items,id)=>items.find(item=>item.id===id);
// UI-only piano projections of rack hits are never pn/ notes.
const realNotes=notes=>(notes??[]).filter(n=>!isStepPianoNote(n));
const score=p=>({...except(p,['cloudStepPiano','notes']),notes:Object.fromEntries(Object.entries(p.notes).map(([key,notes])=>[key,realNotes(notes)]))});
const bits=steps=>steps.map(v=>v?'1':'0').join('').replace(/0+$/,'');
function row(project,p,id){
 const source=project.channels.find(c=>c.id===id&&c.patternId===p.id);
 return flSourceRef(source?.cloudSource,p.cloudRaw?.data??p.cloudRaw)?.channel;
}
function encodeNote(n,q){
 if(!Number.isFinite(n.velocity)||n.muted||n.slide||!Number.isInteger(n.pitch)||n.pitch<0||n.pitch>127||!(n.velocity>0&&n.velocity<=1)||!Number.isFinite(n.start)||n.start<0||!Number.isFinite(n.duration)||n.duration<=0)return null;
 return {t:Math.round(n.start*q),k:n.pitch,l:Math.max(1,Math.round(n.duration*q)),v:n.velocity};
}
function encodeClip(c,p,q){
 if(!p||!Number.isInteger(c.track)||c.track<0||c.track>=500||!Number.isFinite(c.start)||c.start<0||!Number.isFinite(c.length)||c.length<=0)return null;
 return {p,s:Math.round(c.start*q),l:Math.max(1,Math.round(c.length*q))};
}
const matches=(value,fields)=>fields&&Object.entries(fields).every(([k,v])=>value?.[k]===v);
// Never choose between two coincident notes or clips. Preserve FL-only data on moves.
function existing(state,prefix,item,fields){
 const ref=item.roomKey??item.cloudRaw?.dawRef?.key;
 if(ref)return typeof ref==='string'&&ref.startsWith(prefix)&&matches(state[ref],fields)?ref:null;
 const keys=Object.keys(state).filter(k=>k.startsWith(prefix)&&matches(state[k],fields));
 return keys.length===1?keys[0]:null;
}
// All or nothing. A mixed edit with an operation the room cannot represent stays
// on the Studio API. Never write the same edit through both paths.
export function scorePlan(before,after,state,mint=()=>crypto.randomUUID()){
 const raw=before.cloud?.rawProject;
 if(raw?.dawView?.daw!=='fl'||raw.timingMap?.isConstantTempo===false||!same(except(before,['selectedPattern','bpm','patterns','clips']),except(after,['selectedPattern','bpm','patterns','clips'])))return null;
 const q=flRoomPpq(state),ops=[],bindings=[];
 if(before.bpm!==after.bpm){
  if(!Object.hasOwn(state,'tempo')||!Number.isFinite(after.bpm)||after.bpm<10||after.bpm>522||!same(before.patterns.map(score),after.patterns.map(score))||!same(before.clips,after.clips))return null;
  return {ops:state.tempo===after.bpm?[]:[['tempo',after.bpm]],bindings};
 }
 let changedGrid=false;
 if(before.patterns.some(p=>!find(after.patterns,p.id)))return null;
 const used=flPatternNumbers(raw,before.patterns,state);
 for(const p of after.patterns){
  const prev=find(before.patterns,p.id);
  if(!prev){
   if(p.cloudId||p.bars!==1||Object.keys(p.steps).length||Object.keys(p.notes).length||!p.name?.trim()||p.name.length>128)return null;
   const n=flNextPatternNumber(used);if(n>9999)return null;
   used.add(n);ops.push(...flPatternNameOps(n,p.name));bindings.push([p,'roomNumber',n]);continue;
  }
  if(same(prev,p))continue;
  const n=number(before,prev);
  if(!n||state['pat/'+n+'/del']||!same(except(prev,['notes','steps','name','cloudStepPiano']),except(p,['notes','steps','name','cloudStepPiano'])))return null;
  if(prev.name!==p.name&&(!p.name?.trim()||p.name.length>128))return null;
  if(prev.name!==p.name)ops.push(...flPatternNameOps(n,p.name));
  for(const id of new Set([...Object.keys(prev.steps),...Object.keys(p.steps),...Object.keys(prev.notes),...Object.keys(p.notes)])){
   const old=prev.steps[id]??[],steps=p.steps[id]??[],a=realNotes(prev.notes[id]),b=realNotes(p.notes[id]);
   if(same(old,steps)&&same(a,b))continue;
   const ch=row(before,prev,id);if(ch==null)return null;
   if(!same(old,steps)){
    if(Math.max(old.length,steps.length)>64||steps.some((v,i)=>v!==old[i]&&v!==true&&v!==false))return null;
    changedGrid=true;
    const key='ch/'+ch+'/g/'+n;
    if(state[key]!=null&&(typeof state[key]!=='string'||!/^[01]{0,64}$/.test(state[key])))return null;
    const value=flMergeStepRow(bits(old),bits(steps),Object.hasOwn(state,key)?state[key]:bits(old));
    if(value!==(state[key]??null))ops.push([key,value]);
   }
   const prefix='pn/'+n+'/'+ch+'/';
   for(const note of a){
    const next=find(b,note.id);if(same(note,next))continue;
    const key=existing(state,prefix,note,encodeNote(note,q));if(!key)return null;
    if(!next){ops.push([key,null]);continue;}
    const fields=encodeNote(next,q);
    if(!fields||!same(except(note,['start','duration','velocity','pitch']),except(next,['start','duration','velocity','pitch'])))return null;
    ops.push([key,{...state[key],...fields}]);bindings.push([next,'roomKey',key]);
   }
   for(const note of b)if(!find(a,note.id)){
    const fields=encodeNote(note,q);if(!fields)return null;
    const key=prefix+'w-'+mint();ops.push([key,fields]);bindings.push([note,'roomKey',key]);
   }
  }
 }
 for(const c of before.clips){
  const next=find(after.clips,c.id);if(same(c,next))continue;
  const n=number(before,find(before.patterns,c.patternId)),key=existing(state,'pl/'+(c.track+1)+'/',c,encodeClip(c,n,q));if(!key)return null;
  if(!next){ops.push([key,null]);continue;}
  const fields=encodeClip(next,n,q);if(!fields||!same(except(c,['track','start','length']),except(next,['track','start','length'])))return null;
  const target='pl/'+(next.track+1)+'/'+key.split('/')[2];
  if(target!==key){if(state[target]!=null)return null;ops.push([key,null]);}
  ops.push([target,{...state[key],...fields}]);bindings.push([next,'roomKey',target]);
 }
 for(const c of after.clips)if(!find(before.clips,c.id)){
  if(c.cloudRaw||c.muted||c.offset)return null;
  const fields=encodeClip(c,number(after,find(after.patterns,c.patternId)),q);if(!fields)return null;
  const key='pl/'+(c.track+1)+'/w-'+mint();ops.push([key,fields]);bindings.push([c,'roomKey',key]);
 }
 if(new Set(ops.map(([key])=>key)).size!==ops.length)return null;
 return ops.length||changedGrid?{ops,bindings}:null;
}

// Draw the room's change immediately while the bridge prepares the canonical
// read. Unmapped channels and ambiguous identities wait for that read.
export function paintScore(project,ops,previous,state){
 const q=flRoomPpq(state);let changed=false;
 for(const [key,value] of ops){
  if(key==='tempo'){
   if(Number.isFinite(value)&&value>=10&&value<=522){project.bpm=value;changed=true;}
   continue;
  }
  const grid=/^ch\/(\d+)\/g\/(\d+)$/.exec(key),note=/^pn\/(\d+)\/(\d+)\/[^/]+$/.exec(key),clip=/^pl\/(\d+)\/[^/]+$/.exec(key);
  if(!grid&&!note&&!clip)continue;
  if(clip&&value==null){
   const index=project.clips.findIndex(c=>c.roomKey===key||c.cloudRaw?.dawRef?.key===key);
   if(index>=0){project.clips.splice(index,1);changed=true;continue;}
  }
  const prior=previous[key],n=grid?+grid[2]:note?+note[1]:(value??prior)?.p;
  const patterns=project.patterns.filter(p=>number(project,p)===n);
  if(patterns.length!==1)continue;
  const p=patterns[0];
  if(clip){
   const track=+clip[1]-1;if(track<0||track>=500)continue;
   const candidates=project.clips.filter(c=>c.roomKey===key||c.cloudRaw?.dawRef?.key===key||
    (c.patternId===p.id&&c.track===track&&matches(prior,encodeClip(c,n,q))));
   if(candidates.length>1)continue;
   const [current]=candidates;
   if(value==null){if(current){project.clips.splice(project.clips.indexOf(current),1);changed=true;}continue;}
   if(!Number.isFinite(value.s)||value.s<0||!Number.isFinite(value.l)||value.l<=0||!value.p)continue;
   if(!current&&(prior||project.clips.some(c=>c.patternId===p.id&&c.track===track&&matches(value,encodeClip(c,n,q)))))continue;
   const item=current??{id:'room-'+key};
   Object.assign(item,{patternId:p.id,track,start:value.s/q,length:value.l/q,roomKey:key});
   if(!current)project.clips.push(item);changed=true;continue;
  }
  const ch=grid?+grid[1]:+note[2],ids=Object.keys(p.steps).filter(id=>row(project,p,id)===ch);
  if(ids.length!==1)continue;
  const [id]=ids;
  if(grid){
   if(value!=null&&(typeof value!=='string'||!/^[01]{0,64}$/.test(value)))continue;
   const steps=p.steps[id];
   for(let i=0;i<Math.min(64,Math.max(steps.length,value?.length??0));i++)steps[i]=value?.[i]==='1'?(steps[i]||true):false;
   changed=true;continue;
  }
  const notes=p.notes[id]??[];
  const candidates=realNotes(notes).filter(item=>item.roomKey===key||item.cloudRaw?.dawRef?.key===key||matches(prior,encodeNote(item,q)));
  if(candidates.length>1)continue;
  const [current]=candidates;
  if(value==null){if(current){notes.splice(notes.indexOf(current),1);changed=true;}continue;}
  if(!Number.isFinite(value.t)||!Number.isFinite(value.l))continue;
  const fields={start:value.t/q,pitch:value.k,duration:value.l/q,velocity:value.v};
  if(!encodeNote(fields,q)||!current&&(prior||notes.some(item=>matches(value,encodeNote(item,q)))))continue;
  const item=current??{id:'room-'+key};Object.assign(item,fields,{roomKey:key});
  if(!current)(p.notes[id]??=[]).push(item);changed=true;
 }
 return changed;
}
