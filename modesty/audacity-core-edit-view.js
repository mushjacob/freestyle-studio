import {resolveCoreEdit,splitBoundaryReadback} from './audacity-core-edit.js';
import {takeTurn,selectionNow,onScreen} from './audacity-turns.js';
import {changeRange} from './project-layers.js';
const id=w=>{const p=w.getProject();return p.cloud?.projectId||p.id;};
/** Core single-clip edits use the existing cloud split/commit paths. Range edits
 * remain with their atomic controller; exact numeric cursor time is preserved.
 */
export class AudacityCoreEdits{
 constructor(workspace){this.w=workspace;this.lastSplit=null;}
 resolve(operation){const w=this.w;return resolveCoreEdit({operation,selection:w.selection,selectedTracks:w.selectedTracks,selectedClip:w.selectedClip,tracks:w.tracks,bpm:w.getProject().bpm});}
 context(){const w=this.w,e=w.engine;return JSON.stringify([id(w),e.projectId,e.ready,e.loading,e.loadVersion||0,e.session?.projectId,e.session?.trackId,e.session?.contextVersion||0,e.session?.closed===true]);}
 idle(){const w=this.w;if(w.engine.playing||w.paused||w.engine.recorder?.recording)throw new Error('Stop audio before splitting or trimming.');if(!w.engine.ready||w.engine.loading||w.engine.session?.closed||w.engine.projectId&&w.engine.projectId!==id(w)||w.engine.session?.projectId&&w.engine.session.projectId!==id(w))throw new Error('Connect the current cloud project before editing.');}
 async split(){
  this.idle();const w=this.w,shown=onScreen(w,()=>this.resolve('split')),at=selectionNow(w);
  if(shown.kind==='pattern'){
   if(!w.patternSplits)throw new Error('The cloud pattern-split controller is unavailable.');
   // The existing controller captures the durable selected placement and owns
   // its transaction/history. Highlight the uniquely resolved placement.
   w.selectedClip=shown.clip.id;w.paintSelection?.();return w.patternSplits.split();
  }
  return takeTurn(w,'Split',()=>this.splitTurn(at),{show:project=>changeRange(project,{operation:'split',laneIds:[shown.clip.laneId],from:shown.cursorBeat,to:shown.cursorBeat})});
 }
 async splitTurn(at){
  const w=this.w,context=this.context();
  try{
   await w.envelopeView?.controller.saveQueue;await w.engine.flush();if(context!==this.context())throw new Error('The project changed while the split was waiting.');
   const plan=at(()=>this.resolve('split')),before=structuredClone(plan.clip);
   this.lastSplit={projectId:id(w),clipId:plan.clip.cloudId,cursorSec:plan.cursorSec,status:'pending',receipt:null};
   const receipt=await w.engine.session.splitAudioClip(plan.clip,plan.cursorBeat);this.lastSplit.receipt=structuredClone(receipt??null);this.lastSplit.readback=context===this.context()?splitBoundaryReadback({clip:before,afterClips:w.getProject().audioClips,bpm:plan.bpm,cursorSec:plan.cursorSec}):{verified:false,reason:'The project context changed after the split acknowledgement.'};this.lastSplit.status=this.lastSplit.readback.verified?'verified':'acknowledged-unverified';return receipt;
  }catch(error){if(this.lastSplit?.status==='pending'){this.lastSplit.status='uncertain';this.lastSplit.error=error.message;}throw error;}
 }
 trim(){
  this.idle();const w=this.w,current=onScreen(w,()=>this.resolve('trim'));
  return w.change('Trim',project=>{
   const clip=w.clipIn(project,current.clip),delta=current.startBeat-clip.start;
   if(clip.patternId){clip.cloudRaw={...clip.cloudRaw,offsetMs:Number(clip.cloudRaw?.offsetMs??clip.cloudRaw?.offset_ms??0)+w.seconds(delta)*1000};if(Number(clip.cloudRaw?.windowMs??clip.cloudRaw?.window_ms)>0)clip.cloudRaw={...clip.cloudRaw,windowMs:w.seconds(current.endBeat-current.startBeat)*1000};}
   else if(delta)clip.offset+=delta;
   clip.start=current.startBeat;clip.length=current.endBeat-current.startBeat;
  });
 }
}
