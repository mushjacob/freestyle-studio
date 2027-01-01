/** Nothing is ever refused while something is being saved. What the person does goes on screen at once and is kept here as an
 * ordered list on top of the saved project:
 *  - edits: made while something outside the edit queue is saved (a mixer value, a split, an Undo step, a project that is
 *    read again). They go to the engine as soon as it is their turn;
 *  - actions with a request of their own (a split, a new track). `change(project)` shows the expected result until the saved
 *    project has it. It must do nothing to a project that has it already.
 *  - undo: Undo of something that is not saved yet. The screen shows the project as it was before it, until the saved project
 *    has caught up. Redo of it shows what Undo took away, in the same way.
 * Every saved project that arrives meanwhile is shown with this list on top, in order.
 *
 * Each edit is saved by itself, because it is one Undo step. Only edits of the same `kind` that follow each other (clicks in one
 * pattern) are saved together; `kind(before,after)` names it, null for an edit that stands alone.
 * `blocked()` says whether edits have to wait, `rebase(local,base,saved)` puts edits onto a newer project and throws when
 * their target is gone, `dropped(error)` reports edits that could not be kept, `repaint()` shows the project again. */
const clone=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value));
export const HELD_EDITS_POLL_MS=40,HELD_EDITS_LIMIT_MS=20000;

const same=(a,b)=>a===b||JSON.stringify(a)===JSON.stringify(b);
/** 'pattern:<id>' when an edit changed only the content of one pattern, else null. */
export function editKind(before,after){
 const parts=new Set();
 for(const key of new Set([...Object.keys(before||{}),...Object.keys(after||{})])){
  if(key==='selectedPattern'||same(before[key],after[key]))continue;
  if(key!=='patterns')return null;
  const old=new Map((before.patterns||[]).map(pattern=>[pattern.id,pattern]));if(old.size!==(after.patterns||[]).length)return null;
  for(const pattern of after.patterns){if(!old.has(pattern.id))return null;if(!same(old.get(pattern.id),pattern))parts.add(pattern.id);}
 }
 return parts.size===1?'pattern:'+[...parts][0]:null;
}
const near=(a,b)=>a===b||typeof a==='number'&&typeof b==='number'&&Math.abs(a-b)<.01;
/** The clip whose place was changed here and, differently, by somebody else while the edit waited; null when there is none.
 * `seen`: the saved project from when the edit was made, `saved`: the one that arrived. A change of one's own to the same clip that
 * is still on its way (`base` differs from `seen`) is no conflict, and neither is a new tempo: a clip then keeps its time or its beats. */
