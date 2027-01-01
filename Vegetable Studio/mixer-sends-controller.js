/** Mixer sends: one undoable write per route toggle, level change or pre/post change. A change shows at once (`shown()`) and is
 * saved in its turn, however fast the next one follows; a refused one goes back to what is saved.
 * Pure orchestration over injected pieces: `api` (StudioApiSends), the held live sends (`getSends` /
 * `applyOp`) and the project history journal (`history.context()` + `history.recordExternalStep`, the
 * journal every mixer edit uses). Every step's inverse is guarded: it refuses, and dispatches nothing, when
 * the send is no longer in the state that edit left.
 */
import {SEND_DEFAULT_LEVEL,findSend} from './mixer-sends.js';

const near=(a,b)=>typeof a==='number'&&typeof b==='number'&&Math.abs(a-b)<=1e-5;
const sameState=(a,b)=>a===null||b===null?a===b:near(a.level,b.level)&&a.preFader===b.preFader;
const stateOf=send=>send?{level:send.level,preFader:send.preFader}:null;
const nameOf=row=>row?.name||row?.id||'track';
function historyConflict(message){return Object.assign(new Error(message),{code:'studio_send_history_conflict',dispatched:false,historyNotApplied:true,explicitRejection:true});}

/** `turn()` waits for the edits made before and resolves to the place this one has in the Undo list; `presses()` counts presses of Undo and Redo. */
export function createSendsController({api,getSends,applyOp=()=>{},history=null,notify=()=>{},paint=()=>{},turn=async()=>null,presses=()=>0,settled=()=>{}}={}){
 if(!api||typeof getSends!=='function')throw new TypeError('The sends controller needs the sends API and the held sends.');
 const live=(laneId,busId)=>findSend(getSends(),laneId,busId);
 const accept=op=>{applyOp(op);try{notify(op);}catch{}};
 const wanted=new Map(),waiting=[];let line=Promise.resolve();
 const keyOf=(laneId,busId)=>`${laneId}\u0000${busId}`;
 /** The state on screen: what was asked for last, else what is saved. */
 const seen=(laneId,busId)=>{const key=keyOf(laneId,busId);return wanted.has(key)?wanted.get(key).state:stateOf(live(laneId,busId));};
 const record=(label,detail,undo,redo,place)=>{
  if(!history||typeof history.recordExternalStep!=='function')return false;
  try{return history.recordExternalStep({kind:'mixer',label,scope:history.context?.(),detail,undo,redo,...place?{place}:{}});}catch{return false;}
 };
 /** Write `state` ({level,preFader} or null = no send) and hold the engine's answer. */
 const write=async(laneId,busId,state)=>{
  if(state===null){await api.remove({laneId,busId});accept({type:'remove',laneId,busId});return null;}
  const{send}=await api.put({laneId,busId,level:state.level,preFader:state.preFader});accept({type:'put',send});return stateOf(send);
 };
 /** One undo step: from `before` to `after`. */
 const save=async({laneId,busId,after,label,control},place)=>{
  const before=stateOf(live(laneId,busId));
  if(sameState(before,after))return{action:'unchanged',laneId,busId};
  // Its level was turned before the send itself was refused (or somebody else removed it).
  if(!before&&control!=='send')throw historyConflict('This send is gone, so its level was not changed.');
  const written=await write(laneId,busId,after);
  const step=(from,to,verb)=>async()=>{if(!sameState(stateOf(live(laneId,busId)),from))throw historyConflict(`This send changed after that edit. ${verb} will not overwrite it.`);await write(laneId,busId,to);return{status:'confirmed'};};
  record(label,{laneId,busId,control,before,after:written},step(written,before,'Undo'),step(before,written,'Redo'),place);
  return{action:written===null?'removed':before===null?'added':'changed',laneId,busId,state:written};
 };
 const change=edit=>{
  const{laneId,busId,before,after}=edit,key=keyOf(laneId,busId);if(sameState(before,after))return Promise.resolve({action:'unchanged',laneId,busId});
  const mark={state:after},job={press:presses()};wanted.set(key,mark);waiting.push(job);paint();
  const ready=Promise.resolve(turn()),task=line.then(()=>ready).then(place=>save(edit,place)).finally(()=>{waiting.splice(waiting.indexOf(job),1);if(wanted.get(key)===mark)wanted.delete(key);paint();settled();});
  ready.catch(()=>{});line=task.catch(()=>{});return task;
 };
 const ids=({source,destination})=>({laneId:source.id,busId:destination.id,names:`${nameOf(source)} → ${nameOf(destination)}`});
 return{
  get busy(){return waiting.length>0;},
  /** Is a change made before this press of Undo still being saved? */
  busyBefore:press=>press?waiting.some(job=>job.press<press):waiting.length>0,
  /** The sends as they are on screen. */
  shown(){
   if(!wanted.size)return getSends();const rows=getSends().filter(send=>!wanted.has(keyOf(send.laneId,send.busId)));
   for(const[key,{state}]of wanted)if(state){const[laneId,busId]=key.split('\u0000');rows.push({laneId,busId,...state});}return rows;
  },
  /** FL route arrow: add the send source -> destination (level 100%, post-fader), or remove it. */
  toggle(packet){
   const{laneId,busId,names}=ids(packet),before=seen(laneId,busId);
   return before?change({laneId,busId,before,after:null,label:`Remove send ${names}`,control:'send'}):change({laneId,busId,before:null,after:{level:SEND_DEFAULT_LEVEL,preFader:false},label:`Route ${names}`,control:'send'});
  },
  /** FL send knob: one confirmed level write for the whole gesture. */
  setLevel(packet){
   const{laneId,busId,names}=ids(packet),before=seen(laneId,busId);
   if(!before)return Promise.reject(historyConflict('This send is gone. Reload the mixer.'));
   return change({laneId,busId,before,after:{...before,level:packet.level},label:`Send level ${names}`,control:'send-level'});
  },
  /** Pre-/post-fader tap. */
  setPreFader(packet){
   const{laneId,busId,names}=ids(packet),before=seen(laneId,busId);
   if(!before)return Promise.reject(historyConflict('This send is gone. Reload the mixer.'));
   return change({laneId,busId,before,after:{...before,preFader:packet.preFader===true},label:`Send ${packet.preFader===true?'pre':'post'}-fader ${names}`,control:'send-tap'});
  },
 };
}
