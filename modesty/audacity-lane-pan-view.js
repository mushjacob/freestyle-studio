import {definiteCloudRejection,retainInProgress,isIdempotencyInProgress,captureWriteRequest,replayKnownBusyWrite} from './cloud-errors.js';
import {normalizeCloudProject,assertCompleteCanonicalData} from './cloud-session.js';
import {unwrapRangeEditResult} from './audacity-range-edit.js';
import {assertAutomationJsonValue} from './audacity-automation-contract.js';
import {takeTurn} from './audacity-turns.js';
const validId=value=>typeof value==='string'&&value.length>0&&value.length<=64&&value.trim()===value&&!/[\u0000-\u001f\u007f]/.test(value);
const validPan=value=>typeof value==='number'&&Number.isFinite(value)&&value>=-1&&value<=1;
const clone=structuredClone;
const projectId=w=>w.getProject().cloud?.projectId||w.getProject().id;
const abort=()=>Object.assign(new Error('The project or editing context changed during lane pan.'),{name:'AbortError',code:'lane_pan_scope_changed'});
export function panText(value){return value===0?'Center':Math.round(Math.abs(value)*100)+'% '+(value<0?'left':'right');}
/** Exact published set_track_pan contract: durable lane string, bipolar pan,
 * persist:true. A numeric native track id is never substituted for the lane.
 */
