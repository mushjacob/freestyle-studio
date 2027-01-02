/** A tempo typed while something is being saved (another tempo, a note, a fader) waits its turn. The newest value counts, it is shown from the
 * moment it is typed, and it goes nowhere when another project is opened meanwhile. Between Undo presses it keeps its place: a press takes back
 * what was typed before it, never what was typed after.
 * `busy()`: a save is running. `settled()`: resolves when one may have finished. `commit(value)`: saves it, at the latest after `limitMs`.
 * `presses()` and `pressesDone()`: how many Undo and Redo presses there were, and how many of them have run. */
export const TEMPO_TURN_LIMIT_MS=20000;
export function createTempoTurn({busy,settled,commit,scope=()=>null,repeating=()=>false,presses=()=>0,pressesDone=()=>Infinity,now=()=>Date.now(),limitMs=TEMPO_TURN_LIMIT_MS}){
 const turns=[];let running=null;
 async function run(){
  try{
   while(turns.length){
    const turn=turns[0],started=now();
    while((busy()||pressesDone()<turn.press)&&scope()===turn.at&&(now()-started<limitMs||repeating()))await settled();
    turns.shift();if(scope()===turn.at)await commit(turn.value);
   }
  }finally{running=null;}
 }
 return{
  get value(){return turns.at(-1)?.value??null;},get waiting(){return turns.length>0;},
  /** A tempo typed before this press is still waiting. */
  before(press){return turns.some(turn=>turn.press<press);},
  ask(value){
   const last=turns.at(-1),press=presses(),at=scope();if(last&&last.press===press&&last.at===at)last.value=value;else turns.push({value,press,at});
   return running??=Promise.resolve().then(run);
  }
 };
}
