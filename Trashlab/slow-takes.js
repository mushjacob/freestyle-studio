/** A take is in the project about two seconds after Stop, and until then the Undo list is kept for it. When Freestyle needs longer,
 * nothing else may wait for that: after TAKE_HOLDS_MS other edits and Undo go on, and the take gets its step when it is saved, at the
 * place it has in time.
 * Undo pressed before that, with nothing done after the take: its clip goes away at once, and the take is undone as soon as it is there.
 *  top()   what the Undo list ends with now (a list of values)
 *  undo()  one press of Undo */
export const TAKE_HOLDS_MS=4000;
const same=(a,b)=>a?.length===b?.length&&a.every((value,at)=>value===b[at]);
export function createSlowTakes({top,undo,holdMs=TAKE_HOLDS_MS,later=(run,ms)=>setTimeout(run,ms),cancel=timer=>clearTimeout(timer)}){
 const waiting=[],end=item=>{if(!item)return;item.over=true;cancel(item.timer);const at=waiting.indexOf(item);if(at>=0)waiting.splice(at,1);};
 return{
  get any(){return waiting.length>0;},
  /** `own`: the take's RecordingTakeHistory, opened at Stop. `hide()` takes its live clip off the screen. */
  watch(own,hide=()=>{}){const item={own,hide,undone:false,over:false};item.timer=later(()=>{if(item.over||!own?.release?.())return;item.at=top();waiting.push(item);},holdMs);return item;},
  /** True when this press is about a take that is still being saved. */
  press(direction){
   const back=direction==='redo',item=back?waiting.find(entry=>entry.undone):waiting.findLast(entry=>!entry.undone);if(!item||!same(item.at,top()))return false;
   item.undone=!back;if(!back)item.hide();return true;
  },
  /** The take's clip is in the project. */
  async land(item,clipId){const done=await item.own.commit(clipId,{newest:()=>item.undone}),undone=item.undone;end(item);if(undone&&done?.undoable)undo();return done;},
  /** It never came, or was refused. */
  drop:end
 };
}
