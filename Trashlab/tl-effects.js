/** Effect cards: the selected track's chain as a row of panels, every control in place.
 *
 * Each card is built from what the slot itself reports (listLanePluginParameters: id, unit, range, step), never from a
 * list of effects: several "gain at <Hz>" parameters become a graphic EQ, numbered bands with a threshold a multiband
 * compressor, an input gain with a ceiling a limiter, and so on. Everything else gets knobs. The drawing is this app's
 * own CSS and SVG. Sound and storage stay in Freestyle: a drag is heard while it moves, its release is one Undo step.
 */
import {eqCurvePath,eqDisplayFrequency,eqTypeLabel,EQ_BAND_TYPES,EQ_LIMITS} from './eq-editor.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
export const instanceOf=plugin=>plugin?.instance_id??plugin?.instanceId??plugin?.id??null;
const typeOf=plugin=>String(plugin?.type_id??plugin?.typeId??plugin?.type??'').toLowerCase();
/** Freestyle's own effects describe their controls in real units; other plug-ins bring their own window. */
export const isNativeEffect=plugin=>typeOf(plugin).startsWith('native-');
const isEq=plugin=>typeOf(plugin)==='native-eq';

// ── what a parameter is
export const logScaled=({min,max})=>min>0&&max/min>=40;
export function toPosition(control,value){const {min,max}=control,at=clamp(Number(value),min,max);return logScaled(control)?Math.log(at/min)/Math.log(max/min):(at-min)/(max-min);}
export function fromPosition(control,position){
 const {min,max}=control,at=clamp(position,0,1),raw=logScaled(control)?min*(max/min)**at:min+(max-min)*at,step=Number(control.step);
 if(!(step>0))return raw;return clamp(Number((min+Math.round((raw-min)/step)*step).toFixed(6)),min,max);
}
const words=text=>{const plain=String(text).replace(/_/g,' ').trim();return plain?plain[0].toUpperCase()+plain.slice(1):'';};
/** On/off and pick-one settings: whole steps, no unit, a short range. */
export const discrete=control=>control.form==='physical'&&!control.unit&&Number(control.step)===1&&control.max-control.min<=24;
export const isSwitch=control=>discrete(control)&&control.max-control.min===1;
export function shortValue(control,value){
 const unit=String(control.unit||''),number=Number(value);if(!Number.isFinite(number))return '';if(control.form!=='physical')return `${Math.round(number*100)}%`;
 if(/^hz$/i.test(unit))return number>=1000?`${Number((number/1000).toFixed(number>=10000?1:2))} kHz`:`${Number(number.toFixed(number<10?2:0))} Hz`;
 if(/^ms$/i.test(unit)&&number>=1000)return `${Number((number/1000).toFixed(2))} s`;
 if(/^db$/i.test(unit))return `${number>0?'+':''}${number.toFixed(1)} dB`;
 if(/^q$/i.test(unit))return String(Number(number.toFixed(2)));
 if(unit===':1')return `${Number(number.toFixed(1))} : 1`;if(unit==='%')return `${Math.round(number)} %`;if(unit==='deg')return `${Math.round(number)}°`;
 return `${Number(number.toFixed(2))}${unit?' '+unit:''}`;
}
const hz=value=>value>=1000?`${Number((value/1000).toFixed(1))}k`:String(value);

// ── which card a set of parameters makes
const KINDS=[// words in an effect's own name → look of the card, description
 [/graphic/,{skin:'pedal',hue:'taupe',about:'Boost or cut seven fixed frequency areas.'}],[/crush/,{skin:'pedal',hue:'black',about:'Lowers the sound’s resolution for a digital, broken-up tone.'}],
 [/drive/,{skin:'pedal',hue:'green',about:'Warm overdrive with a tone control.'}],[/satur|excit|amp\b|clip/,{skin:'pedal',hue:'amber',about:'Adds harmonics and brightness.'}],
 [/distort|fuzz/,{skin:'pedal',hue:'red',about:'Adds harmonics and grit.'}],[/chorus|flang/,{skin:'pedal',hue:'sky',about:'Thickens the sound with slightly detuned copies.'}],
 [/phaser/,{skin:'pedal',hue:'orange',about:'Moving notches that sweep through the sound.'}],[/trem|pan\b|pump|vibrato/,{skin:'pedal',hue:'navy',about:'Moves the level up and down in a rhythm.'}],
 [/cab/,{skin:'pedal',hue:'coal',about:'The sound of a speaker cabinet and its microphone.'}],[/wah|envelope|filter/,{skin:'pedal',hue:'rust',about:'A filter that moves with time or with your playing.'}],
 [/vintage/,{skin:'pedal',hue:'slate',about:'Level control with the colour of older hardware.'}],[/reverb|room|hall/,{skin:'panel',hue:'cyan',about:'Places the sound in a space.'}],
 [/delay|echo/,{skin:'panel',hue:'cyan',about:'Repeats the sound after a set time.'}],[/limit/,{skin:'panel',hue:'cyan',about:'Stops peaks at a ceiling so the track can be louder.'}],
 [/comp|gate|dynam|transient/,{skin:'panel',hue:'cyan',about:'Evens out or shapes the level.'}],[/eq\b|equal/,{skin:'panel',hue:'cyan',about:'Boost or cut chosen frequencies.'}],
 [/pitch|harmon|shift|octav/,{skin:'panel',hue:'cyan',about:'Changes or stacks the pitch.'}],[/width|stereo/,{skin:'panel',hue:'cyan',about:'Makes the sound wider or narrower.'}]
];
export const effectKind=(name,type='')=>KINDS.find(([words])=>words.test(`${type.replace(/^native-/,'').replace(/-/g,' ')} ${name}`.toLowerCase()))?.[1]||{skin:'panel',hue:'cyan',about:'An effect on this track.'};
/** Group parameters ({id,name,control}) into the parts of a card. Every parameter lands in exactly one part or in `hidden`. */
export function effectLayout(items){
 const rest=[],hidden=[],faders=[],bands=new Map();
 for(const item of items){
  const fader=/^gain_(\d+)_db$/.exec(item.id),band=/^band_(\d+)_(\w+)$/.exec(item.id);
  if(/^order_/.test(item.id))hidden.push(item);else if(fader)faders.push({...item,hz:Number(fader[1])});
  else if(band){const index=Number(band[1]);if(!bands.has(index))bands.set(index,{index,fields:{}});bands.get(index).fields[band[2]]=item;}else rest.push(item);
 }
 if(faders.length<3)rest.push(...faders.splice(0));faders.sort((a,b)=>a.hz-b.hz);
 const list=[...bands.values()].sort((a,b)=>a.index-b.index),has=field=>list.length>1&&list.every(band=>band.fields[field]);
 let parts={faders:null,multiband:null,eq:null,limiter:null,comp:null,modules:null};
 if(faders.length)parts.faders=faders;
 if(has('threshold_db')){parts.multiband={bands:list,crossovers:rest.filter(item=>/^crossover_/.test(item.id)).sort((a,b)=>a.control.value-b.control.value)};}
 else if(has('frequency_hz')&&has('gain_db'))parts.eq={bands:list};
 else for(const band of list)rest.push(...Object.values(band.fields));
 const crossovers=new Set(parts.multiband?.crossovers||[]);let main=rest.filter(item=>!crossovers.has(item));
 // Several "<module>_enabled" switches: one slot holding a chain of small effects.
 const modules=main.filter(item=>/^[a-z0-9]+_enabled$/.test(item.id));
 if(modules.length>2){
  parts.modules=modules.map(item=>{const prefix=item.id.slice(0,-'enabled'.length);return{prefix,label:item.name.replace(/\s+on$/i,''),enabled:item,items:main.filter(other=>other!==item&&other.id.startsWith(prefix))};});
  const used=new Set(parts.modules.flatMap(module=>[module.enabled,...module.items]));main=main.filter(item=>!used.has(item));
 }
 const find=id=>main.find(item=>item.id===id),take=(...ids)=>{const got=Object.fromEntries(ids.map(id=>[id,find(id)]));if(Object.values(got).some(item=>!item))return null;return got;};
 const limiter=take('ceiling_db','gain_db');if(limiter){parts.limiter={input:limiter.gain_db,output:limiter.ceiling_db};main=main.filter(item=>item!==limiter.gain_db&&item!==limiter.ceiling_db);}
 const comp=take('threshold_db','ratio');if(comp)parts.comp={threshold:comp.threshold_db,ratio:comp.ratio,knee:find('knee_db')||null,makeup:find('makeup_db')||null};
 return{...parts,knobs:main.filter(item=>!discrete(item.control)),choices:main.filter(item=>discrete(item.control)),hidden};
}
/** Output level (dB) of a compressor for an input level: the curve on its card. */
export function compressorCurve(input,{threshold,ratio,knee=0,makeup=0}){
 const over=input-threshold,width=Math.max(0,knee),slope=1/Math.max(1,ratio);
 const out=2*over<=-width?input:2*Math.abs(over)<width?input+(slope-1)*(over+width/2)**2/(2*width):threshold+over*slope;return out+makeup;
}

