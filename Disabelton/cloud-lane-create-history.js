/** Saved Undo/Redo for exactly one newly created, content-free lane. */
import {changedPaths,onMovingRevision} from './moving-revision.js';
import {assertCompleteCanonicalData} from './cloud-session.js';
const clone=structuredClone,record=v=>!!v&&typeof v==='object'&&!Array.isArray(v),id=v=>typeof v==='string'&&v.length>0&&v.length<=64&&!/[\u0000-\u0020\u007f]/.test(v);
const collections=['lanes','clips','patterns','placements'],ignored=new Set(['_studioApi','timelineRevision','updatedAt','updated_at']);
// displayOrder: Freestyle numbers the rows again when it puts a track back. A placement that moved has another lane or start.
const stable=(v,path=[])=>Array.isArray(v)?v.map((child,index)=>stable(child,[...path,index])):record(v)?Object.fromEntries(Object.keys(v).filter(k=>!(path.length===0&&ignored.has(k)||path.length===2&&collections.includes(path[0])&&['updatedAt','updated_at'].includes(k)||path.length===2&&path[0]==='placements'&&k==='displayOrder')).sort().map(k=>[k,stable(v[k],[...path,k])])):v;
const same=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
const fail=(message,code='lane_create_history_unconfirmed')=>Object.assign(new Error(message),{code});
function canonical(value){
 const raw=value?.cloud?.rawProject??value;if(!record(raw)||!id(raw.id))throw fail('Read the complete saved project before track history.');assertCompleteCanonicalData(raw,'lane creation history project');
 for(const key of collections){if(!Array.isArray(raw[key]))throw fail('Read the complete saved '+key+' before track history.');const seen=new Set();for(const row of raw[key]){if(!record(row)||!id(row.id)||seen.has(row.id))throw fail('Saved '+key+' identities are missing or duplicated.');seen.add(row.id);}if(raw.counts?.[key]!==undefined&&raw.counts[key]!==raw[key].length)throw fail('Track history counts do not match the complete saved project.');}
 return clone(raw);
}
// Production lane reads carry both `kind` and `trackType` (QA r4, every live read): audio/audio,
// audio/vocal, instrument/plugin (a typed createInstrumentLane), instrument/pattern. Older fixtures
// and replies carry only `kind`. A lane is audio, vocal or instrument by the pair, never by one field.
const LANE_KINDS={audio:{audio:'audio',vocal:'vocal'},vocal:{audio:'vocal',vocal:'vocal'},instrument:{plugin:'instrument',pattern:'instrument',instrument:'instrument'}};
export function laneHistoryKind(lane){const kind=lane?.kind,type=lane?.trackType;if(type===undefined||type===null)return['audio','vocal','instrument'].includes(kind)?kind:null;if(kind===undefined||kind===null)return{audio:'audio',vocal:'vocal',plugin:'instrument'}[type]??null;return Object.hasOwn(LANE_KINDS,kind)?LANE_KINDS[kind][type]??null:null;}
/** Moving any track renumbers every lane's `order`; the lane itself is still the same. */
function sameLane(a,b){const own=({order,...lane})=>lane;return same(own(a),own(b));}
function withoutLane(raw,laneId){const copy=clone(raw);copy.lanes=copy.lanes.filter(l=>l.id!==laneId);if(copy.counts?.lanes!==undefined)copy.counts.lanes=copy.lanes.length;return copy;}
function assertEmpty(raw,laneId){
 const references=raw.clips.some(c=>c.laneId===laneId||c.lane_id===laneId)||raw.placements.some(p=>p.laneId===laneId||p.lane_id===laneId)||raw.patterns.some(p=>{const content=p.pattern??p.data?.pattern??p;return(content.sources||[]).some(s=>s.laneId===laneId||s.lane_id===laneId);});
 if(references)throw fail('This lane now contains clips, placements or pattern sources. Undo its newer content first.');
}
function payload(result,projectId){
 let value=result?.structuredContent??result;for(let depth=0;depth<8;depth++){if(!record(value)||result?.isError||value.ok===false||value.applied===false||value.dry_run===true||value.error)throw fail('The lane history action was not acknowledged.');if(['projectId','project_id'].some(k=>value[k]!==undefined&&value[k]!==projectId))throw fail('The lane acknowledgement belongs to a different project.');if(!record(value.response))return value;value=value.response;}throw fail('Lane acknowledgement nesting exceeded its limit.');
}
export class LaneCreateHistoryController{
 constructor({before,after,laneId,getProject,getScope,read,call,flush=async()=>{},createId=()=>crypto.randomUUID(),onChange=()=>{},onRestored=null}={}){
  if(![getProject,getScope,read,call,flush,createId,onChange].every(fn=>typeof fn==='function')||onRestored!==null&&typeof onRestored!=='function')throw TypeError('Track history needs scoped project/read/call callbacks.');Object.assign(this,{getProject,getScope,read,call,flush,createId,onChange,onRestored});this.before=canonical(before);this.scope=clone(getScope());
  if(this.scope?.projectId!==this.before.id||!id(this.scope.trackId))throw fail('Capture the current project and take before adding a track.');
  this.busy=false;this.keys=new Set();this.state={status:'idle',scope:clone(this.scope),laneId:null,laneKind:null,createConfirmed:false,attempted:false,operationCommitted:false,knownNotApplied:true,rejected:false,error:null,receipts:[]};if(after!==undefined)this.adopt({after,laneId});
 }
 snapshot(){return clone({...this.state,busy:this.busy,canUndo:!this.busy&&this.state.status==='committed',canRedo:!this.busy&&this.state.status==='undone'});}
 notify(){try{this.onChange(this.snapshot());}catch{}}
 assert(){if(!same(this.scope,this.getScope()))throw Object.assign(fail('The track history project or take changed.','lane_create_history_scope_changed'),{name:'AbortError'});}
 adopt({after,laneId}={}){
  this.assert();if(this.busy||this.state.status!=='idle'||!id(laneId))throw fail('Adopt one newly confirmed empty lane once.');const raw=canonical(after),lane=raw.lanes.find(l=>l.id===laneId);
  if(raw.id!==this.before.id||!lane||this.before.lanes.some(old=>old.id===laneId))throw fail('Confirm the one new empty lane in this project.');
  const kind=laneHistoryKind(lane);if(!kind||lane.deleted===true)throw fail('Confirm the newly saved audio, vocal or instrument lane.');assertEmpty(raw,laneId);
  // A source-free instrument uses Pro's same saved lane restore. Native plug-in
  // readiness after restore is separate; saved plug-in metadata stays protected.
  // Everything else is as it is saved now: others go on saving while a lane is being created.
  this.before=withoutLane(raw,laneId);this.lane=clone(lane);this.state={...this.state,status:'committed',laneId,laneKind:kind,createConfirmed:true,attempted:true,operationCommitted:true,knownNotApplied:false};this.notify();return this.snapshot();
 }
 failCreate({attempted,committed,uncertain,explicitRejection=false,error}={}){
  if(![attempted,committed,uncertain,explicitRejection].every(v=>typeof v==='boolean'))throw TypeError('Track failure needs explicit attempt, commit and uncertainty flags.');const knownNotApplied=!committed&&!uncertain&&(!attempted||explicitRejection);
  this.state={...this.state,status:knownNotApplied?'not_sent':'uncertain',attempted,operationCommitted:committed,knownNotApplied,error:String(error?.message||'Track creation was not confirmed.').slice(0,500)};this.notify();return this.snapshot();
 }
 async fresh(){this.assert();await this.read();this.assert();return canonical(this.getProject());}
 guard(raw,present){if(raw.id!==this.scope.projectId)throw fail('Read the same saved project before track history.');const matches=raw.lanes.filter(l=>l.id===this.state.laneId);if(present?matches.length!==1||!sameLane(matches[0],this.lane):matches.length!==0)throw fail('The complete owned lane changed. Undo newer target edits before track history.');assertEmpty(raw,this.state.laneId);}
 revision(raw){const meta=raw._studioApi,tag=meta?.etag;if(meta?.projectId!=null&&meta.projectId!==raw.id||typeof tag!=='string'||!tag||/[\r\n]/.test(tag))throw fail('Read the current project ETag before track history.');return tag;}
 key(){for(let n=0;n<64;n++){const key=this.createId();if(typeof key==='string'&&/^[A-Za-z0-9._:-]{8,128}$/.test(key)&&!this.keys.has(key)){this.keys.add(key);return key;}}throw fail('Track history needs a fresh write key.');}
 undo(){return this.apply('undo');}redo(){return this.apply('redo');}
 async apply(direction){
  if(this.busy||this.state.status!==(direction==='undo'?'committed':'undone'))throw fail('Inspect the retained track before repeating history.');this.busy=true;this.state.knownNotApplied=true;this.state.rejected=false;this.state.error=null;const prior=this.state.status;let attempted=false,acknowledged=false;
  try{
   this.assert();await this.flush();let raw=await this.fresh();this.guard(raw,direction==='undo');let protectedBefore=withoutLane(raw,this.state.laneId);const headers={ifMatch:this.revision(raw),idempotencyKey:this.key()},name=direction==='undo'?'delete_lane':'restore_lane',args={project_id:this.scope.projectId,lane_id:this.state.laneId,...direction==='redo'?{clip_ids:[]}:{}};
   const step={direction,name,status:'sending',idempotencyKey:headers.idempotencyKey};this.state.receipts.push(step);this.assert();attempted=true;this.state.attempted=true;this.state.knownNotApplied=false;this.notify();
   const result=await onMovingRevision(()=>this.call(name,args,headers),async()=>{
    attempted=false;this.state.knownNotApplied=true;raw=await this.fresh();this.guard(raw,direction==='undo');protectedBefore=withoutLane(raw,this.state.laneId);
    Object.assign(headers,{ifMatch:this.revision(raw),idempotencyKey:this.key()});step.idempotencyKey=headers.idempotencyKey;attempted=true;this.state.knownNotApplied=false;
   },this.pause?{pause:this.pause}:{});acknowledged=true;this.assert();const receipt=payload(result,this.scope.projectId);
   if(receipt.ok!==true&&receipt.applied!==true||receipt.laneId!==undefined&&receipt.laneId!==this.state.laneId||receipt.engine_reload_required!==undefined&&typeof receipt.engine_reload_required!=='boolean')throw fail('The lane history acknowledgement did not confirm this saved lane.');
   if(direction==='undo'&&(!Array.isArray(receipt.deletedClipIds)||receipt.deletedClipIds.length!==0))throw fail('An empty lane deletion must confirm exactly zero deletedClipIds.');
   step.status='acknowledged';step.engineReloadRequired=receipt.engine_reload_required===true;const confirmed=await this.fresh();this.guard(confirmed,direction==='redo');
   // Something else was saved meanwhile: this step is done all the same, and every other step checks its own part.
   const now=withoutLane(confirmed,this.state.laneId);this.state.others=same(now,protectedBefore)?[]:changedPaths(stable(protectedBefore),stable(now));step.status='confirmed';this.state.status=direction==='undo'?'undone':'committed';this.state.operationCommitted=true;
  }catch(error){const rejected=attempted&&!acknowledged&&error.explicitRejection===true;this.state.knownNotApplied=!attempted||rejected;this.state.rejected=rejected;this.state.status=this.state.knownNotApplied?prior:'uncertain';this.state.error=String(error?.message||'Track history was not confirmed.').slice(0,500);throw Object.assign(error,{operationCommitted:acknowledged||error.operationCommitted===true,operationUncertain:!this.state.knownNotApplied,laneCreateHistory:{...this.snapshot(),busy:false}});
  }finally{this.busy=false;this.notify();}
  // QA r5: a Redo re-creates the lane through restore_lane, which does not load an instrument/plugin chain into
  // the running session; the owner reloads it in the background (never part of the confirmed history step).
  if(direction==='redo'&&this.onRestored)try{this.onRestored(this.state.laneId);}catch{}
  return this.snapshot();
 }
}
