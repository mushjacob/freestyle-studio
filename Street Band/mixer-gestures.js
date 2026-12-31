/** Mixer changes show and sound at once. They are saved in the order of everything else that was done, so that Undo takes back the
 * last thing first.
 *  act(run,options)     the queue of held edits (`HeldEdits.act`)
 *  keyOf(change)        names one control of one strip
 *  show(changes)        puts values on the strips, over the saved ones
 *  clear(changes)       takes them off again: the saved values show
 *  ready()              settles when another step may enter the Undo list */
export function createMixerGestures({act,keyOf,show,clear,ready=async()=>{}}){
 const newest=new Map();
 return{
  /** A value set by hand is still on its way: nothing older may be shown over it. */
  waiting:key=>{const gesture=newest.get(key);return !!gesture&&!gesture.undone;},
  /** `before`: the same controls with the values from before. `run({replaced,behind,later})` saves. `replaced`: a newer value of these controls
   * follows, which is saved instead (only the Undo step is needed, once `later` resolves: a refused one leaves none). `behind`: an earlier value was not saved yet. */
  save(changes,before,run,{label='mixer'}={}){
   const gesture={undone:false,later:null,refused:false},keys=changes.map(keyOf),behind=keys.some(key=>newest.has(key)),own=()=>changes.filter(change=>newest.get(keyOf(change))===gesture);
   for(const key of keys)newest.set(key,gesture);show(changes);
   const end=keep=>{const mine=own();for(const change of mine)newest.delete(keyOf(change));if(!keep&&mine.length)clear(mine);};
   // Undo before it was saved: the old values show until the Undo itself is done.
   const hide=()=>{const mine=own();gesture.undone=true;if(mine.length)show(before.filter(change=>mine.some(item=>keyOf(item)===keyOf(change))));return()=>clear(mine.filter(change=>!newest.has(keyOf(change))));};
   const saved=act(async()=>{await ready();const replaced=!gesture.undone&&!own().length;if(replaced)gesture.later=Promise.all(keys.map(key=>newest.get(key)?.outcome));return run({replaced,behind,later:gesture.later});},{label,hide,refused:()=>gesture.refused}).then(result=>{end(gesture.undone);return result;},error=>{end(false);throw error;});
   gesture.outcome=saved.then(()=>gesture.later);gesture.outcome.catch(()=>{gesture.refused=true;});return saved;
  }
 };
}
