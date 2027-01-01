/** One recorded take as one undo step (“Undo Record”), through the existing audio-import history
 * proofs (Undo = clips:batch remove of the new clip; Redo = server-authored restore).
 * prepare() at record start captures the canonical before-state; begin() at Stop;
 * commit(clipId) after the finalized clip is read; abort() when nothing was saved. */
export class RecordingTakeHistory{
 constructor({history,createController,getProject,log=()=>{},saved=()=>{}}={}){
  if(typeof history!=='function'||typeof createController!=='function'||typeof getProject!=='function')throw new TypeError('Recording history needs history, controller and project callbacks.');
  Object.assign(this,{history,createController,getProject,log,saved});this.controller=null;this.token=null;this.reason=null;this.preparing=null;
 }
 prepare(){if(!this.preparing)this.preparing=(async()=>{try{this.controller=await this.createController();}catch(error){this.reason=error?.message||'The recording undo state could not be read.';this.log('recording-history-unavailable',{message:String(this.reason).slice(0,160)});}})();return this.preparing;}
 /** Synchronous begin when prepared: called BEFORE Stop sends take_stop, so the
  * finalized clip's refresh is never observed as an outside change. */
 beginNow(){
  if(this.token)return true;if(!this.controller)return false;
  try{this.controller.rebase?.(this.getProject());const history=this.history();this.token=(history?.beginRecording?history.beginRecording(this.controller):history?.beginAudioImport?.(this.controller))??null;if(!this.token)this.reason='Edit history is unavailable.';}catch(error){this.reason=error?.message||'Edit history is busy.';this.token=null;}
  return !!this.token;
 }
 /** finalizeRecording stayed uncertain: adopt the take only if exactly one new clip
  * appeared on its lane in the canonical project (never guess by name). */
 async adoptNewClip(laneId,{attempts=3,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)),delayMs=2000}={}){
  if(!this.token||!this.controller)return null;const known=new Set((this.controller.before?.clips||[]).map(clip=>clip?.id));
  for(let attempt=0;attempt<attempts;attempt++){
   if(attempt)await sleep(delayMs);
   let raw;try{raw=await this.controller.fresh();}catch{continue;}
   const fresh=(raw?.clips||[]).filter(clip=>clip&&!known.has(clip.id)&&clip.laneId===laneId);
   if(fresh.length===1){this.log('recording-history-adopted',{clipId:fresh[0].id,attempt});return fresh[0].id;}
   if(fresh.length>1)return null;
  }
  return null;
 }
 async begin(){
  await this.prepare();if(!this.controller||this.token)return !!this.token;
  try{const history=this.history();this.token=(typeof history?.beginRecording==='function'?history.beginRecording(this.controller):history?.beginAudioImport?.(this.controller,{source:'recording'}))??null;if(!this.token)this.reason='Edit history is unavailable.';}catch(error){this.reason=error?.message||'Edit history is busy.';this.token=null;}
  return !!this.token;
 }
 /** The take needs longer: the Undo list is free for other edits, the take's step follows with commit(). */
 release(){if(!this.token||this.late)return false;this.late=this.history()?.releaseExternalCreation?.(this.token)===true;return this.late;}
 /** After release(): reads nothing itself, other edits can be on their way. `undone()`: the take was taken back meanwhile and goes
  * away again; `redoable()`: nothing new was done since. */
 async commitLate(clipId,{undone=()=>false,redoable=()=>true,limitMs=120000,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
  const token=this.token,until=Date.now()+limitMs;let back=false;this.token=null;
  try{
   const history=this.history(),there=()=>(this.getProject()?.cloud?.rawProject?.clips||[]).some(clip=>clip?.id===clipId);
   while(history.busy||history.externalPending||history.reserved?.length||!there()){if(!history.belongsHere(token))return{undoable:false,elsewhere:true,reason:'Another project was opened.'};if(Date.now()>until){back=undone()===true;throw new Error('The saved take could not enter the Undo list.');}await sleep(50);}
   this.controller.adopt({after:this.getProject(),clipId});back=undone()===true;
   if(back)await history.withdrawReleasedCreation(token,{redoable});else history.finishReleasedCreation(token);return{undoable:true,late:true,undone:back};
  }catch(error){return{undoable:false,undone:back,reason:error?.message||'The recorded region is saved, but its undo step could not be confirmed.'};}
 }
 /** The step of the saved take; then the view looks again for what Freestyle completes (`saved`). */
 async commit(...take){try{return await this.keep(...take);}finally{this.saved();}}
 async keep(clipId,options){
  if(!this.token)return{undoable:false,reason:this.reason};if(this.late)return this.commitLate(clipId,options);const token=this.token;this.token=null;
  try{await this.controller.fresh();this.controller.adopt({after:this.getProject(),clipId});this.history().finishAudioImport(token);return{undoable:true};}
  catch(error){try{this.controller.failImport({attempted:true,committed:true,uncertain:false,error});this.history().failAudioImport(token,error);}catch{}return{undoable:false,reason:error?.message||'The recorded region is saved, but its undo step could not be confirmed.'};}
 }
 abort(error,{saved=false,uncertain=false}={}){
  if(!this.token)return;const token=this.token;this.token=null;
  try{this.controller.failImport({attempted:true,committed:saved,uncertain:uncertain&&!saved,explicitRejection:!saved&&!uncertain,error});this.history().failAudioImport(token,error);}catch{}
 }
}
