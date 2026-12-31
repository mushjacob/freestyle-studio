/** Add Track without a wait or a dialog.
 *
 * The row is on screen in the same frame as the click; one create request follows. Its reply names the saved lane, which
 * is drawn from that reply at once, and the project is read again in the background. Tracks added quickly one after the
 * other are created in order. A refused creation takes its row away again and says why.
 */
export const TRACK_NAMES=Object.freeze({vocal:'Voice/Audio',audio:'Guitar/Bass',instrument:'Instrument'});
/** A new instrument track plays at once: the free LABS piano (Freestyle's catalog id and patch name). */
export const DEFAULT_INSTRUMENT=Object.freeze({instrumentId:'labs',preset:'Soft Piano'});
const newKey=()=>globalThis.crypto?.randomUUID?.()||`track-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,12)}`;
const failure=(message,fields={})=>Object.assign(new Error(message),fields);

/** The new lane's id and saved revision, from either create reply. */
export function createdLane(result){
 let value=result?.data??result?.structuredContent??result;
 for(let depth=0;depth<6&&value&&typeof value==='object'&&!Array.isArray(value);depth++){
  if(value.ok===false||value.error)throw failure(typeof value.error==='string'?value.error:value.error?.message||value.message||'Freestyle refused the new track.',{explicitRejection:true});
  const ids=[value.laneId,value.trackId,value.lane?.id,value.track?.id,value.db_lane_id].filter(id=>typeof id==='string'&&id);
  if(ids.length){if(new Set(ids).size!==1)break;return{laneId:ids[0],revision:value.timelineRevision??null,presetApplied:value.presetApplied};}
  value=value.response;
 }
 throw failure('Freestyle did not name the new track. Reload the project before adding it again.',{operationUncertain:true});
}

export class InstantTracks{
 /**
  * @param {object} deps
  * session          CloudSession (call, projectNewLane)
  * studio           StudioApiClient-like {call(operationId,{path,body},{idempotencyKey})}
  * scope()          {projectId,trackId,loadVersion,contextVersion}
  * history()        CloudPatternHistory or null
  * flush()          save pending edits first
  * inTurn(run,row)  optional: starts run() when every edit before this one is saved
  * refresh()        re-read the saved project
  * showRow(spec)    draw the row now; returns {select(),saved(),remove()}; saved(): Freestyle has the track (its lane may be drawn later)
  * onLane(id,row)   the saved lane is drawn (select it, …); row.selected: was its row still the chosen one?
  * prepare(id,spec) optional: load the lane in the running engine, after it is drawn
  * undoStep(id)     {undo,redo,previewModel}
  */
 constructor(deps){Object.assign(this,{inTurn:run=>run(),prepare:null,undoStep:null,log:()=>{},onError:()=>{},onSettled:()=>{},history:()=>null},deps);this.queue=Promise.resolve();this.pending=[];}
 get busy(){return this.pending.length>0;}
 /** Resolves when every track being added is saved, drawn and loaded (Record right after Add Track waits for this). */
 async settled(){while(this.pending.length)await Promise.allSettled(this.pending.map(entry=>entry.ready));}
 add({kind='vocal',name=TRACK_NAMES[kind],...options}={}){
  const scope=this.scope(),started=performance.now(),row=this.showRow({name,kind}),entry={kind,name,row,ready:null};
  row?.select?.();this.pending.push(entry);
  const before=this.queue,run=this.inTurn(()=>before.then(()=>this.create({kind,name,scope,row,started,...options})),row);this.queue=run.catch(()=>{});
  entry.ready=run.finally(()=>{const at=this.pending.indexOf(entry);if(at>=0)this.pending.splice(at,1);row?.remove?.();try{this.onSettled();}catch{}});
  entry.ready.catch(error=>{if(error?.name!=='AbortError')this.onError(error);});
  return entry.ready;
 }
 same(scope){try{const now=this.scope();return ['projectId','trackId','loadVersion','contextVersion'].every(key=>now[key]===scope[key]);}catch{return false;}}
 assert(scope){if(!this.same(scope))throw failure('The project changed while the track was added.',{name:'AbortError'});}
 async send({kind,name,scope,instrumentId=DEFAULT_INSTRUMENT.instrumentId,preset=instrumentId===DEFAULT_INSTRUMENT.instrumentId?DEFAULT_INSTRUMENT.preset:undefined}){
  const idempotencyKey=newKey();
  if(kind!=='instrument')return this.session.call('create_track',{project_id:scope.projectId,kind,name},{idempotencyKey});
  const body={instrument_id:instrumentId,name,...scope.trackId?{track_id:scope.trackId}:{},...preset?{preset}:{}};
  const write=()=>this.studio.call('createInstrumentLane',{path:{project_id:scope.projectId},body},{idempotencyKey});
  return typeof this.session.fenceMutation==='function'?this.session.fenceMutation(write):write();
 }
 async create({kind,name,scope,row,started,...options}){
  this.assert(scope);const history=this.history();let token=null,sent=false,made=null;
  try{
   await this.flush();this.assert(scope);
   // The step opens before the write, so the reads that follow are this step and never "changed outside".
   try{token=history?.beginExternalStep({kind:'lane_create',label:'Add Track'})??null;}catch{token=null;}
   sent=true;made=createdLane(await this.send({kind,name,scope,...options}));row?.saved?.();this.assert(scope);
   const lane={id:made.laneId,name,kind,trackType:kind,volume:1,pan:0,muted:false,solo:false,busId:'master',pluginChain:[],sends:[]};
   // Drawing the lane moves the waiting row down one, so whether it is still the chosen one is asked before.
   const asked={selected:row?.selected!==false},drawn=this.session.projectNewLane?.({lane,revision:made.revision},scope)===true;
   if(drawn){row?.remove?.();this.onLane(made.laneId,asked);}
   this.log('instant-track',{kind,laneId:made.laneId,drawn,ms:Math.round(performance.now()-started)});
   // Saved and usable from here on: a failed read only delays the details.
   await this.refresh().catch(error=>this.log('instant-track-read',{laneId:made.laneId,message:String(error?.message||error).slice(0,160)}));this.assert(scope);
   if(!drawn){row?.remove?.();this.onLane(made.laneId,asked);}
   if(token){const step=this.undoStep?.(made.laneId,{kind,name});if(step)history.finishExternalStep(token,{detail:{laneId:made.laneId,kind},...step});else history.failExternalStep(token,{operationUncertain:true});token=null;}
   if(made.presetApplied===null&&(options.preset||kind==='instrument'&&!options.instrumentId))this.onError(failure(`${name} was added, but its sound did not load. Open the instrument and choose a patch.`,{operationCommitted:true}));
   await Promise.resolve(this.prepare?.(made.laneId,{kind,name})).catch(error=>this.log('instant-track-prepare',{laneId:made.laneId,message:String(error?.message||error).slice(0,160)}));
   return{laneId:made.laneId,kind,name};
  }catch(error){
   if(token)history.failExternalStep(token,made?{operationUncertain:true}:error);
   if(sent&&!made&&this.same(scope))await this.refresh().catch(()=>{});
   throw error;
  }
 }
}
