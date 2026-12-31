/** Per-slot wet/dry mix knob (FL parity X04): the small Mix control on each mixer effect slot.
 * Pure view state + markup + a small binder. Every write goes through the mixer's own
 * effect-slot path (onCommit -> MixerToolsController.slotMix, undoable), never straight to the engine.
 * Engine values are 0..1 (default 1 = fully wet); FL shows 0..100 %.
 */
import {attachRelativeDrag} from './mixer-eq-section.js';
const finite=value=>typeof value==='number'&&Number.isFinite(value);
const clamp=value=>Math.max(0,Math.min(1,value));
const plain=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
export const SLOT_MIX_UNSUPPORTED='The audio engine needs an update for the slot mix knob.';
export const slotMixPercent=value=>finite(value)?Math.round(clamp(value)*100):null;
export const percentToSlotMix=percent=>finite(percent)?clamp(Math.round(percent)/100):null;
export const slotMixText=value=>{const percent=slotMixPercent(value);return percent===null?'Mix unknown':`Mix ${percent}%`;};
/** Whether the engine reports per-slot mix (features.slot_mix of the live mix); null while the live mix was not read yet. */
export const slotMixSupported=liveMix=>liveMix?liveMix.features?.slot_mix===true:null;
/** One slot's knob state. `feature` = engine capability (null: not known yet, the knob is there). Never off while something is
 * saved. A mix that was not read yet shows Freestyle's default, fully wet. */
export function slotMixState(plugin,{feature=null,ready=true}={}){
 const known=finite(plugin?.mix)&&plugin.mix>=0&&plugin.mix<=1,value=known?plugin.mix:1;
 return{supported:feature!==false,known,value,enabled:feature!==false&&ready,reason:feature===false?SLOT_MIX_UNSUPPORTED:null,percent:slotMixPercent(value)};
}
export function slotMixMarkup(index,state,esc=plain){
 const title=state.enabled?`${slotMixText(state.value)} · double-click to reset`:state.reason||'Unavailable';
 return `<input type="range" class="slot-mix-knob" min="0" max="100" step="1" value="${state.percent??100}" data-slot-mix="${esc(index)}" aria-label="Slot ${esc(index+1)} mix" aria-valuetext="${esc(slotMixText(state.value))}" title="${esc(title)}" ${state.enabled?'':'disabled'}>`;
}
/** Wire the knobs inside `host`. `getPlugin(index)` returns the CURRENT slot at gesture time and
 * `onCommit({index,plugin,before,value})` performs the undoable write (it may return a promise).
 * While dragging, `onLive({index,plugin,value})` streams the value (persist:false) at most once per animation
 * frame and never overlaps itself; on release `onCommit` persists and records the one undo step at once. `after` is the live
 * write that is still on its way (or null): the saving one must arrive after it. `raf` is injectable for tests. */
export function bindSlotMix(host,{getPlugin,getState,onLive=null,onCommit,onError=()=>{},raf=globalThis.requestAnimationFrame?.bind(globalThis)||(fn=>setTimeout(fn,16)),caf=globalThis.cancelAnimationFrame?.bind(globalThis)||clearTimeout}={}){
 if(!host||typeof getPlugin!=='function'||typeof getState!=='function'||typeof onCommit!=='function')return false;
 for(const knob of host.querySelectorAll?.('[data-slot-mix]')||[]){
  const index=Number(knob.dataset.slotMix);
  let frame=null,pending=null,inflight=null;
  const current=()=>{const plugin=getPlugin(index),state=plugin?getState(plugin):null;return plugin&&state?.enabled?{plugin,state}:null;};
  const flush=()=>{
   frame=null;if(pending===null||inflight||typeof onLive!=='function')return;
   const found=current();const value=pending;pending=null;if(!found)return;
   try{const result=onLive({index,plugin:found.plugin,value});inflight=Promise.resolve(result).catch(()=>{}).then(()=>{inflight=null;if(pending!==null&&frame===null)frame=raf(flush);});}catch{inflight=null;}
  };
  const fire=async value=>{
   if(frame!==null){caf(frame);frame=null;}pending=null;
   const found=current();if(!found)return;
   const before=found.state.value,after=inflight;if(value===null||Math.abs(before-value)<1e-6){
    // Dragged away and back: the engine heard the stream, so put the saved value back.
    if(value!==null&&typeof onLive==='function'&&streamed)try{await onLive({index,plugin:found.plugin,value:before});}catch{}
    streamed=false;return;
   }
   streamed=false;
   try{await onCommit({index,plugin:found.plugin,before,value,after});}catch(error){onError(error);}
  };
  let streamed=false;
  // --mix (0..1) turns the drawn knob pointer (styles only; the value stays the input's).
  const turn=()=>knob.style?.setProperty?.('--mix',String(Math.min(1,Math.max(0,Number(knob.value)/100))));turn();
  const moved=()=>{turn();const value=percentToSlotMix(Number(knob.value));knob.setAttribute('aria-valuetext',slotMixText(value));knob.title=`${slotMixText(value)} · double-click to reset`;if(value!==null&&typeof onLive==='function'){pending=value;streamed=true;if(frame===null&&!inflight)frame=raf(flush);}},commit=()=>fire(percentToSlotMix(Number(knob.value)));
  knob.addEventListener('input',moved);knob.addEventListener('change',commit);
  // A knob: dragged up and down from where it stands (Shift: finer); a press alone never moves it.
  attachRelativeDrag(knob,{onPreview:moved,onCommit:commit});
  knob.addEventListener('dblclick',event=>{event.preventDefault();knob.value='100';turn();fire(1);});
  knob.addEventListener('contextmenu',event=>{if(knob.disabled)return;event.preventDefault();knob.value='100';turn();fire(1);});
  knob.addEventListener('click',event=>event.stopPropagation());
 }
 return true;
}