const ICON={back:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 6.5 9 12l5.5 5.5"/></svg>',info:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8v.2"/></svg>',close:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17"/></svg>',plus:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',open:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 5h6v6M19 5l-8 8M17 14v5H5V7h5"/></svg>'};
/** A knob: ring and arc for the dark cards; three dots and a white cap with a soft peak for the pedals (tl-effects.css shows one). */
const KNOB='<svg viewBox="0 0 64 64" aria-hidden="true"><path class="tl-knob-track" d="M15.03 48.97A24 24 0 1 1 48.97 48.97" pathLength="100"/><path class="tl-knob-arc" d="M15.03 48.97A24 24 0 1 1 48.97 48.97" pathLength="100"/><g class="tl-knob-dots"><circle cx="32" cy="1.6" r="1.3"/><circle cx="58.6" cy="46.7" r="1.3"/><circle cx="5.4" cy="46.7" r="1.3"/></g><g class="tl-knob-cap"><path d="M32 9.5c1 0 2 .4 3 1.2C42 16 50.5 22 50.5 32a18.5 18.5 0 0 1-37 0C13.5 22 22 16 29 10.7c1-.8 2-1.2 3-1.2z"/><circle cx="32" cy="32" r="14.2"/></g></svg><i></i>';
/** Pointer drags in a card listen on the window: the drawer may repaint (and re-attach the card) in the middle of one. */
export function dragGesture(node,{start,move,end,cursor='ns-resize'}){
 for(const type of ['keydown','blur'])node.addEventListener(type,()=>node.removeAttribute('data-pointer'));
 node.addEventListener('pointerdown',event=>{
  if(event.button!==0||event.ctrlKey||node.getAttribute('aria-disabled')==='true')return;const context=start(event);if(context===false)return;event.preventDefault();event.stopPropagation();node.setAttribute('data-pointer','');node.focus?.({preventScroll:true});
  const view=node.ownerDocument.defaultView,root=node.ownerDocument.documentElement;let last={x:event.clientX,y:event.clientY},moved=false;root.style.setProperty('cursor',cursor);
  const onMove=next=>{if(next.pointerId!==event.pointerId)return;const dx=next.clientX-last.x,dy=next.clientY-last.y;if(!dx&&!dy)return;last={x:next.clientX,y:next.clientY};moved=true;move({dx,dy,event:next,context});};
  const done=next=>{if(next.pointerId!==undefined&&next.pointerId!==event.pointerId)return;for(const [type,fn]of listeners)view.removeEventListener(type,fn,true);root.style.removeProperty('cursor');end?.({moved,context,cancelled:next.type==='pointercancel'});};
  const listeners=[['pointermove',onMove],['pointerup',done],['pointercancel',done]];for(const [type,fn]of listeners)view.addEventListener(type,fn,true);
 });
}

/** One parameter of one card: its value now, its writes, its Undo step. */
class Parameter{
 constructor(card,item){this.card=card;this.index=item.index;this.id=item.id;this.name=item.name;this.views=new Set();this.before=null;this.shown=null;this.busy=0;}
 get row(){return this.card.controller?.parameters.find(row=>row.index===this.index)||null;}
 get control(){const row=this.row,control=row&&this.card.controller.parameterControl(row);if(control)this.last=control;return control||this.last;}
 get value(){return this.shown??this.card.controller?.parameterWriteValue?.(this.index)??this.control?.value;}
 get text(){const control=this.control,row=this.row,value=this.value;if(discrete(control)){const label=this.card.labels.get(`${this.id}:${value}`);if(label)return label;if(row&&Math.abs(control.value-value)<1e-9&&row.display)return words(row.display);return isSwitch(control)?(value>=.5?'On':'Off'):String(value);}return shortValue(control,value);}
 paint(){for(const view of this.views)view();}
 /** During a gesture: draw it, and let Freestyle hear it (at most one save in flight; the newest value wins). */
 preview(value){if(this.before===null)this.before=this.control?.value;this.shown=value;this.paint();this.card.editing.add(this);this.card.sendLive(this,value);}
 /** `group` collects this change so that one drag over two settings is one Undo step. */
 async commit(value=this.shown,group=null){
  const before=this.before??this.control?.value;this.before=null;if(!Number.isFinite(value)){this.shown=null;this.card.editing.delete(this);this.paint();return;}
  this.shown=value;this.paint();this.card.editing.add(this);const token=++this.busy;
  try{await this.card.save(this,before,value,group);}finally{if(token===this.busy&&this.before===null){this.shown=null;this.card.editing.delete(this);this.card.paint();}}
 }
 set(value){this.before??=this.control?.value;return this.commit(clamp(value,this.control.min,this.control.max));}
 get resetValue(){const row=this.row,control=this.control,value=control?.form==='physical'?row?.physicalDefault??row?.range?.rawDefault:row?.default;return Number.isFinite(Number(value))&&value!==null&&value!==undefined?Number(value):null;}
}

