/** Strip stereo tools (FL parity X08): every insert's Stereo separation knob,
 * Phase invert and Swap L-R buttons. Pure view state + markup + a small binder; every
 * write goes through the mixer's own control path (onChange), never straight to the engine.
 */
const finite=value=>typeof value==='number'&&Number.isFinite(value);
const clamp=value=>Math.max(-1,Math.min(1,value));
/** Engine -1..1 <-> FL's -100..+100 %. */
export const separationPercent=value=>finite(value)?Math.round(clamp(value)*100):null;
export const percentToSeparation=percent=>finite(percent)?clamp(Math.round(percent)/100):null;
export const separationText=value=>{const percent=separationPercent(value);return percent===null?'Unknown':percent===0?'0%':`${percent>0?'+':''}${percent}%`;};
export const STEREO_LABELS=Object.freeze({separation:'Stereo separation',polarity:'Phase invert',swap:'Swap L-R'});

function control(row,key){
 const state=row?.values?.[key],gate=row?.controls?.[key],known=state?.known===true&&(key==='separation'?finite(state.value)&&state.value>=-1&&state.value<=1:typeof state.value==='boolean');
 return{known,value:known?state.value:null,enabled:gate?.enabled===true&&known,reason:gate?.reason??(known?null:'Read the live mix before editing.')};
}
/** What the properties section shows for one mixer row: null when the row can never have these tools. */
export function stereoToolsView(row){
 if(!row||!row.controls)return null;
 const master=row.kind==='bus'&&row.id==='master';if(master)return null;
 const view={key:row.key,separation:control(row,'separation'),polarity:control(row,'polarity'),swap:control(row,'swap')};
 const supported=['separation','polarity','swap'].some(key=>row.controls?.[key]?.supported===true);
 view.supported=supported;
 view.reason=supported?null:row.controls?.separation?.reason??'The audio engine needs an update for stereo tools.';
 return view;
}
/** FL's place for them: on every strip, between the pan knob and the fader. Phase invert (two arrows), Swap L-R (speaker)
 * and the small Stereo separation knob (drag up or down, Shift: fine, double-click or Alt+click: 0 %).
 * `getRow(key)` gives the CURRENT row at the moment of the press; `onChange({row,control,before,value})` writes. */
