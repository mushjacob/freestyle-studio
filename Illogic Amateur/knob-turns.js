/** Settings of plug-ins that Freestyle is still saving. The knob shows its new value from the start; Undo and Redo show theirs at
 * once and are carried out when the save is done. A knob turned after an Undo waits for that Undo.
 * presses()  number of Undo and Redo presses so far
 * clock()    number of the newest change
 * place()    takes the turn's place in the Undo list, however long the save takes
 * free()     no Undo or Redo is being carried out
 * scope()    the project a step belongs to */
const differs=({before,value})=>Number.isFinite(before)&&Math.abs(before-value)>1e-9;
/** What a turn, or an Undo of it, shows: before anything Freestyle says, and before a saved step unless that one was pressed later. */
export const turnedValue=(controller,index)=>{const turn=controller?.turnedValues?.get(index);return turn&&!(controller.turnHolds?.get(index)?.at>turn.at)?turn.value:undefined;};
/** Small steps of the wheel or an arrow key are one turn: `finish` is called once, when the hand has rested for `ms`. */
const resting=new Set();
export function restingTurn(finish,ms){
 let timer=null;const stop=()=>{clearTimeout(timer);timer=null;resting.delete(end);},end=()=>{if(timer===null)return;stop();finish();};
 return{get waiting(){return timer!==null;},step(){clearTimeout(timer);timer=setTimeout(end,ms);resting.add(end);},end,stop};
}
/** Undo and Redo come after what was turned before them, also when the hand has not rested yet. */
export const finishTurns=()=>{for(const end of [...resting])end();};
export function createKnobTurns({presses=()=>0,clock=()=>0,place=()=>Promise.resolve(null),free=()=>true,scope=()=>undefined,settled=()=>{}}={}){
 const turns=[],undone=[],groups=new Map(),keys=new WeakMap(),groupOf=controller=>groups.get(keys.get(controller));/* not saved yet · on the screen: not saved yet, or a key press on it is still being carried out */const line=[];let waiting=0,tail=Promise.resolve(),order=0;const single=new WeakMap();
 const shownBy=controller=>{const group=groupOf(controller);if(group)return group;let one=single.get(controller);if(!one)single.set(controller,one={preview:controller.historyPreviewValues||=new Map(),holds:controller.turnHolds=new Map()});return one;};
 const release=turn=>{turn.pressed=0;const at=line.indexOf(turn);if(at>=0)line.splice(at,1);const back=undone.indexOf(turn);if(back>=0)undone.splice(back,1);turn.show(null);};
 /** A press on a turn: `again` when it was carried out, or could not be. */
 const press=turn=>{turn.pressed++;let over=false;return{get refused(){return turn.refused;},get at(){return turn.at;},set at(value){turn.at=value;},again(){if(over)return;over=true;if(--turn.pressed<=0&&turn.done)release(turn);}};};
 const knobs={
  get busy(){return turns.length>0;},
  /** Is a turn unfinished that was made before the Undo or Redo press number `press`? */
  busyBefore:press=>press?turns.some(turn=>turn.after<press):turns.length>0,
  /** show('value' | 'before' | null); without `step` nothing changed and Undo passes over it. */
  start({show=()=>{},step=true}={}){
   const placed=step?Promise.resolve(place()):Promise.resolve(null),turn={show,step,placed,after:presses(),at:clock(),hidden:false,refused:false,done:false,pressed:0};placed.catch(()=>{});if(step)undone.length=0;turns.push(turn);line.push(turn);show('value');return turn;
  },
  /** Sends now, or in its turn after the Undo that is being carried out. */
  run(turn,send){
   if(!waiting&&free())return Promise.resolve().then(send);
   waiting++;let result;const before=tail;tail=before.then(()=>turn.placed).then(()=>{result=Promise.resolve().then(send);result.catch(()=>{});},error=>{result=Promise.reject(error);result.catch(()=>{});}).finally(()=>{waiting--;});return tail.then(()=>result);
  },
  /** Freestyle has it (`recorded`: with its Undo step) or refused it. */
  end(turn,recorded=true){turn.refused=!recorded;turn.done=true;const at=turns.indexOf(turn);if(at>=0)turns.splice(at,1);if(!recorded||!turn.pressed)release(turn);settled();},
  /** Undo: takes back the newest turn on the screen when nothing newer was done (`last`: number of the newest change). */
  hideLast(last=null){const turn=line.filter(item=>item.step&&!item.hidden).at(-1);if(!turn||last!==null&&turn.at!==last)return false;turn.hidden=true;undone.push(turn);turn.show('before');return press(turn);},
  /** Redo: brings back the turn that was taken back last. The caller numbers it anew (`at`). */
  redoLast(){const turn=undone.pop();if(!turn)return false;turn.hidden=false;line.splice(line.indexOf(turn),1);line.push(turn);turn.show('value');return press(turn);},
  /** A window, card or panel that shows the settings of the plug-in `key`. All of one plug-in show the same, and read again what
   * another one changed: also a window that was closed and opened anew while its last turn was being saved. Returns the way out. */
  view({key,controller,repaint=()=>{},refresh=()=>Promise.resolve()}){
   let group=groups.get(key);if(!group)groups.set(key,group={views:new Set(),turned:new Map(),preview:new Map(),holds:new Map()});const view={controller,repaint,refresh};
   group.views.add(view);keys.set(controller,key);controller.turnedValues=group.turned;controller.historyPreviewValues=group.preview;controller.turnHolds=group.holds;return()=>{group.views.delete(view);};
  },
  /** A value that Undo or Redo brought back is shown until Freestyle has it and it was read again. Of several in a row the newest is shown,
   * until the last of them is done. `values` [[index,value]]. Returns the way out. */
  hold(controller,values,at=++order){
   const {preview,holds}=shownBy(controller),mine=values.filter(([index])=>!(holds.get(index)?.at>at));let open=true;
   for(const [index,value]of mine){const hold=holds.get(index)||{count:0};hold.count++;hold.at=at;holds.set(index,hold);preview.set(index,value);}
   return()=>{if(!open)return;open=false;for(const [index]of mine){const hold=holds.get(index);if(hold&&--hold.count<=0){holds.delete(index);preview.delete(index);}}};
  },
  others:controller=>[...groupOf(controller)?.views||[]].filter(view=>view.controller!==controller),
  /** The others read their values again; `own` reads those of the controller itself. */
  reread:(controller,own=null)=>Promise.allSettled([own?.(),...knobs.others(controller).map(view=>view.refresh())]),
  /** The plug-in window as a saved step sees it: it paints all of them. */
  dialog:dialog=>({controller:dialog.controller,isOpen:()=>dialog.isOpen(),refreshGui:()=>dialog.refreshGui?.(),repaint(){dialog.repaint();for(const view of knobs.others(dialog.controller))view.repaint();}}),
  /** The whole of it for the settings of one plug-in: `changes` [{index,before,value}] are one Undo step.
   * send()                         saves them; false when Freestyle did not take the value
   * record({changes,place,scope})  adds the Undo step
   * ready()                        the settings have not been read yet: waits for them, and corrects `before`, which was only remembered */
  async save({controller,changes,repaint=()=>{},send,record=()=>true,ready=null}){
   const shown=controller.turnedValues||=new Map(),mark={},paint=()=>{repaint();for(const view of knobs.others(controller))view.repaint();},
    /* Done: what it showed stays until the other views have read it again, and covers an older step that is still being read. */
    drop=()=>{
     const last=changes.map(({index})=>[index,shown.get(index)]).filter(([,turn])=>turn?.mark===mark),outs=[];
     for(const [index,turn]of last){shown.delete(index);if(knobs.others(controller).length)outs.push(knobs.hold(controller,[[index,turn.value]],turn.at));else{const {preview,holds}=shownBy(controller),hold=holds.get(index);if(hold&&hold.at<turn.at){hold.at=turn.at;preview.set(index,turn.value);}}}
     paint();if(outs.length)knobs.reread(controller).then(()=>{for(const out of outs)out();paint();});
    },steps=changes.filter(differs),at=scope();let recorded=false;
   const turn=knobs.start({step:steps.length>0,show:key=>{if(key){for(const change of changes)shown.set(change.index,{value:change[key],mark,at:++order});paint();}else drop();}});
   try{
    const result=await knobs.run(turn,ready?async()=>{await ready();return send();}:send);
    if(turn.step&&result!==false){const placed=await turn.placed.then(place=>({place}),()=>null);if(placed)recorded=record({changes:steps,place:placed.place,scope:at})!==false;}
    return result;
   }finally{knobs.end(turn,recorded);}
  }
 };
 return knobs;
}