class EffectCard{
 constructor(panel,context){this.panel=panel;this.doc=panel.doc;Object.assign(this,context);this.labels=new Map();this.editing=new Set();this.parameters=new Map();this.collapsed=false;this.module=null;this.band=0;this.state='loading';this.element=this.doc.createElement('article');this.element.className='tl-fxc';this.element.dataset.instance=instanceOf(this.plugin)||'';this.kind=effectKind(this.plugin.name||'',typeOf(this.plugin));this.frame();}
 get busy(){return this.editing.size>0||!!this.eq?.drag;}
 update(context){Object.assign(this,context);this.paintHead();}
 frame(){
  const name=this.plugin.name||'Effect';this.element.dataset.skin=this.kind.skin;this.element.dataset.hue=this.kind.hue;this.element.setAttribute('aria-label',name);
  this.element.innerHTML=`<header class="tl-fxc-head"><button type="button" class="tl-fxc-collapse" aria-label="Collapse ${esc(name)}" title="Collapse">${ICON.back}</button><button type="button" class="tl-fxc-power" role="switch" aria-label="${esc(name)} on"></button><b class="tl-fxc-title" title="${esc(name)}">${esc(name)}</b><button type="button" class="tl-fxc-info" aria-label="About ${esc(name)}" title="About this effect">${ICON.info}</button><button type="button" class="tl-fxc-remove" aria-label="Remove ${esc(name)}" title="Remove">${ICON.close}</button></header><div class="tl-fxc-body"></div>`;
  this.body=this.element.querySelector('.tl-fxc-body');const on=(selector,run)=>this.element.querySelector(selector).addEventListener('click',event=>{event.stopPropagation();run(event);});
  on('.tl-fxc-collapse',()=>{this.collapsed=!this.collapsed;this.paintHead();});on('.tl-fxc-power',()=>this.panel.run(()=>this.panel.deps.bypass(this)));on('.tl-fxc-remove',()=>this.panel.run(()=>this.panel.deps.remove(this)));on('.tl-fxc-info',()=>this.toggleInfo());
  this.element.querySelector('.tl-fxc-head').addEventListener('contextmenu',event=>{event.preventDefault();event.stopPropagation();this.panel.deps.slotMenu?.(event,this);});
  this.element.addEventListener('click',()=>{if(this.collapsed){this.collapsed=false;this.paintHead();}});
  this.paintHead();this.message('Reading its controls…');
 }
 paintHead(){
  const power=this.element.querySelector('.tl-fxc-power'),on=this.plugin.bypassed!==true;power.setAttribute('aria-checked',String(on));power.title=on?'Turn off':'Turn on';power.disabled=!!this.chainBusy;this.element.querySelector('.tl-fxc-remove').disabled=!!this.chainBusy;
  this.element.classList.toggle('is-off',!on);this.element.classList.toggle('is-collapsed',this.collapsed);const collapse=this.element.querySelector('.tl-fxc-collapse');collapse.setAttribute('aria-expanded',String(!this.collapsed));collapse.title=this.collapsed?'Expand':'Collapse';
 }
 toggleInfo(){
  const open=this.element.querySelector('.tl-fxc-about');if(open)return open.remove();const about=this.doc.createElement('div');about.className='tl-fxc-about';about.innerHTML=`<p>${esc(this.kind.about)}</p><p>Drag a control up or down. Hold Shift for fine steps, double-click to reset, right-click for more.</p><button type="button">${ICON.open}<span>All parameters</span></button>`;
  about.querySelector('button').addEventListener('click',event=>{event.stopPropagation();about.remove();this.panel.run(()=>this.panel.deps.open(this));});this.element.append(about);
 }
 message(text,{retry=false}={}){this.body.innerHTML=`<p class="tl-fxc-note" role="status">${esc(text)}${retry?' <button type="button">Try again</button>':''}</p>`;if(retry)this.body.querySelector('button').addEventListener('click',()=>this.load());}
 // ── reading
 async load(){
  if(this.loading)return this.loading;const run=(async()=>{
   try{
    if(!isNativeEffect(this.plugin)){this.state='ready';this.renderPlugin();return;}
    if(isEq(this.plugin)&&this.row?.kind!=='lane'){this.state='ready';this.renderPlugin();return;}
    // Bound to the project and track of this moment, before any wait: a card left behind never reads for the next one.
    if(isEq(this.plugin))this.eq=this.panel.deps.eq(this);else this.controller=this.panel.deps.controller(this);
    await this.panel.deps.idle?.();if(this.gone)return;
    if(this.eq){await this.eq.load();if(this.gone)return;this.eq.addEventListener?.('change',()=>this.paintEq?.());this.state='ready';this.renderEqSlot();return;}
    await this.panel.deps.read(this.controller,this.plugin);if(this.gone)return;this.state='ready';this.learn();this.render();
   }catch(error){if(this.gone)return;this.state='error';this.panel.deps.log?.('effect-card-read',{message:String(error?.message||error).slice(0,160),code:error?.code??null});this.message(`Its controls could not be read. ${error?.message||''}`.trim(),{retry:true});}
  })();this.loading=run.finally(()=>{this.loading=null;});return this.loading;
 }
 /** Somebody else (or Undo) changed this slot: read its values again, never under the pointer. */
 async reread(){
  if(this.gone||this.loading||this.state!=='ready'||!isNativeEffect(this.plugin))return;if(this.busy||this.controller?.parameterWriting){this.panel.later(this);return;}
  try{if(this.eq){await this.eq.load();this.paintEq?.();}else{await this.panel.deps.refresh(this.controller);if(!this.gone){this.learn();this.paint();}}}catch(error){this.panel.deps.log?.('effect-card-reread',{message:String(error?.message||error).slice(0,160)});}
 }
 /** Names of pick-one settings, as Freestyle words them. */
 learn(){for(const row of this.controller.parameters){const control=this.controller.parameterControl(row);if(control&&discrete(control)&&row.display)this.labels.set(`${row.id}:${control.value}`,words(row.display));}}
 // ── writing
 sendLive(parameter,value){
  if(this.controller.liveParameter(this.plugin,parameter.index,value)!=='unavailable')return;
  // No realtime channel for this control: save the newest value every so often while it moves.
  parameter.next=value;if(parameter.timer)return;parameter.timer=setTimeout(()=>{parameter.timer=null;if(parameter.before!==null&&!this.gone)Promise.resolve(this.controller.queueParameter(this.plugin,parameter.index,parameter.next)).catch(()=>{});},160);
 }
 async save(parameter,before,value,group=null){
  clearTimeout(parameter.timer);parameter.timer=null;const row=parameter.row,form=parameter.control?.form;
  try{
   this.controller.liveParameter(this.plugin,parameter.index,value,{flush:true});const confirmed=parameter.control?.value;
   if(!(this.controller.parameterWriteValue?.(parameter.index)===undefined&&confirmed===value))await this.controller.queueParameter(this.plugin,parameter.index,value);
   if(this.gone)return;const after=parameter.control?.value;this.learn();
   if(this.controller.parameterWriteValue?.(parameter.index)!==undefined)return;// a newer value is on its way and records the step
   if(row&&Number.isFinite(before)&&Number.isFinite(after)&&Math.abs(before-after)>1e-9){const change={index:parameter.index,id:parameter.id,name:parameter.name,form,before,after};if(group)group.push(change);else this.panel.deps.record?.(this,[change]);}
  }catch(error){if(!this.gone)this.panel.deps.fail(error);}
 }
 // ── drawing
 item(row){const control=this.controller.parameterControl(row);if(!control)return null;let parameter=this.parameters.get(row.index);if(!parameter)this.parameters.set(row.index,parameter=new Parameter(this,row));return{id:row.id,name:row.name,control,parameter};}
 paint(){for(const parameter of this.parameters.values())parameter.paint();this.paintGraph?.();}
 render(){
  this.paintGraph=null;for(const parameter of this.parameters.values())parameter.views.clear();
  const items=this.controller.parameters.map(row=>this.item(row)).filter(Boolean);if(!items.length){this.message('This effect has no adjustable controls.');return;}
  const layout=effectLayout(items);this.layout=layout;this.body.replaceChildren();this.element.dataset.shape=['faders','multiband','eq','limiter','comp','modules'].find(key=>layout[key])||(items.length===1&&this.kind.skin==='panel'?'one':'knobs');
  if(layout.modules)return this.renderModules(layout);
  if(layout.faders){this.body.append(this.faderBank(layout.faders));this.section('tl-fxc-foot',[...layout.knobs.map(item=>this.knob(item)),...layout.choices.map(item=>this.choice(item))]);return this.paint();}
  if(layout.multiband)this.multiband(layout);else if(layout.eq)this.bandEq(layout);else if(layout.limiter)this.limiter(layout);else{if(layout.comp)this.compressor(layout.comp);this.section('tl-fxc-knobs',layout.knobs.map(item=>this.knob(item)));this.section('tl-fxc-choices',layout.choices.map(item=>this.choice(item)));this.element.classList.toggle('is-full',layout.knobs.length>8||layout.knobs.length>3&&layout.choices.length>0);}
  this.paint();
 }
 section(className,nodes,host=this.body){if(!nodes.length)return null;const box=this.doc.createElement('div');box.className=className;box.dataset.count=String(nodes.length);if(nodes.length>3)box.style.setProperty('--columns',String(Math.ceil(nodes.length/2)));box.append(...nodes);host.append(box);return box;}
 /** Keyboard, wheel-free pointer, reset and menu: the same on every control. */
 bind(node,item,{pixels=150,axis='y',sign=1}={}){
  const {parameter}=item;node.tabIndex=0;node.setAttribute('role','slider');node.setAttribute('aria-label',item.name);node.setAttribute('aria-valuemin','0');node.setAttribute('aria-valuemax','100');
  dragGesture(node,{cursor:axis==='y'?'ns-resize':'ew-resize',start:()=>({position:toPosition(parameter.control,parameter.value)}),move:({dx,dy,event,context})=>{context.position=clamp(context.position+sign*(axis==='y'?-dy:dx)/((typeof pixels==='function'?pixels():pixels)*(event.shiftKey?5:1)),0,1);const value=fromPosition(parameter.control,context.position);if(value!==parameter.value)parameter.preview(value);},end:({moved})=>{if(moved)parameter.commit();}});
  node.addEventListener('dblclick',event=>{event.stopPropagation();const value=parameter.resetValue;if(value!==null)parameter.set(value);});
  node.addEventListener('keydown',event=>{const way={ArrowUp:1,ArrowRight:1,ArrowDown:-1,ArrowLeft:-1,PageUp:10,PageDown:-10}[event.key];if(!way)return;event.preventDefault();event.stopPropagation();const control=parameter.control,from=toPosition(control,parameter.value);let value=fromPosition(control,from+way*(event.shiftKey?.002:.01));if(value===parameter.value&&Number(control.step)>0)value=clamp(value+Math.sign(way)*control.step,control.min,control.max);parameter.set(value);});
  node.addEventListener('contextmenu',event=>{event.preventDefault();event.stopPropagation();this.panel.deps.parameterMenu?.(event,this,parameter);});
  parameter.views.add(()=>{const position=toPosition(parameter.control,parameter.value);node.style.setProperty('--at',position.toFixed(4));node.setAttribute('aria-valuenow',String(Math.round(position*100)));node.setAttribute('aria-valuetext',parameter.text);});
  return node;
 }
 knob(item,{label=item.name}={}){
  const box=this.doc.createElement('div');box.className='tl-knob';const {min,max}=item.control,center=min<0&&max>0?toPosition(item.control,0):0;box.dataset.origin=center?'center':'start';
  box.innerHTML=`<span class="tl-knob-dial">${KNOB}</span><b></b><small></small>`;
  const dial=box.querySelector('.tl-knob-dial'),arc=box.querySelector('.tl-knob-arc');box.querySelector('b').textContent=label;box.querySelector('b').title=item.name;this.bind(dial,item);
  item.parameter.views.add(()=>{const at=toPosition(item.parameter.control,item.parameter.value)*100,from=center*100,low=Math.min(at,from),length=Math.max(.01,Math.abs(at-from));arc.setAttribute('stroke-dasharray',`0 ${low.toFixed(2)} ${length.toFixed(2)} 200`);const text=box.querySelector('small');if(text.textContent!==item.parameter.text)text.textContent=item.parameter.text;});
  return box;
 }
 /** A switch, or a ‹ value › stepper that names its settings as Freestyle does. */
 choice(item,{label=item.name}={}){
  const box=this.doc.createElement('div'),{parameter}=item;box.className='tl-choice';box.innerHTML=`<b>${esc(label)}</b>`;
  const own=this.labels.get(`${item.id}:${parameter.value}`);if(isSwitch(item.control)&&(!own||/^(on|off|yes|no|enabled|disabled|0|1)$/i.test(own))){box.insertAdjacentHTML('beforeend','<span class="tl-seg" role="group"><button type="button">Off</button><button type="button">On</button></span>');const buttons=[...box.querySelectorAll('button')];buttons.forEach((button,index)=>button.addEventListener('click',()=>{const value=item.control.min+index;if(parameter.value!==value)parameter.set(value);}));box.querySelector('.tl-seg').setAttribute('aria-label',item.name);parameter.views.add(()=>buttons.forEach((button,index)=>button.setAttribute('aria-pressed',String(parameter.value===item.control.min+index))));return box;}
  box.insertAdjacentHTML('beforeend',`<span class="tl-step"><button type="button" aria-label="Previous ${esc(item.name)}">${ICON.back}</button><output></output><button type="button" aria-label="Next ${esc(item.name)}">${ICON.back}</button></span>`);
  const [previous,next]=box.querySelectorAll('button'),go=way=>{const {min,max}=parameter.control,span=max-min+1;parameter.set(min+((parameter.value-min+way)%span+span)%span);};previous.addEventListener('click',()=>go(-1));next.addEventListener('click',()=>go(1));parameter.views.add(()=>{box.querySelector('output').textContent=parameter.text;});return box;
 }
 power(item,label=item.name){const button=this.doc.createElement('button'),{parameter}=item;button.type='button';button.className='tl-fxc-power';button.setAttribute('role','switch');button.setAttribute('aria-label',label);button.addEventListener('click',()=>parameter.set(parameter.value>=.5?0:1));parameter.views.add(()=>button.setAttribute('aria-checked',String(parameter.value>=.5)));return button;}
 faderBank(items){
  const box=this.doc.createElement('div');box.className='tl-bank';const {min,max}=items[0].control;box.innerHTML=`<div class="tl-bank-scale" aria-hidden="true"><span>${max>0?'+':''}${max}</span><span>${min<0&&max>0?0:''}</span><span>${String(min).replace('-','−')}</span></div>`;
  for(const item of items){const cell=this.doc.createElement('div');cell.className='tl-fader';cell.innerHTML=`<span class="tl-fader-slot"><i></i></span><b>${esc(hz(item.hz))}</b>`;const slot=cell.querySelector('.tl-fader-slot');this.bind(slot,item,{pixels:()=>Math.max(60,(slot.clientHeight||110)-33)});item.parameter.views.add(()=>{slot.dataset.value=item.parameter.text;});box.append(cell);}
  return box;
 }
 graph(className,width,height){const svg=this.doc.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox',`0 0 ${width} ${height}`);svg.setAttribute('class','tl-graph '+className);this.body.append(svg);return svg;}
 compressor({threshold,ratio,knee,makeup}){
  const size=150,svg=this.graph('tl-graph-comp',size,size),x=db=>(db+60)/60*size,y=db=>size-(clamp(db,-60,12)+60)/72*size;
  svg.innerHTML=`<path class="grid" d="M37.5 0V${size}M75 0V${size}M112.5 0V${size}M0 ${y(0)}H${size}M0 ${y(-20)}H${size}M0 ${y(-40)}H${size}"/><path class="diagonal" d="M0 ${y(-60)}L${size} ${y(0)}"/><path class="area"/><path class="line"/><line class="mark" y1="0" y2="${size}"/>`;
  this.paintGraph=()=>{const settings={threshold:threshold.parameter.value,ratio:ratio.parameter.value,knee:Math.max(0,knee?.parameter.value||0),makeup:makeup?.parameter.value||0};let d='';for(let db=-60;db<=0;db+=1)d+=`${d?'L':'M'}${x(db).toFixed(1)} ${y(compressorCurve(db,settings)).toFixed(1)}`;svg.querySelector('.line').setAttribute('d',d);svg.querySelector('.area').setAttribute('d',`${d}V${size}H0Z`);const mark=svg.querySelector('.mark'),at=x(settings.threshold);mark.setAttribute('x1',at);mark.setAttribute('x2',at);};
  for(const item of [threshold,ratio,knee,makeup])item?.parameter.views.add(()=>this.paintGraph?.());
 }
 limiter({limiter,knobs,choices}){
  const box=this.doc.createElement('div');box.className='tl-limit';
  for(const [item,label]of [[limiter.input,'In'],[limiter.output,'Out']]){const {min,max}=item.control,cell=this.doc.createElement('div');cell.className='tl-limit-col';cell.innerHTML=`<span class="tl-limit-scale" aria-hidden="true"><i>${max>0?'+'+max:max}</i><i>${Math.round((max+min)/2)}</i><i>${min}</i></span><span class="tl-limit-slot"><i></i></span><b>${label}</b><small></small>`;const slot=cell.querySelector('.tl-limit-slot');this.bind(slot,item,{pixels:()=>Math.max(60,slot.clientHeight||140)});item.parameter.views.add(()=>{cell.querySelector('small').textContent=item.parameter.text;});box.append(cell);}
  this.body.append(box);this.section('tl-fxc-knobs',knobs.map(item=>this.knob(item)));this.section('tl-fxc-choices',choices.map(item=>this.choice(item)));
 }
 multiband({multiband,knobs,choices}){
  const width=448,height=150,svg=this.graph('tl-graph-bands',width,height),low=20,high=20000,x=value=>Math.log(clamp(value,low,high)/low)/Math.log(high/low)*width,y=(value,control)=>(1-toPosition(control,value))*(height-16)+8;
  const fields=this.doc.createElement('div');fields.className='tl-bandrow';this.body.append(fields);this.section('tl-fxc-knobs tl-side',knobs.map(item=>this.knob(item)));this.section('tl-fxc-choices',choices.map(item=>this.choice(item)));
  svg.innerHTML=`<path class="grid" d="M0 37.5H${width}M0 75H${width}M0 112.5H${width}"/>`+multiband.bands.map((band,index)=>`<g class="band" data-band="${index}"><rect/><line/><circle r="7"/><text>${index+1}</text></g>`).join('')+multiband.crossovers.map((_,index)=>`<line class="cross" data-cross="${index}" y1="0" y2="${height}"/>`).join('');
  const groups=[...svg.querySelectorAll('.band')],crosses=[...svg.querySelectorAll('.cross')],edges=()=>[low,...multiband.crossovers.map(item=>item.parameter.value),high];
  const names={threshold_db:'Threshold',attack_ms:'Attack',release_ms:'Release',ratio:'Ratio',makeup_db:'Level'};
  const select=index=>{this.band=clamp(index,0,groups.length-1);for(const item of multiband.bands.flatMap(band=>Object.values(band.fields)))item.parameter.views.clear();groups.forEach((group,at)=>watch(multiband.bands[at]));const band=multiband.bands[this.band];fields.replaceChildren();const title=this.doc.createElement('b');title.className='tl-bandrow-n';title.textContent=String(this.band+1);fields.append(title);if(band.fields.solo)fields.append(this.choice(band.fields.solo,{label:'Solo'}));for(const [key,label]of Object.entries(names))if(band.fields[key])fields.append(this.number(band.fields[key],label));this.paint();};
  const watch=band=>band.fields.threshold_db.parameter.views.add(()=>this.paintGraph?.());
  groups.forEach((group,index)=>{const item=multiband.bands[index].fields.threshold_db;this.bind(group,item,{pixels:()=>(svg.clientHeight||height)*.9});group.addEventListener('pointerdown',()=>{if(this.band!==index)select(index);},true);});
  crosses.forEach((line,index)=>this.bind(line,multiband.crossovers[index],{axis:'x',pixels:()=>(svg.clientWidth||width)*Math.log(multiband.crossovers[index].control.max/multiband.crossovers[index].control.min)/Math.log(high/low)}));multiband.crossovers.forEach(item=>item.parameter.views.add(()=>this.paintGraph?.()));
  this.paintGraph=()=>{const at=edges();groups.forEach((group,index)=>{const left=x(at[index]),right=Math.max(left+2,x(at[index+1])),item=multiband.bands[index].fields.threshold_db.parameter,top=y(item.value,item.control),[rect,line,circle,text]=group.children;for(const [name,value]of Object.entries({x:left,y:top,width:right-left,height:height-top}))rect.setAttribute(name,value);line.setAttribute('x1',left);line.setAttribute('x2',right);line.setAttribute('y1',top);line.setAttribute('y2',top);circle.setAttribute('cx',(left+right)/2);circle.setAttribute('cy',top);text.setAttribute('x',(left+right)/2);text.setAttribute('y',top+3.5);group.classList.toggle('selected',index===this.band);});crosses.forEach((line,index)=>{line.setAttribute('x1',x(at[index+1]));line.setAttribute('x2',x(at[index+1]));});};
  select(this.band);
 }
 number(item,label){const box=this.doc.createElement('div');box.className='tl-number';box.innerHTML=`<b>${esc(label)}</b><span></span>`;const text=box.querySelector('span');this.bind(text,item);item.parameter.views.add(()=>{text.textContent=item.parameter.text;});return box;}
 /** Numbered EQ points over their curve. `bands()` gives {enabled,type,frequency_hz,gain_db,q}; the callbacks change them. */
 eqGraph({bands,range,move,commit,select,selected,menu}){
  const width=420,height=150,low=20,high=20000,svg=this.graph('tl-graph-eq',width,height),x=value=>Math.log(clamp(value,low,high)/low)/Math.log(high/low)*width,y=gain=>height/2-gain/range*(height/2-10);
  svg.innerHTML=`<path class="grid" d="${[50,100,200,500,1000,2000,5000,10000].map(value=>`M${x(value).toFixed(1)} 0V${height}`).join('')}M0 ${y(range/2)}H${width}M0 ${y(-range/2)}H${width}"/><path class="zero" d="M0 ${height/2}H${width}"/>${[100,1000,10000].map(value=>`<text class="tick" x="${x(value)}" y="${height-3}">${hz(value)}</text>`).join('')}<path class="area"/><path class="line"/>${bands().map((_,index)=>`<g class="point" data-point="${index}"><circle r="8"/><text>${index+1}</text></g>`).join('')}`;
  const points=[...svg.querySelectorAll('.point')];
  points.forEach((point,index)=>{point.setAttribute('tabindex','0');point.setAttribute('role','slider');point.setAttribute('aria-label',`Band ${index+1}`);
   dragGesture(point,{cursor:'move',start:()=>{select(index);const band=bands()[index];return{px:x(band.frequency_hz),gain:band.gain_db};},move:({dx,dy,event,context})=>{const scale=width/(svg.clientWidth||width),fine=event.shiftKey?5:1;context.px=clamp(context.px+dx*scale/fine,0,width);context.gain=clamp(context.gain-dy*scale/fine*range/(height/2-10),-range,range);move(index,{frequency_hz:Math.round(low*(high/low)**(context.px/width)),gain_db:Math.round(context.gain*10)/10,enabled:true});},end:({moved})=>{if(moved)commit(index);}});
   point.addEventListener('dblclick',()=>{move(index,{gain_db:0});commit(index);});point.addEventListener('contextmenu',event=>{event.preventDefault();event.stopPropagation();select(index);menu?.(event,index);});
   point.addEventListener('keydown',event=>{const way={ArrowUp:[0,1],ArrowDown:[0,-1],ArrowRight:[1,0],ArrowLeft:[-1,0]}[event.key];if(!way)return;event.preventDefault();const band=bands()[index];move(index,{frequency_hz:Math.round(clamp(band.frequency_hz*2**(way[0]/12),low,high)),gain_db:clamp(Math.round((band.gain_db+way[1]*.5)*10)/10,-range,range),enabled:true});commit(index);});});
  return()=>{const list=bands(),d=eqCurvePath(list.map(band=>({...band,gain_db:band.gain_db*18/range})),width,height);svg.querySelector('.line').setAttribute('d',d);svg.querySelector('.area').setAttribute('d',`${d}V${height/2}H0Z`);points.forEach((point,index)=>{const band=list[index],cx=x(band.frequency_hz),cy=y(clamp(band.gain_db,-range,range));point.firstElementChild.setAttribute('cx',cx);point.firstElementChild.setAttribute('cy',cy);point.lastElementChild.setAttribute('x',cx);point.lastElementChild.setAttribute('y',cy+3.6);point.classList.toggle('off',!band.enabled);point.classList.toggle('selected',index===selected());});};
 }
 bandEq({eq,knobs,choices}){
  const read=band=>{const get=(field,other)=>band.fields[field]?.parameter.value??other,index=get('shape',0),state={band:band.index,enabled:get('enabled',1)>=.5,type:EQ_BAND_TYPES[index]||'bell',frequency_hz:get('frequency_hz'),gain_db:get('gain_db'),q:get('q',1)};return{...state,frequency_hz:eqDisplayFrequency(state),gain_db:get('gain_db'),q:get('q',1)};};
  const write=(index,patch)=>{for(const [field,value]of Object.entries(patch)){const item=eq.bands[index].fields[field];if(!item)continue;const next=field==='enabled'?(value?1:0):value;if(item.parameter.value!==next)item.parameter.preview(next);}},row=this.doc.createElement('div');row.className='tl-bandrow';
  const all=()=>eq.bands.map(read);let paint;
  const select=index=>{this.band=clamp(index,0,eq.bands.length-1);const {fields}=eq.bands[this.band];for(const band of eq.bands)for(const item of Object.values(band.fields)){item.parameter.views.clear();item.parameter.views.add(()=>paint?.());}row.replaceChildren();const title=this.doc.createElement('b');title.className='tl-bandrow-n';title.textContent=String(this.band+1);row.append(title);if(fields.enabled)row.append(this.power(fields.enabled));if(fields.shape)row.append(this.choice(fields.shape,{label:'Shape'}));for(const [key,label]of [['gain_db','Gain'],['frequency_hz','Freq'],['q','Width']])if(fields[key])row.append(this.knob(fields[key],{label}));for(const item of knobs)item.parameter.views.clear();row.append(...knobs.map(item=>this.knob(item)));for(const item of [...Object.values(fields),...knobs])item.parameter.paint();paint?.();};
  paint=this.eqGraph({bands:all,range:Math.max(18,eq.bands[0].fields.gain_db.control.max),selected:()=>this.band,select,move:(index,patch)=>write(index,patch),commit:async index=>{const changes=[];await Promise.all(Object.values(eq.bands[index].fields).filter(item=>item.parameter.before!==null).map(item=>item.parameter.commit(item.parameter.shown,changes)));if(changes.length&&!this.gone)this.panel.deps.record?.(this,changes);}});this.paintGraph=paint;
  this.body.append(row);select(this.band);this.section('tl-fxc-choices',choices.map(item=>this.choice(item)));
 }
 /** The EQ slot keeps its bands outside the parameter list (getLaneEq / setLaneEqBand). */
 renderEqSlot(){
  const eq=this.eq,row=this.doc.createElement('div'),fail=error=>this.panel.deps.fail(error),shown=()=>eq.bands.map(band=>({...band,frequency_hz:eqDisplayFrequency(band)}));row.className='tl-bandrow';this.body.replaceChildren();this.element.dataset.shape='eq';
  const commit=(index,patch={})=>Promise.resolve(eq.commit(index,patch)).catch(fail),ready=(index,patch)=>({frequency_hz:shown()[index].frequency_hz,...patch,enabled:patch.enabled??true});
  const graph=this.eqGraph({bands:shown,range:18,selected:()=>this.band,select:index=>{this.band=index;rowPaint(true);graph();},move:(index,patch)=>{eq.preview(index,ready(index,patch));this.paintEq();},commit:index=>commit(index)});
  let drawn=null;const views=[];
  const fake=(key,label,min,max,step,unit)=>{// the same knob, fed by the band instead of a parameter row
   const control={form:'physical',min,max,step,unit},parameter={views:new Set(),name:`Band ${this.band+1} ${label}`,before:null,get control(){return{...control,value:shown()[card.band][key]};},get value(){return shown()[card.band][key];},get text(){return key==='q'?String(Number(this.value.toFixed(2))):shortValue(control,this.value);},resetValue:key==='gain_db'?0:null,preview:value=>{eq.preview(card.band,ready(card.band,{[key]:value}));card.paintEq();},commit:()=>commit(card.band),set:value=>{eq.preview(card.band,ready(card.band,{[key]:value}));card.paintEq();return commit(card.band);}},card=this;
   const node=this.knob({id:key,name:parameter.name,control,parameter},{label});views.push(()=>{for(const view of parameter.views)view();});return node;};
  const rowPaint=force=>{const band=eq.bands[this.band];if(force||drawn!==this.band){drawn=this.band;views.length=0;row.innerHTML=`<b class="tl-bandrow-n">${this.band+1}</b><button type="button" class="tl-fxc-power" role="switch" aria-label="Band ${this.band+1} on"></button><span class="tl-step"><button type="button" aria-label="Previous shape">${ICON.back}</button><output></output><button type="button" aria-label="Next shape">${ICON.back}</button></span>`;const [power,previous,next]=row.querySelectorAll('button'),go=way=>{const at=EQ_BAND_TYPES.indexOf(eq.bands[this.band].type),type=EQ_BAND_TYPES[(at+way+EQ_BAND_TYPES.length)%EQ_BAND_TYPES.length];commit(this.band,ready(this.band,{type}));this.paintEq();};power.addEventListener('click',()=>{commit(this.band,ready(this.band,{enabled:!eq.bands[this.band].enabled}));this.paintEq();});previous.addEventListener('click',()=>go(-1));next.addEventListener('click',()=>go(1));row.append(fake('gain_db','Gain',...EQ_LIMITS.gain,.1,'dB'),fake('frequency_hz','Freq',...EQ_LIMITS.frequency,1,'Hz'),fake('q','Width',...EQ_LIMITS.q,.01,''));}
   row.querySelector('.tl-fxc-power').setAttribute('aria-checked',String(!!band.enabled));row.querySelector('output').textContent=eqTypeLabel(band.type);for(const view of views)view();};
  this.paintEq=()=>{graph();rowPaint(false);};this.body.append(row);this.band=clamp(this.band,0,eq.bands.length-1);this.paintEq();
 }
 renderModules(layout){
  const {modules}=layout,active=modules.filter(module=>module.enabled.parameter.value>=.5);if(!modules.some(module=>module.prefix===this.module))this.module=(active[0]||modules[0]).prefix;
  const tabs=this.doc.createElement('div');tabs.className='tl-modules';tabs.setAttribute('role','tablist');const host=this.doc.createElement('div');host.className='tl-module';this.body.append(tabs,host);
  const show=()=>{const current=modules.find(module=>module.prefix===this.module);for(const item of current.items)item.parameter.views.clear();host.replaceChildren();const knobs=current.items.filter(item=>!discrete(item.control)),choices=current.items.filter(item=>discrete(item.control));this.section('tl-fxc-knobs',knobs.map(item=>this.knob(item)),host);this.section('tl-fxc-choices',choices.map(item=>this.choice(item)),host);if(!current.items.length)host.innerHTML='<p class="tl-fxc-note">Open All parameters (ⓘ) to edit this section.</p>';for(const item of current.items)item.parameter.paint();for(const tab of tabs.children)tab.setAttribute('aria-selected',String(tab.dataset.module===this.module));};
  for(const module of modules){const tab=this.doc.createElement('div');tab.className='tl-module-tab';tab.dataset.module=module.prefix;tab.setAttribute('role','tab');tab.tabIndex=0;tab.innerHTML=`<button type="button" class="tl-fxc-power" role="switch" aria-label="${esc(module.label)} on"></button><span>${esc(module.label)}</span>`;const power=tab.querySelector('button');power.addEventListener('click',event=>{event.stopPropagation();const parameter=module.enabled.parameter;parameter.set(parameter.value>=.5?0:1);});const pick=()=>{this.module=module.prefix;show();};tab.addEventListener('click',pick);tab.addEventListener('keydown',event=>{if(event.target===tab&&['Enter',' '].includes(event.key)){event.preventDefault();pick();}});module.enabled.parameter.views.add(()=>{const on=module.enabled.parameter.value>=.5;power.setAttribute('aria-checked',String(on));tab.classList.toggle('on',on);});tabs.append(tab);}
  show();this.paint();
 }
 renderPlugin(){this.element.dataset.shape='plugin';this.body.innerHTML=`<button type="button" class="tl-fxc-open"><span aria-hidden="true">${esc((this.plugin.name||'?').trim().slice(0,1).toUpperCase())}</span><b>${esc(this.plugin.name||'Plug-in')}</b><small>Open its window</small></button>`;this.body.firstElementChild.addEventListener('click',event=>{event.stopPropagation();this.panel.run(()=>this.panel.deps.open(this));});}
 destroy(){this.gone=true;for(const parameter of this.parameters.values())clearTimeout(parameter.timer);this.element.remove();}
}

/**
 * @param {object} deps
 * controller(card), read(controller,plugin), refresh(controller)   parameter access for one slot
 * eq(card)                                                          LaneEqController for an EQ slot
 * bypass(card), remove(card), open(card), add(event)                slot actions
 * record(card,changes)                                              one Undo step per gesture
 * parameterMenu(event,card,parameter), slotMenu(event,card)         context menus
 * mixer(row) → {gain,pan} each {value,known,enabled} · mix.preview / mix.commit(row,control,before,value)
 */
export class EffectsPanel{
 constructor(deps){this.deps={fail:error=>console.error(error),log:()=>{},...deps};this.doc=deps.document||globalThis.document;this.cards=new Map();this.key=null;this.signatures=new Map();this.root=this.doc.createElement('div');this.root.className='tl-fxp';this.root.innerHTML=`<div class="tl-fxp-cards"></div><aside class="tl-fxp-mix"></aside><svg class="tl-fxp-defs" width="0" height="0" aria-hidden="true"><defs><linearGradient id="tl-knob-shade" x1="0" y1="0" x2="0" y2="1"><stop offset=".15" stop-color="#fff"/><stop offset="1" stop-color="#9a9a9a"/></linearGradient></defs></svg>`;this.list=this.root.children[0];this.mixHost=this.root.children[1];this.addButton=this.doc.createElement('button');this.addButton.type='button';this.addButton.className='tl-fxp-add';this.addButton.innerHTML=`${ICON.plus}<span>Add Effect</span>`;this.addButton.addEventListener('click',event=>this.run(()=>this.deps.add(event)));}
 run(task){return Promise.resolve().then(task).catch(this.deps.fail);}
 /** The drawer is about to rewrite its HTML: keep the scroll position and the keyboard focus for the next render. */
 hold(){if(!this.root.isConnected)return;const active=this.doc.activeElement;this.held={left:this.list.scrollLeft,focus:this.root.contains(active)?active:null};}
 /** Repaint for the selected track. Cards of the same slots are kept, so nothing reloads or jumps. */
 render(host,{key,row,c,plugins=[],busy=false,reading=false,ready=true,signature=()=>''}){
  if(key!==this.key){for(const card of this.cards.values())card.destroy();this.cards.clear();this.signatures.clear();this.key=key;this.mixer=null;}
  const live=plugins.filter(plugin=>Number.isInteger(plugin.index)&&plugin.index>=0&&!plugin.pending&&instanceOf(plugin)),waiting=plugins.filter(plugin=>!live.includes(plugin)),wanted=new Set(live.map(instanceOf));
  for(const [id,card]of this.cards)if(!wanted.has(id)){card.destroy();this.cards.delete(id);this.signatures.delete(id);}
  const nodes=[];
  for(const plugin of live){const id=instanceOf(plugin),mark=signature(plugin);let card=this.cards.get(id);const context={plugin,row,c,chainBusy:busy};if(!card){card=new EffectCard(this,context);this.cards.set(id,card);this.signatures.set(id,mark);card.load();}else{card.update(context);if(this.signatures.get(id)!==mark){this.signatures.set(id,mark);this.later(card);}}nodes.push(card.element);}
  const note=waiting.length||reading&&!live.length?this.placeholder(waiting):null;if(note)nodes.push(...note);this.addButton.disabled=!ready||busy;nodes.push(this.addButton);
  // Only move nodes that are out of place: re-attaching a card would cut its keyboard focus.
  nodes.forEach((node,index)=>{if(this.list.children[index]!==node)this.list.insertBefore(node,this.list.children[index]||null);});while(this.list.children.length>nodes.length)this.list.lastElementChild.remove();
  this.renderMix(row);if(this.root.parentElement!==host)host.append(this.root);const held=this.held;this.held=null;if(held){this.list.scrollLeft=held.left;if(held.focus&&this.root.contains(held.focus)&&this.doc.activeElement!==held.focus)held.focus.focus({preventScroll:true});}
 }
 placeholder(waiting){return(waiting.length?waiting:[{name:''}]).map(plugin=>{const box=this.doc.createElement('article');box.className='tl-fxc is-waiting';box.setAttribute('aria-busy','true');box.innerHTML=`<header class="tl-fxc-head"><b class="tl-fxc-title">${esc(plugin.name||'')}</b></header><div class="tl-fxc-body"></div>`;return box;});}
 /** One quiet re-read after a change that did not come from this card. */
 later(card){clearTimeout(card.rereadTimer);card.rereadTimer=setTimeout(()=>card.reread(),350);card.rereadTimer?.unref?.();}
 renderMix(row){
  const state=row&&this.deps.mixer?.(row);this.mixHost.hidden=!state;if(!state)return;
  if(!this.mixer){this.mixHost.innerHTML='<div class="tl-vol"><span class="tl-vol-slot"><i></i></span><b>Volume</b><small></small></div><div class="tl-pan"></div>';const slot=this.mixHost.querySelector('.tl-vol-slot'),taper={to:value=>Math.cbrt(clamp(value,0,2)/2),from:at=>2*clamp(at,0,1)**3};
   const drive=(node,control,{to,from,pixels,reset})=>{node.tabIndex=0;node.setAttribute('role','slider');node.setAttribute('aria-label',control==='gain'?'Track volume':'Track pan');dragGesture(node,{start:()=>this.mixer[control].enabled?{before:this.mixer[control].value,at:to(this.mixer[control].value)}:false,move:({dy,event,context})=>{context.at=clamp(context.at-dy/(pixels()*(event.shiftKey?5:1)),0,1);this.mixer.held=control;this.mixer[control].value=from(context.at);this.paintMix();this.deps.mix.preview(this.mixer.row,control,this.mixer[control].value);},end:({moved,context})=>{this.mixer.held=null;if(moved)this.run(()=>this.deps.mix.commit(this.mixer.row,control,context.before,this.mixer[control].value));}});node.addEventListener('dblclick',()=>{const state=this.mixer[control];if(!state.enabled||state.value===reset)return;const before=state.value;state.value=reset;this.paintMix();this.run(()=>this.deps.mix.commit(this.mixer.row,control,before,reset));});};
   this.mixer={};drive(slot,'gain',{...taper,pixels:()=>Math.max(60,slot.clientHeight||140),reset:1});const pan=this.mixHost.querySelector('.tl-pan');pan.innerHTML=`<div class="tl-knob" data-origin="center"><span class="tl-knob-dial">${KNOB}</span><b>Pan</b><small></small></div>`;drive(pan.querySelector('.tl-knob-dial'),'pan',{to:value=>(value+1)/2,from:at=>Math.round((at*2-1)*100)/100,pixels:()=>150,reset:0});}
  const held=this.mixer.held,kept=held?this.mixer[held].value:null;Object.assign(this.mixer,{row,gain:{...state.gain},pan:{...state.pan}});if(held)this.mixer[held].value=kept;this.paintMix();
 }
 paintMix(){
  const {gain,pan}=this.mixer,slot=this.mixHost.querySelector('.tl-vol-slot'),dial=this.mixHost.querySelector('.tl-knob-dial'),arc=this.mixHost.querySelector('.tl-knob-arc'),texts=this.mixHost.querySelectorAll('small');
  slot.style.setProperty('--at',(gain.known?Math.cbrt(clamp(gain.value,0,2)/2):0).toFixed(4));slot.setAttribute('aria-disabled',String(!gain.enabled));texts[0].textContent=gain.known?gain.value>0?`${(20*Math.log10(gain.value)).toFixed(1).replace(/^(?!-)/,'+')} dB`:'−∞ dB':'';
  const at=pan.known?(pan.value+1)/2:.5;dial.style.setProperty('--at',at.toFixed(4));dial.setAttribute('aria-disabled',String(!pan.enabled));arc.setAttribute('stroke-dasharray',`0 ${(Math.min(at,.5)*100).toFixed(2)} ${Math.max(.01,Math.abs(at-.5)*100).toFixed(2)} 200`);const amount=Math.round((pan.known?pan.value:0)*100);texts[1].textContent=amount?`${Math.abs(amount)} ${amount<0?'L':'R'}`:'Center';
 }
 destroy(){for(const card of this.cards.values())card.destroy();this.cards.clear();this.root.remove();}
}
