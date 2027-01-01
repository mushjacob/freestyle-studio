import {editQueue} from './audacity-edit-queue.js';
import {projectDifference} from './project-layers.js';
/** Every edit has its place: it is saved after the ones made before it, and nothing is refused because something is still being
 * saved. An edit reads what it needs when it is made (the selection, the clip), so what happens meanwhile does not change it. */
/** A hand is still on something: what waits goes on when it is let go. */
export const gestureActive=w=>!!(w.engine?.interacting||w.clipGesture||w.panGesture||w.viewport?.pinDrag||[w.selectionGesture,w.envelopeView,w.trackLayout,w.amplitudeView,w.multiToolView,w.groupMoves,w.loopRegion,w.pencil,w.mixView].some(view=>view?.active));
export const saving=w=>!!(w.busy||w.engine?.applying||w.engine?.inFlight||w.engine?.pending||w.editQueue?.busy);
/** Runs `fn` with the project as it is on screen (its first, unbroken part when it waits for something). */
export const onScreen=(w,fn)=>w.layers?w.layers.draw(fn):fn();
async function free(w,limitMs=120000){
 const end=Date.now()+limitMs;while((w.busy||w.engine?.applying||w.engine?.inFlight||w.engine?.pending||gestureActive(w))&&Date.now()<end){if(w.engine?.pending&&!w.engine.applying&&!gestureActive(w))w.engine.flush?.()?.catch?.(()=>{});await new Promise(resolve=>setTimeout(resolve,8));}
}
async function own(w,action){const before=w.busy===true;w.busy=true;try{return await action();}finally{w.busy=before;w.lanePan?.sync?.();}}
const scopeOf=w=>w.getProject?.()?.cloud?.projectId||w.getProject?.()?.id;
/** The selection as it was at the press. `set` moves it on, unless something else was selected since. */
export function selectionMark(w){
 const key=()=>JSON.stringify([w.selection?.start,w.selection?.end,[...(w.selectedTracks||[])]]),first=structuredClone(w.selection);let was=key();
 return{set(value){if(!value||key()!==was)return false;w.selection=structuredClone(value);was=key();w.paintSelection?.();return true;},back(){return this.set(first);}};
}
export const settleSelection=(w,value)=>(w.turnMark??selectionMark(w)).set(value);
/** A copy is selected as soon as it is there, so the next one goes behind it. When it is taken back or refused, the clip it was made of is
 * selected again. `added`: the difference that brings the copy. */
const copiesIn=added=>[...added?.clips?.added||[],...added?.audioClips?.added||[]].map(row=>row.id);
function sourceOf(w,id){for(let left=64;left--&&id&&!w.layers.standIn(id);)id=w.copiedFrom?.get(id)??null;return id;}
export function pickCopy(w,step,direction){
 if(!step?.from||!w.layers||!w.selectedClip)return;const copies=copiesIn(step.redo),on=id=>w.layers.standIn(id)?.id??id,now=on(w.selectedClip);
 if(direction==='redo'){if(copies.length&&now===on(sourceOf(w,step.from)))w.selectedClip=copies.at(-1);}
 else if(copies.some(id=>on(id)===now))w.selectedClip=sourceOf(w,step.from);
}
/** `show(project)`: what the edit will do, shown at once and taken away when it is saved (or refused).
 * `step`: the history (w.ownedView) that keeps its way back, so it becomes a step of Undo. `select`: the selection it leaves.
 * `or`: the history that keeps it instead when the edit is about an instrument clip. `from`: the clip that `show` makes a copy of.
 * `chain`: {undo,redo} show the step in the effects panel and return what takes it away again.
 * `mix`: `show` changes values of the mixer. `picture`: {undo,redo} of an edit that is on screen already (a fader). `alone`: it builds on no other edit. `within`: part of a turn that is running already (Undo and Redo call the same code). */
