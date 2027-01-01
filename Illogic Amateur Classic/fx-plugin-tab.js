/** Puts the window of one of Freestyle's own effects (fx-window.js) into the plug-in window, in place of the list of sliders.
 * The list stays behind the gear. Values, sending and Undo belong to the plug-in window; this only connects them. */
import {hasFace,typeOf,slug} from './fx-faces.js';
import {mountEffectFace} from './fx-window.js';
import {turnedValue} from './knob-turns.js';
import {settingsOf} from './native-settings.js';
const LIVE_EVERY_MS=160;
/** The settings of each kind of effect, and what each effect was set to the last time it was open: the next window is complete before
 * Freestyle has answered. One that was never open shows what a new one is set to. */
const seen=new Map(),setTo=new Map();
const remembered=(type,id)=>(seen.get(type)||settingsOf(type)).map(item=>{const value=setTo.get(id)?.get(item.index)??(Number.isFinite(item.reset)?item.reset:item.control.value);return{...item,control:{...item.control,value}};});
/** Freestyle has no names yet for the choices of some settings; ours stand in for them. */
const named=(type,id)=>settingsOf(type).find(item=>item.id===id)?.choices??null;
export const faceItems=(controller,type)=>controller.parameters.map(parameter=>{const control=controller.parameterControl(parameter,{shown:true});return control&&{id:type==='tuun'?slug(parameter.name):parameter.id,index:parameter.index,name:parameter.name,control,choices:parameter.choices??named(type,parameter.id),reset:Number(control.form==='physical'?parameter.physicalDefault??NaN:parameter.default??NaN)};}).filter(Boolean);
/**
 * begin(index)         a control is taken: remember its value for Undo
 * write(changes)       [{index,value,early}] were let go: save them, one Undo step. `early`: Freestyle has not sent the settings yet;
 *                      `was` is the value shown until now, only remembered, and now() the number of the setting once they are here
 * quiet()              an Undo is being carried out: nothing is sent while the control moves, only when it is let go
 * menu(event,index)    right click
 * area()               the part of the page windows may cover
 */
export function mountPluginFaceTab({dialog,content,controller,plugin,begin,write,menu,quiet=()=>false,area=null,document:doc=globalThis.document,mount=mountEffectFace}){
 if(!hasFace(plugin))return null;const type=typeOf(plugin),tabs=content.querySelector('.plugin-window-tabs');if(!tabs)return null;
 const tab=doc.createElement('button');tab.type='button';tab.setAttribute('role','tab');tab.dataset.pluginTab='face';tab.textContent=plugin.name||'Effect';tabs.prepend(tab);
 const panel=doc.createElement('div');panel.className='plugin-face-panel';panel.setAttribute('role','tabpanel');tabs.after(panel);
 dialog.classList.add('fx-window');{const gui=tabs.querySelector?.('[data-plugin-tab=gui]');if(gui)gui.hidden=true;/* these effects have no other window */}dialog.style.width='fit-content';dialog.style.maxWidth='calc(100vw - 24px)';
 const timers=new Map(),loaded=()=>controller.parameters.length>0;
 const id=plugin.instance_id??plugin.instanceId??plugin.id??null,items=()=>{if(!loaded())return remembered(type,id);const now=faceItems(controller,type);seen.set(type,now);if(id)setTo.set(id,new Map(now.map(item=>[item.index,item.control.value])));return now;};
 const read=item=>turnedValue(controller,item.index)??controller.historyPreviewValues?.get(item.index)??controller.parameterWriteValue(item.index)??item.control.value;
 // No realtime channel for settings in real units: the newest value is saved every so often while the control moves.
 const live=(item,value)=>{
  if(!loaded())return;begin(item.index);if(quiet())return;if(controller.liveParameter(plugin,item.index,value)!=='unavailable')return;
  const waiting=timers.get(item.index);if(waiting){waiting.value=value;return;}const entry={value};timers.set(item.index,entry);entry.timer=setTimeout(()=>{timers.delete(item.index);Promise.resolve(controller.queueParameter(plugin,item.index,entry.value)).catch(()=>{});},LIVE_EVERY_MS);
 };
 const commit=changes=>{for(const {item}of changes){clearTimeout(timers.get(item.index)?.timer);timers.delete(item.index);}Promise.resolve(write(changes.map(({item,value})=>({index:item.index,value,...loaded()?{}:{early:{was:item.control.value,now:()=>faceItems(controller,type).find(other=>other.id===item.id)?.index}}})))).catch(()=>{});};
 const face=mount({host:panel,type,items,read,live,commit,menu:(event,item)=>{if(loaded())menu(event,item.index);}});
 // The whole window is in sight, wherever it opened: it moves, and on a very low screen its face gets a little smaller.
 let placed=false,at=null;const fit=()=>{const {defaultView:view}=doc,css=view?.getComputedStyle?.(dialog),left=parseFloat(css?.left),top=parseFloat(css?.top);if(!Number.isFinite(left)||!Number.isFinite(top)||at&&at!==dialog.style.left+dialog.style.top)return;
  const box=area?.(),{left:x,top:y,right,bottom}=box?.height>200?box:{left:0,top:0,right:view.innerWidth,bottom:view.innerHeight};panel.style.zoom='';dialog.style.left=`${x}px`;let {width,height}=dialog.getBoundingClientRect();
  if(height>bottom-y-4){panel.style.zoom=String(Math.max(.6,1-(height-(bottom-y-4))/panel.getBoundingClientRect().height));({width,height}=dialog.getBoundingClientRect());}
  dialog.style.left=`${Math.max(x,Math.min(left,right-width-12))}px`;dialog.style.top=`${Math.max(y,Math.min(top,bottom-height-4))}px`;at=dialog.style.left+dialog.style.top;};fit();
 return{tab,panel,face,paint(){face.paint();if(loaded()&&!placed){placed=true;fit();}},close(){for(const {timer}of timers.values())clearTimeout(timer);timers.clear();face.close();}};
}
