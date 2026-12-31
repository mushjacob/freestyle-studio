/** A take is in the project about two seconds after Stop, and until then the Undo list is kept for it. When Freestyle needs longer,
 * nothing else may wait for that: after TAKE_HOLDS_MS other edits and Undo go on, and the take gets its step when it is saved, at the
 * place it has in time.
 * Undo pressed before that, with nothing done after the take: its clip goes away at once, and the take is removed as soon as it is
 * there. What was done after that press stays.
 *  top()   what the Undo list ends with now: [its newest entry, how many steps are done] */
export const TAKE_HOLDS_MS=4000;
const same=(a,b)=>a?.length===b?.length&&a.every((value,at)=>value===b[at]);
export function createSlowTakes({top,holdMs=TAKE_HOLDS_MS,later=(run,ms)=>setTimeout(run,ms),cancel=timer=>clearTimeout(timer)}){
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
  /** The take's clip is in the project. An undone take leaves the list here: from now on Redo is an ordinary step. */
  async land(item,clipId){
   const taken=()=>{if(!item.undone)return false;end(item);return true;};
   const done=await item.own.commit(clipId,{undone:taken,redoable:()=>!(top()[1]>item.at[1])});end(item);return done;
  },
  /** It never came, or was refused. True: it had been undone, and may still come. */
  drop(item){end(item);return item?.undone===true;}
 };
}
/** What there is to say about a take that was undone before it was saved, else null. It went away by itself: nothing. `never`: drop()
 * said so; `undo`: what land() answered. */
export function undoneTakeNotice(undo,never){
 if(never)return'Freestyle had not saved the take yet when you undid it. If it still appears, delete it on its track.';
 return undo?.undone&&!undo.undoable?`The take you undid could not be removed and is still on its track (${undo.reason}). Delete it there.`:null;
}