export function takeTurn(w,label,action,{within=false,show=null,mix=false,step=null,or=null,select=null,from=null,picture=null,chain=null,alone=false,settled=true}={}){
 if(within)return own(w,action);
 const range=structuredClone(w.selection),mark=selectionMark(w);if(select)mark.set(select);
 const shown=show&&w.layers?w.layers.add(show,{mix}):{end:()=>{},undo:picture?.undo||null,redo:picture?.redo||null},copy=from?copiesIn(shown.redo).at(-1):null,mine=step&&w.steps?w.steps.edit({kind:step,...or?{or}:{},undo:shown.undo,redo:shown.redo,...chain?{chain}:{},...picture?{fixed:true}:{},...select?{selection:{undo:range,redo:select}}:{},...copy?{from}:{}}):null,project=scopeOf(w);
 if(copy){(w.copiedFrom??=new Map()).set(copy,from);w.selectedClip=copy;w.paintSelection?.();}
 const kept=()=>{try{return w.ownedView?.(step)?.past?.get(project)?.length||0;}catch{return 0;}},logged=()=>(w.ownedHistoryPast?.get(project)||[]).filter(kind=>kind===step).length;
 const task=editQueue(w).enqueue(label,async()=>{
  await free(w);if(project!==scopeOf(w))throw Object.assign(new Error('The project was changed before this edit was saved.'),{name:'AbortError'});
  if(settled)w.assertOwnedEditsSettled?.();const had=step?kept():0,log=step?logged():0,before=mine&&w.layers?.asItIs();w.step=mine;w.turnMark=mark;
  try{return await own(w,action);}
  finally{
   if(step&&w.recordOwnedHistory)for(let more=kept()-had-(logged()-log);more>0;more--)w.recordOwnedHistory(step,project);
   if(mine?.recorded&&before&&!picture&&!chain){const after=w.layers.real();mine.undo=projectDifference(after,before);mine.redo=projectDifference(before,after);}
   w.step=null;w.turnMark=null;
  }
 },{alone});
 const settle=()=>{if(mine&&!mine.recorded)w.steps.forget(mine);shown.end();};task.then(settle,()=>{if(select)mark.back();if(copy&&w.selectedClip===copy){w.selectedClip=null;shown.end();w.selectedClip=sourceOf(w,from);w.paintSelection?.();}settle();});return task;
}
/** Undo and Redo make clips anew, with other ids: from then on the step shows what they really did. `before`: the project before it ran. */
export function redrawStep(w,step,direction,before){
 if(!step||step.fixed||step.chain||!before||!step.undo&&!step.redo)return;const after=w.layers.real(),to=projectDifference(before,after),back=projectDifference(after,before);
 if(direction==='undo'){step.undo=to;step.redo=back;}else{step.redo=to;step.undo=back;}
}
/** A turn for code with its own try and finally: resolves to the function that gives it back. */
export function holdTurn(w,label,options){return new Promise((resolve,reject)=>{takeTurn(w,label,()=>new Promise(done=>{let given=false;resolve(()=>{if(given)return;given=true;done();});}),options).catch(reject);});}
/** Resolves when every edit made so far is saved (or refused). */
export const turnsDone=w=>w.editQueue?.busy?editQueue(w).enqueue('',async()=>{},{alone:true}):Promise.resolve();
/** The selection as it is now, for code that reads it later: `then(fn)` runs `fn` with it and puts the newer one back.
 * Tracks are kept by their lane, because their numbers change when a track is added, moved or removed meanwhile. */
export function selectionNow(w){
 const rows=onScreen(w,()=>w.tracks||[]),laneOf=index=>rows.find(track=>track.index===index)?.laneId??null,now=()=>({selection:structuredClone(w.selection),selectedTracks:new Set(w.selectedTracks),selectedClip:w.selectedClip,focusedTrack:w.focusedTrack}),kept=now(),lanes=new Map([...kept.selectedTracks,kept.focusedTrack].map(index=>[index,laneOf(index)]));
 return fn=>{
  const newer=now(),current=w.tracks||[],row=index=>{const lane=lanes.get(index);return lane?current.find(track=>track.laneId===lane)?.index??index:index;};
  Object.assign(w,{selection:structuredClone(kept.selection),selectedTracks:new Set([...kept.selectedTracks].map(row)),selectedClip:w.layers?.known(kept.selectedClip)??kept.selectedClip,focusedTrack:row(kept.focusedTrack)});try{return fn();}finally{Object.assign(w,newer);}
 };
}
