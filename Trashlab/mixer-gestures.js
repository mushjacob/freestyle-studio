/** Mixer changes show and sound at once. They are saved in the order of everything else that was done, so that Undo takes back the
 * last thing first.
 *  act(run,options)     the queue of held edits (`HeldEdits.act`)
 *  keyOf(change)        names one control of one strip
 *  show(changes)        puts values on the strips, over the saved ones
 *  clear(changes)       takes them off again: the saved values show
 *  ahead(changes)       shows the values an Undo or Redo leads to, before it is saved; returns what ends it
 *  ready()              settles when another step may enter the Undo list
 *  presses()            how many times Undo and Redo were pressed so far
 *  recorded()           a step that `recording` was told of is in the Undo list now */
export function createMixerGestures({act,keyOf,show,clear,ahead=null,ready=async()=>{},presses=()=>0,recorded=()=>{}}){
 const newest=new Map(),coming=new Set(),reach=gesture=>Math.max(gesture.at,...gesture.awaits.map(reach));
 ahead||=changes=>{show(changes);return()=>clear(changes.filter(change=>!newest.has(keyOf(change))));};
 return{
  /** A value set by hand is still on its way: nothing older may be shown over it. */
  waiting:key=>{const gesture=newest.get(key);return !!gesture&&!gesture.undone;},
  /** The Undo step of a replaced change is not in the list before the newer value is saved. An Undo pressed after both waits for `step`;
   * one pressed before the newer value (`until`) does not, because that value is saved after it. */
  recording(step,until){const item={until};coming.add(item);const over=()=>{coming.delete(item);recorded();};step.then(over,over);},
  get busy(){return coming.size>0;},
  /** Is a step on its way that belongs before this press? */
  busyBefore:press=>press?[...coming].some(item=>item.until()<press):coming.size>0,
  /** `before`: the same controls with the values from before. `run({replaced,behind,later,until})` saves. `replaced`: a newer value of these controls
   * follows, which is saved instead (only the Undo step is needed, once `later` resolves: a refused one leaves none). `behind`: an earlier value was not saved yet. */
  save(changes,before,run,{label='mixer'}={}){
   const gesture={undone:false,later:null,refused:false,at:presses(),awaits:[]},keys=changes.map(keyOf),behind=keys.some(key=>newest.has(key)),own=()=>changes.filter(change=>newest.get(keyOf(change))===gesture);
   for(const key of keys)newest.set(key,gesture);show(changes);
   const end=keep=>{const mine=own();for(const change of mine)newest.delete(keyOf(change));if(!keep&&mine.length)clear(mine);};
   // Undo before it was saved: the old values show until the Undo itself is done.
   const hide=()=>{gesture.undone=true;return ahead(before);},again=()=>ahead(changes);
   const saved=act(async()=>{await ready();const replaced=!gesture.undone&&!own().length;if(replaced){gesture.awaits=keys.map(key=>newest.get(key)).filter(Boolean);gesture.later=Promise.all(gesture.awaits.map(next=>next.outcome));}return run({replaced,behind,later:gesture.later,until:()=>reach(gesture)});},{label,hide,again,refused:()=>gesture.refused}).then(result=>{end(gesture.undone);return result;},error=>{end(false);throw error;});
   gesture.outcome=saved.then(()=>gesture.later);gesture.outcome.catch(()=>{gesture.refused=true;});return saved;
  }
 };
}