export function movedElsewhere(local,base,seen,saved){
 if(!seen||!saved||seen===saved)return null;
 const row=(project,clip)=>project?.cloud?.timelineLaneIds?.[clip.track]??clip.track,read={start:(p,clip)=>clip.start,length:(p,clip)=>clip.length,offset:(p,clip)=>clip.offset??0,track:row};
 for(const key of['clips','audioClips']){
  const from=new Map((base?.[key]||[]).map(clip=>[clip.id,clip])),was=new Map((seen[key]||[]).map(clip=>[clip.id,clip])),now=new Map((saved[key]||[]).map(clip=>[clip.id,clip]));
  for(const clip of local?.[key]||[]){
   const a=from.get(clip.id),b=was.get(clip.id),c=now.get(clip.id);if(!a||!b||!c)continue;
   for(const value of Object.values(read)){const mine=value(local,clip),old=value(seen,b),next=value(saved,c);if(!near(mine,value(base,a))&&near(value(base,a),old)&&!near(next,old)&&!(value!==row&&near(next*seen.bpm/saved.bpm,old))&&!near(next,mine))return{...clip,name:clip.name||c.name};}
  }
 }
 return null;
}
export class HeldEdits{
 constructor({engine,blocked,rebase,kind=()=>'edit',dropped=()=>{},before=()=>{},repaint=()=>{},log=()=>{},now=()=>Date.now(),later=(run,ms)=>setTimeout(run,ms)}){
  if(!engine||typeof blocked!=='function'||typeof rebase!=='function')throw new TypeError('Held edits need the engine, a blocked check and a rebase function.');
  Object.assign(this,{engine,blocked,rebase,kind,dropped,before,repaint,log,now,later});this.layers=[];this.sequence=0;this.base=null;this.waiters=[];this.polling=false;this.sentKind=null;this.saving=false;this.action=null;this.actions=0;/* counts everything that is done; `done` has the numbers that Undo has not taken back, to tell what came last */this.clock=0;this.done=[];/* what Undo took back before it was saved, newest last */this.taken=[];
 }
 get any(){return this.layers.length>0;}
 /** The number of the last thing done that is not undone; 0: not known here (saved long ago, or brought back by Redo). */
 get last(){return this.done.at(-1)??0;}
 did(){this.done.push(++this.clock);if(this.done.length>500)this.done.shift();return this.clock;}
 /** Undo took back the step that began with number `from`; without a number nothing is known about the order any more. */
 undone(from){this.done=from?this.done.filter(at=>at<from):[];}
 /** The engine asks this first for each edit. True: the edit waits here. */
 take(project){
  const from=this.did();this.taken=[];
  const {engine,layers}=this,last=layers.at(-1);
  this.sentFrom=from;if(!last&&(!this.base||!engine.projectId))return false;
  // One gesture, or one action that edits twice, stays one step.
  const kind=this.action||this.kind(this.base,project)||(engine.interacting?'gesture:'+(engine.gestures||0):null)||'action:'+(++this.actions);
  if(!this.action){this.action=kind;Promise.resolve().then(()=>{this.action=null;});}
  if(!last&&!this.blocked()&&!this.apart(kind)){this.sentKind=kind;return false;}
  engine.editSeq=(engine.editSeq||0)+1;
  if(last?.project&&kind&&last.kind===kind&&!last.undone)last.project=clone(project);
  else{layers.push({kind,from,number:++this.sequence,projectId:engine.projectId,base:this.base,seen:engine.snapshot,project:clone(project),since:this.now()});this.log('edit-held',{behind:layers.length-1});}
  this.base=layers.at(-1).project;this.poll();return true;
 }
 /** The engine still has an edit to send that is another Undo step. */
 apart(kind){return !!this.engine.pending&&(!kind||kind!==this.sentKind);}
 /** An action with its own request. `run` starts when everything before it is done; the promise is its result. `hide`: it drew
  * something itself that Undo has to take away; what `hide` returns ends that. `again`: the same for Redo. `step:false`: it only keeps a place, Undo passes it by.
  * `refused()`: it was given up later. */
 act(run,{change=null,ready=()=>Promise.resolve(),label='action',hide=null,again=null,step=true,refused=()=>false}={}){
  if(step)this.taken=[];
  const layer={from:this.did(),number:++this.sequence,projectId:this.engine.projectId,change,label,hide,again,step,later:refused,under:this.base,since:this.now()};this.layers.push(layer);if(change)this.repaint();
  const first=new Promise(resolve=>{layer.start=resolve;});if(this.layers[0]===layer)layer.start();
  return first.then(ready).then(()=>{if(!this.layers.includes(layer))throw Object.assign(new Error('Another project was opened.'),{name:'AbortError'});return run();}).catch(error=>{layer.refused=true;throw error;}).finally(()=>this.remove(layer));
 }
 remove(layer){const at=this.layers.indexOf(layer);if(at<0)return;this.layers.splice(at,1);this.next();if(layer.change)this.repaint();}
 /** A project is about to be shown: returns it with everything that waits on top. `saved` is an untouched copy, if there is one. */
 show(next,saved=null){
  const id=next?.cloud?.projectId||next?.id;
  if(this.layers.some(layer=>layer.projectId!==id)){
   const gone=this.layers,lost=gone.some(layer=>layer.project);this.layers=[];for(const layer of gone)layer.start?.();if(lost)this.lose(new Error('Another project was opened before the last edit was saved.'));this.next();
  }
  let shown=next,base=saved||clone(next),lost=false;
  for(const layer of [...this.layers]){
   if(layer.frozen){base=clone(layer.frozen);shown=null;continue;}
   layer.under=base;
   if(layer.change){const changed=clone(base);let did=false;try{did=layer.change(changed)!==false;}catch(error){this.log('action-preview-failed',{label:layer.label,error:String(error?.message||error).slice(0,160)});}if(did){base=changed;shown=null;}}
   else if(layer.project)try{const other=movedElsewhere(layer.project,layer.base,layer.seen,this.engine.snapshot);if(other)throw new Error(`${other.name?`“${other.name}”`:'The clip'} was changed by somebody else meanwhile. Repeat the edit.`);layer.seen=this.engine.snapshot;const merged=this.rebase(layer.project,layer.base,base);layer.base=base;layer.project=merged;base=merged;shown=null;}
   catch(error){layer.refused=true;this.layers.splice(this.layers.indexOf(layer),1);this.lose(error);lost=true;}
  }
  // Who waited for the lost edit (an Undo of it, and all that is behind that) goes on.
  if(lost)this.next();
  this.base=base;if(this.layers.length)this.poll();return shown||clone(base);
 }
 /** The engine took an edit the usual way: this is what the screen shows now. */
 sent(project){if(!this.layers.length)this.base=project;const batch=this.engine.pendingBatch;if(batch)batch.from??=this.sentFrom;}
 /** An edit that belongs to a running action goes to the engine now, without what waits behind it. */
 own(project){
  if(!this.layers.length)return project;const {engine}=this,local=engine.pending||engine.sending||engine.localBase||engine.snapshot,next=this.rebase(project,this.base,local);
  this.show(next);return next;
 }
 /** Undo of the newest step that is not saved yet: the screen goes back at once. Returns what ends this, or null when
  * everything is saved (the history shows its own step then). Its `refused()` says that the step this press was for was not saved:
  * there is nothing to undo then, least of all the step before it. `older`: how many saved steps there are to undo. */
 undo({older=1}={}){
  const {engine}=this,step=this.layers.findLast(layer=>!layer.frozen&&!layer.undone&&layer.step!==false&&(layer.under||layer.base));let frozen=step&&(step.under||step.base);
  // The engine has it already: the edits it still has to send first, then those on their way.
  const batch=step?null:[engine.pending&&(engine.pendingBatch||={}),engine.sending&&(engine.sendingBatch||={})].find(item=>item&&!item.undone)||null;
  let shown=null;if(step){step.undone=true;try{shown=step.hide?.();}catch{}}
  else if(batch){batch.undone=true;frozen=engine.pending&&batch===engine.pendingBatch?engine.sending||engine.localBase||engine.snapshot:engine.snapshot;}
  if(!frozen){this.passed(older);return null;}this.undone((step||batch).from);const taken={item:step||batch,after:clone(this.base)},ends=this.freeze(frozen,shown),end=()=>{const at=this.taken.indexOf(taken);if(at>=0)this.taken.splice(at,1);if(!this.taken.some(other=>other.item))this.taken=[];ends();};this.taken.push(taken);
  end.refused=()=>!!(step?step.refused||step.batch?.refused||step.later?.():batch?.refused);return end;
 }
 /** An Undo of something else: the next Redo is for that, and not for what was taken back here before it. */
 passed(older=1){if(this.taken.length&&older>this.taken.filter(taken=>!taken.item).length)this.taken.push({});}
 /** A Redo that something else has answered. */
 answered(){if(this.taken.length&&!this.taken.at(-1).item)this.taken.pop();}
 /** Redo of what Undo took back before it was saved: it is on screen again at once. Returns what ends this, or null. */
 redo(){
  const taken=this.taken.pop(),{item,after}=taken||{};if(!item||!after||item.refused)return null;
  item.undone=false;item.from=this.did();let shown=null;try{shown=item.again?.();}catch{}return this.freeze(after,shown);
 }
 freeze(project,shown){
  const layer={number:++this.sequence,projectId:this.engine.projectId,frozen:clone(project),since:this.now()};this.layers.push(layer);this.repaint();
  return()=>{layer.change=true;this.remove(layer);if(typeof shown==='function')try{shown();}catch{}};
 }
 lose(error){
  const {engine}=this;engine.failedSeq=Math.max(engine.failedSeq||0,engine.editSeq||0);engine.settleSaveWaiters?.();
  this.log('edit-held-dropped',{error:String(error?.message||error).slice(0,160)});try{this.dropped(error);}catch{}
 }
 /** The first in line may go; who waited for something that is done now goes on. */
 next(){
  this.layers[0]?.start?.();const first=this.layers[0]?.number??Infinity,ready=this.waiters.filter(waiter=>waiter.number<first);
  this.waiters=this.waiters.filter(waiter=>waiter.number>=first);for(const waiter of ready)waiter.done();if(this.layers.length)this.poll();
 }
 /** Resolves when everything that waits now is sent, done or given up. */
 idle(){const last=this.layers.at(-1);return last?new Promise(done=>this.waiters.push({number:last.number,done})):Promise.resolve();}
 poll(){if(this.polling||!this.layers[0]?.project)return;this.polling=true;const tick=()=>{this.polling=false;if(this.layers[0]?.project&&!this.release())this.poll();};this.later(tick,HELD_EDITS_POLL_MS);}
 /** Hands the edits that are first in line to the engine. */
 release(){
  this.before();const layer=this.layers[0],{engine}=this;if(!layer?.project)return true;
  // A state that never ends must not keep edits from being saved.
  const stuck=engine.ready&&this.now()-layer.since>HELD_EDITS_LIMIT_MS;if(this.blocked()&&!stuck)return false;
  if(this.apart(layer.kind)&&!stuck){if(!this.saving&&engine.flush){this.saving=true;Promise.resolve().then(()=>engine.flush()).catch(()=>{}).finally(()=>{this.saving=false;});}return false;}
  this.layers.shift();this.sentFrom=layer.from;
  try{engine.update(layer.project,{waited:true});layer.batch=engine.pendingBatch;}catch{this.layers.unshift(layer);return false;}
  this.sentKind=layer.kind;
  this.log('edit-held-sent',{waitedMs:Math.round(this.now()-layer.since),stuck});this.next();return true;
 }
}