export function assertLanePanCapability(result){
 const data=unwrapRangeEditResult(result),matches=[];const visit=value=>{if(!value||typeof value!=='object')return;if(value.name==='set_track_pan'&&value.argumentSchema)matches.push(value);for(const child of Object.values(value))visit(child);};visit(data);
 if(matches.length!==1)throw new Error('Freestyle did not return one typed lane-pan capability.');
 const cap=matches[0],s=cap.argumentSchema,p=s?.properties,required=s?.required;
 if(cap.mutates!==true||cap.destructive===true||cap.requiresConfirmation===true||s?.type!=='object'||s.additionalProperties!==false||!p||Object.keys(p).some(key=>!['track_id','pan','persist'].includes(key))||!Array.isArray(required)||!required.includes('track_id')||!required.includes('pan')||required.some(key=>!['track_id','pan','persist'].includes(key))||p.track_id?.type!=='string'||p.pan?.type!=='number'||p.pan.minimum!==-1||p.pan.maximum!==1||p.pan['x-unit']!=='-1 hard left, 0 center, 1 hard right'||p.pan['x-inferred']===true||p.persist?.type!=='boolean'||p.persist.default!==true)throw new Error('Lane pan needs the published durable-lane, -1 left / 0 center / 1 right, persist:true contract.');
 return cap;
}
export class AudacityLanePan{
 constructor(workspace){this.w=workspace;this.records=[];this.operation=null;this.waiting=new Map();}
 context(){const w=this.w,e=w.engine;return {projectId:projectId(w),trackId:e.session?.trackId,loadVersion:e.loadVersion||0,contextVersion:e.session?.contextVersion||0};}
 assertContext(c){const e=this.w.engine,n=this.context();if(!e.ready||e.loading||e.session?.closed||e.projectId&&e.projectId!==c.projectId||Object.keys(c).some(key=>n[key]!==c[key]))throw abort();}
 uncertain(id=projectId(this.w)){return this.records.some(row=>row.context.projectId===id&&row.status==='uncertain');}
 unverified(id=projectId(this.w)){return this.records.some(row=>row.context.projectId===id&&row.status==='applied-unverified');}
 lane(p,id,c){assertCompleteCanonicalData(p,'lane pan project');assertAutomationJsonValue(p);if(p.id!==c.projectId||!Array.isArray(p.lanes))throw new Error('Read the complete current project lanes before changing pan.');const seen=new Set();for(const row of p.lanes){if(!validId(row.id)||seen.has(row.id)||['projectId','project_id'].some(key=>row[key]!==undefined&&row[key]!==c.projectId))throw new Error('Canonical lane pan identities are ambiguous or foreign.');seen.add(row.id);}const rows=p.lanes.filter(row=>row.id===id);if(rows.length!==1||rows[0].kind==='backing'||rows[0].trackType==='backing'||id==='master'||id.startsWith('backing:'))throw new Error('Choose one existing ordinary persisted lane for pan.');if(!validPan(rows[0].pan))throw new Error('The canonical lane pan value is unavailable.');return rows[0];}
 async read(c){this.assertContext(c);const result=unwrapRangeEditResult(await this.w.engine.session.call('get_project',{project_id:c.projectId}));this.assertContext(c);const p=result.project??result;if(['projectId','project_id'].some(key=>result[key]!==undefined&&result[key]!==c.projectId))throw new Error('The lane-pan read belongs to another project.');return p;}
 accept(p,c){this.assertContext(c);const w=this.w,e=w.engine,s=e.session,next=normalizeCloudProject(p,s.rawState??w.getProject().cloud?.rawState??{},{projectId:c.projectId,trackId:c.trackId});s.rawProject=p;s.project=next;if(typeof e.accept==='function')e.accept(next);else{const current=w.getProject();current.channels=next.channels;current.cloud={...current.cloud,rawProject:p};}w.render?.();}
 /** The sliders show what is saved, except the one that is held or still being saved; the live mix (audacity-mix-view.js) paints its own. */
 sync(){for(const input of this.w.root?.querySelectorAll('[data-action=pan]')||[]){const track=this.w.tracks.find(row=>String(row.index)===input.closest('.au-track')?.dataset.track);input.disabled=!validId(track?.laneId);if(!track||this.w.mixView?.live?.()||this.waiting.has(track.laneId)||this.operation?.laneId===track.laneId||input.matches?.(':active'))continue;input.value=String(track.channel?.pan??0);input.title=panText(Number(input.value))+'; double-click to center';input.setAttribute('aria-valuetext',panText(Number(input.value)));}}
 acknowledgement(entry,raw){const receipt=unwrapRangeEditResult(raw);if(isIdempotencyInProgress(raw))throw Object.assign(new Error('The original lane pan request is still running.'),{code:'idempotency_in_progress',result:raw});for(const key of ['projectId','project_id'])if(receipt[key]!==undefined&&receipt[key]!==entry.context.projectId)throw new Error('The pan acknowledgement belongs to another project.');for(const key of ['laneId','lane_id'])if(receipt[key]!==undefined&&receipt[key]!==entry.laneId)throw new Error('The pan acknowledgement identifies another lane.');return receipt;}
 set(laneId,value){
  if(!validId(laneId)||!validPan(value))return Promise.reject(new Error('Choose a finite lane pan from -1 to 1.'));value=value===0?0:value;
  const waiting=this.waiting.get(laneId);if(waiting){waiting.value=value;return waiting.promise;}
  const next={value,promise:null};this.waiting.set(laneId,next);
  next.promise=takeTurn(this.w,'Pan',()=>{this.waiting.delete(laneId);return this.write(laneId,next.value);},{alone:true}).finally(()=>{this.waiting.delete(laneId);this.sync();});return next.promise;
 }
 write(laneId,value){
  const c=this.context();this.assertContext(c);
  const w=this.w,entry={context:c,laneId,requested:value,idempotencyKey:crypto.randomUUID(),status:'preparing',attempted:false,raw:null,receipt:null,before:null,after:null,error:null},job={laneId,value,promise:null};this.records.push(entry);this.operation=job;this.sync();
  job.promise=(async()=>{try{w.engine.onStatus?.('Saving lane pan: '+panText(value)+'…');await w.envelopeView?.controller.saveQueue;await w.engine.flush();this.assertContext(c);entry.before=clone(this.lane(await this.read(c),laneId,c));const capability=await w.engine.session.call('list_pro_capabilities',{action:'set_track_pan'});this.assertContext(c);assertLanePanCapability(capability);if(!w.tracks.some(track=>track.laneId===laneId))throw abort();
   entry.request=captureWriteRequest('execute_pro_action',{project_id:c.projectId,track_id:c.trackId,action:'set_track_pan',idempotency_key:entry.idempotencyKey,arguments:{track_id:laneId,pan:value,persist:true}});entry.attempted=true;entry.status='sending';entry.raw=clone(await w.engine.session.call(entry.request.name,entry.request.arguments));this.assertContext(c);entry.receipt=clone(this.acknowledgement(entry,entry.raw));entry.status='applied-unverified';
   const p=await this.read(c);entry.after=clone(this.lane(p,laneId,c));this.accept(p,c);if(entry.after.pan!==value)throw new Error('The saved lane pan does not match the requested value. Inspect the retained receipt before retrying.');entry.status='confirmed';w.engine.onStatus?.('Lane pan saved: '+panText(value));return entry;
  }catch(error){if(entry.attempted&&!entry.receipt)retainInProgress(entry,error);if(error.result!==undefined){if(entry.receipt)entry.readError=clone(error.result);else entry.raw=clone(error.result);}entry.error=error.message;if(!entry.attempted)entry.status='rejected';else if(entry.status!=='applied-unverified')entry.status=definiteCloudRejection(error)?'rejected':'uncertain';throw Object.assign(error,{lanePanReceipt:entry});}
  finally{if(this.operation===job)this.operation=null;this.sync();}})();return job.promise;
 }
 reconcile(){if(this.verification)return this.verification;const c=this.context(),entry=[...this.records].reverse().find(row=>row.context.projectId===c.projectId&&['uncertain','applied-unverified'].includes(row.status));if(!entry)return Promise.reject(new Error('No lane pan receipt is waiting for verification.'));try{this.assertContext(entry.context);}catch(error){return Promise.reject(error);}const w=this.w;this.sync();
  let replaying=false;const pending=(async()=>{try{if(entry.idempotencyInProgress){replaying=true;const recovered=await replayKnownBusyWrite({knownBusy:true,request:entry.request,call:(name,args)=>w.engine.session.call(name,args),assertCurrent:()=>this.assertContext(entry.context),parse:raw=>this.acknowledgement(entry,raw)});entry.raw=clone(recovered.raw);entry.receipt=clone(recovered.receipt);entry.idempotencyInProgress=false;entry.status='applied-unverified';}const p=await this.read(entry.context),lane=this.lane(p,entry.laneId,entry.context);entry.after=clone(lane);if(lane.pan!==entry.requested)throw new Error('The saved pan still differs from the retained request. No new write was submitted.');this.accept(p,entry.context);entry.status='confirmed';entry.error=null;return entry;}catch(error){if(replaying&&!entry.receipt)retainInProgress(entry,error);entry.error=error.message;throw error;}finally{if(this.verification===pending)this.verification=null;this.sync();}})();this.verification=pending;return pending;}
}