const GLYPHS={polarity:'<svg viewBox="0 0 10 11" aria-hidden="true" focusable="false"><path d="M5 0 9.4 4.6H.6zM5 11 .6 6.4h8.8z"/></svg>',swap:'<svg viewBox="0 0 13 11" aria-hidden="true" focusable="false"><path d="M0 3.4h1.9L5.4.4v10.2L1.9 7.6H0zM13 3.4h-1.9L7.6.4v10.2l3.5-3H13z"/></svg>'};
export const separationRotation=value=>finite(value)?Math.round(clamp(value)*135):0;
export function decorateStereoStrip(strip,row,{getRow,onChange,onMenu=null,onError=()=>{}}={}){
 if(!strip||!stereoToolsView(row)||typeof getRow!=='function'||typeof onChange!=='function')return null;
 const document=strip.ownerDocument,root=document.createElement('div'),key=row.key,name=row.name||row.id;root.className='strip-stereo';root.dataset.stripStereo=key;
 let drag=null;const current=()=>stereoToolsView(getRow(key)),fire=(control,before,value)=>{if(before===value)return;try{const done=onChange({row:getRow(key),control,before,value});done?.catch?.(error=>{onError(error);paint();});}catch(error){onError(error);}paint();};
 const buttons={};for(const control of ['polarity','swap']){
  const button=document.createElement('button');button.type='button';button.className=`strip-${control}`;button.innerHTML=GLYPHS[control];button.setAttribute('aria-label',`${name} ${STEREO_LABELS[control]}`);buttons[control]=button;root.append(button);
  button.addEventListener('pointerdown',event=>event.stopPropagation());
  button.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();const state=current()?.[control];if(state?.enabled)fire(control,state.value,!state.value);});
 }
 const knob=document.createElement('button');knob.type='button';knob.className='strip-separation';knob.setAttribute('role','slider');knob.setAttribute('aria-label',`${name} ${STEREO_LABELS.separation}`);knob.setAttribute('aria-valuemin','-100');knob.setAttribute('aria-valuemax','100');root.append(knob);
 const show=value=>{knob.style.setProperty('--rotation',`${separationRotation(value)}deg`);knob.setAttribute('aria-valuenow',String(separationPercent(value)??0));knob.setAttribute('aria-valuetext',separationText(value));knob.title=`${STEREO_LABELS.separation} · ${separationText(value)}`;};
 const end=commit=>{const gesture=drag;if(!gesture)return;drag=null;try{knob.releasePointerCapture?.(gesture.pointerId);}catch{}if(commit&&gesture.moved)fire('separation',gesture.before,percentToSeparation(Math.round(gesture.value*100)));else paint();};
 const reset=()=>{const state=current()?.separation;if(state?.enabled)fire('separation',state.value,0);};
 knob.addEventListener('pointerdown',event=>{event.stopPropagation();const state=current()?.separation;if(event.button!==0||!state?.enabled||drag)return;event.preventDefault();knob.focus?.({preventScroll:true});if(event.altKey){reset();return;}drag={pointerId:event.pointerId,y:event.clientY,before:state.value,value:state.value,moved:false};try{knob.setPointerCapture?.(event.pointerId);}catch{}});
 knob.addEventListener('pointermove',event=>{if(!drag||event.pointerId!==drag.pointerId)return;const step=drag.y-event.clientY;drag.y=event.clientY;if(!step)return;drag.moved=true;drag.value=clamp(drag.value+step*(event.shiftKey?.002:.01));show(drag.value);});
 knob.addEventListener('pointerup',event=>{event.stopPropagation();if(event.pointerId===drag?.pointerId)end(true);});
 for(const type of ['pointercancel','lostpointercapture'])knob.addEventListener(type,event=>{if(event.pointerId===drag?.pointerId)end(false);});
 knob.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();});
 knob.addEventListener('dblclick',event=>{event.preventDefault();event.stopPropagation();reset();});
 knob.addEventListener('keydown',event=>{const step={ArrowUp:.01,ArrowRight:.01,ArrowDown:-.01,ArrowLeft:-.01,PageUp:.1,PageDown:-.1}[event.key],state=current()?.separation;if(!state?.enabled||step===undefined&&event.key!=='Home')return;event.preventDefault();event.stopPropagation();fire('separation',state.value,event.key==='Home'?0:percentToSeparation(Math.round((state.value+step)*100)));});
 if(typeof onMenu==='function')knob.addEventListener('contextmenu',event=>{event.preventDefault();event.stopPropagation();onMenu(event,getRow(key));});
 /** The live values, without touching a knob that is being turned. */
 function paint(){
  const view=current();root.classList.toggle('unavailable',!view?.supported);if(!view)return;
  for(const control of ['polarity','swap']){const state=view[control],button=buttons[control];button.classList.toggle('on',state.value===true);button.setAttribute('aria-pressed',state.known?String(state.value):'mixed');button.title=state.enabled?`${STEREO_LABELS[control]} · ${state.value?'on':'off'}`:`${STEREO_LABELS[control]} · ${state.reason||'Unavailable'}`;button.setAttribute('aria-disabled',String(!state.enabled));}
  if(!drag){show(view.separation.value);if(!view.separation.enabled)knob.title=`${STEREO_LABELS.separation} · ${view.separation.reason||'Unavailable'}`;}knob.setAttribute('aria-disabled',String(!view.separation.enabled));
 }
 root._paint=paint;strip.append(root);paint();return root;
}
export const paintStereoStrips=host=>{for(const root of host?.querySelectorAll?.('[data-strip-stereo]')||[])root._paint?.();};
