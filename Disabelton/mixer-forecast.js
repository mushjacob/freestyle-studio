/** Several quick presses of Undo and Redo: every press shows its mixer values at once, and the steps are saved one after another.
 * While later presses wait, an earlier step that is being saved shows nothing: its value is one in between.
 *  keyOf(change)   names one control of one strip
 *  show(changes)   puts values on the strips, over the saved ones
 *  clear(changes)  takes them off again: the saved values show
 *  scope()         names the open project: another one ends what waits */
export function createMixerForecast({keyOf,show,clear,scope=()=>null}){
 const waiting=new Map();let opened,number=0;
 const here=()=>{const now=scope();if(now===opened)return;opened=now;number++;const gone=[...waiting.values()].map(rows=>rows.at(-1).change);waiting.clear();if(gone.length)clear(gone);};
 const add=(changes,{running=false}={})=>{
  here();const mine=(changes||[]).filter(change=>change?.target&&change.value!==undefined).map(change=>({key:keyOf(change),change}));
  const first=running?mine.filter(row=>!waiting.has(row.key)):mine;for(const row of mine){const rows=waiting.get(row.key)||[];waiting.set(row.key,running?[row,...rows]:[...rows,row]);}if(first.length)show(first.map(row=>row.change));
  return()=>{
   const again=[],free=[];
   for(const row of mine.splice(0)){const rows=waiting.get(row.key);if(!rows?.includes(row))continue;const left=rows.filter(item=>item!==row);
    if(left.length){waiting.set(row.key,left);if(rows.at(-1)===row)again.push(left.at(-1).change);}else{waiting.delete(row.key);free.push(row.change);}}
   if(again.length)show(again);if(free.length)clear(free);
  };
 };
 return{
  /** A press of one step. Returns what ends it: then the newest press that still waits shows, or what is saved.
   * `running`: it is being saved already, so every press that waits came after it. */add,
  /** A press that is not saved yet decides what this control shows. */
  covers:key=>{here();return waiting.has(key);},
  /** The value this control ends on, or undefined. */
  value:key=>{here();return waiting.get(key)?.at(-1).change.value;},
  /** An Undo step for the history. `apply(direction)` saves it, `values(direction)` are the changes it makes, `hear()` lets the engine play what the
   * strip shows: at the press, and again when it did not come to it. */
  step({apply,values,hear=()=>{}}){
   const presses=[],heard=()=>{try{hear();}catch{}};
   // A press before the last change was saved has no preview: it must not end the one of the press after it.
   const run=direction=>async()=>{here();while(presses[0]&&presses[0].number!==number)presses.shift();const press=presses[0]?.direction===direction?presses.shift():null;try{const result=await apply(direction);press?.end();return result;}catch(error){if(press){press.end();heard();}throw error;}};
   return{undo:run('undo'),redo:run('redo'),previewUi:(direction,{running=false}={})=>{
    const end=add(values(direction),{running}),press={direction,number,end};presses.push(press);heard();
    return()=>{const at=presses.indexOf(press);if(at<0)return;presses.splice(at,1);end();heard();};
   }};
  }
 };
}
