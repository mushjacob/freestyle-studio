/** Effect cards: the selected track's chain as a row of panels, every control in place.
 *
 * The controls come from what the slot itself reports (listLanePluginParameters: id, unit, range, step); how they are
 * arranged comes from tl-effect-looks.js. Several "gain at <Hz>" parameters become a graphic EQ and numbered bands with a
 * threshold a multiband compressor; an effect without a look gets rows of knobs. The drawing is this app's own CSS and
 * SVG. Sound and storage stay in Freestyle: a drag is heard while it moves, its release is one Undo step.
 */
import {LOOKS,EQ_KNOBS,FOCUSED,PEDAL_COLORS,PATTERN_HEIGHT,ARTS,lookOf,moduleLook,placeControls,patternMarkup} from './tl-effect-looks.js';
import {createKnobTurns,turnedValue} from './knob-turns.js';
import {pluginArtImage,watchPluginArt} from './tl-plugin-art.js';
import {eqCurvePath,eqDisplayFrequency,eqTypeLabel,EQ_BAND_TYPES,EQ_LIMITS} from './eq-editor.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
export const instanceOf=plugin=>plugin?.instance_id??plugin?.instanceId??plugin?.id??null;
const typeOf=plugin=>String(plugin?.type_id??plugin?.typeId??plugin?.type??'').toLowerCase();
/** Freestyle's own effects describe their controls in real units; other plug-ins bring their own window. */
export const isNativeEffect=plugin=>typeOf(plugin).startsWith('native-');
/** Plug-ins with so few settings that the card holds all of them. */
const hasCard=plugin=>isNativeEffect(plugin)||typeOf(plugin)==='tuun';
const slug=text=>String(text||'').toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'');
/** A word for a setting; a bare number says nothing. */
const named=text=>{const plain=words(text??'');return /^[-+]?[\d.]*$/.test(plain)?'':plain;};
const NOTES=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
/** Values as the small sliders print them: "9000 Hz", "40 %". */
export function plainValue(control,value){
 const unit=String(control.unit||''),number=Number(value);if(!Number.isFinite(number))return '';if(control.form!=='physical')return `${Math.round(number*100)} %`;
 const text=String(Number(number.toFixed(/^(hz|%|deg)$/i.test(unit)&&Math.abs(number)>=20?0:Math.abs(number)>=100?0:Math.abs(number)<1&&number?2:1)));
 return unit===':1'?`${text} : 1`:unit==='deg'?`${text}°`:unit==='Q'||!unit?text:`${text} ${unit}`;
}
/** Autotune reports its settings as 0…1 with the words for the stored value only. These are the words for every position, so
 * they follow the hand: [setting, options] in order, or a number with its unit. Measured against the live reply. */
const half=value=>{const low=Math.floor(value),rest=value-low;return rest===.5?low+low%2:Math.round(value);};
const TUNER={key:['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'],scale:['Chromatic','Major','Minor'],vocal_range:['Soprano','Alto / Tenor','Baritone / Bass','High Mid','Bass'],retune_speed:value=>`${Number((400*value**2.5).toFixed(value>.5?0:1))} ms`,reference_pitch:value=>`${Number((400+80*value).toFixed(1))} Hz`};
export function tunerText(setting,value){const words=TUNER[slug(setting)];return !words||!Number.isFinite(value)?null:typeof words==='function'?words(value):words[half(clamp(value,0,1)*(words.length-1))];}
/** A stop on one of the named settings; other values stay as they are. */
export function tunerStop(setting,value){const words=TUNER[slug(setting)];return Array.isArray(words)?half(clamp(value,0,1)*(words.length-1))/(words.length-1):value;}
const isEq=plugin=>typeOf(plugin)==='native-eq';
/** Tracks and buses, Master included, have EQs whose bands can be read and written. */
export const eqRow=row=>['lane','bus'].includes(row?.kind);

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
const ABOUT=[// words in an effect's own name → one line about it
 [/graphic/,'Boost or cut seven fixed frequency areas.'],[/crush/,'Lowers the sound’s resolution for a digital, broken-up tone.'],[/drive/,'Warm overdrive with a tone control.'],[/satur|excit|amp\b|clip/,'Adds harmonics and brightness.'],
 [/distort|fuzz/,'Adds harmonics and grit.'],[/chorus|flang/,'Thickens the sound with slightly detuned copies.'],[/phaser/,'Moving notches that sweep through the sound.'],[/trem|pan\b|pump|vibrato/,'Moves the level up and down in a rhythm.'],
 [/cab/,'The sound of a speaker cabinet and its microphone.'],[/wah|envelope|filter/,'A filter that moves with time or with your playing.'],[/vintage/,'Level control with the colour of older hardware.'],[/reverb|room|hall/,'Places the sound in a space.'],
 [/delay|echo/,'Repeats the sound after a set time.'],[/limit/,'Stops peaks at a ceiling so the track can be louder.'],[/comp|gate|dynam|transient/,'Evens out or shapes the level.'],[/eq\b|equal/,'Boost or cut chosen frequencies.'],
 [/pitch|harmon|shift|octav|tune/,'Changes, corrects or stacks the pitch.'],[/width|stereo/,'Makes the sound wider or narrower.']
];
export const effectAbout=(name,type='')=>ABOUT.find(([words])=>words.test(`${type.replace(/^native-/,'').replace(/-/g,' ')} ${name}`.toLowerCase()))?.[1]||'An effect on this track.';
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
 const parts={faders:null,multiband:null,eq:null,modules:null};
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
 return{...parts,rest:main,hidden};
}
const ICON={back:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 6.5 9 12l5.5 5.5"/></svg>',info:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8v.2"/></svg>',close:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17"/></svg>',plus:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',updown:'<svg class="updown" viewBox="0 0 8 12" aria-hidden="true"><path d="M1.5 4 4 1.500 6.500 4M1.500 8 4 10.500 6.500 8"/></svg>',down:'<svg class="down" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>',open:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 5h6v6M19 5l-8 8M17 14v5H5V7h5"/></svg>'};
/** A knob: ring and arc for the dark cards; three dots and a white cap with a soft peak for the pedals (tl-effects.css shows one). */
const KNOB=`<svg viewBox="0 0 64 64" aria-hidden="true"><path class="tl-knob-track" d="M5.59 47.25A30.5 30.5 0 1 1 58.41 47.25" pathLength="100"/><path class="tl-knob-arc" d="M5.59 47.25A30.5 30.5 0 1 1 58.41 47.25" pathLength="100"/><g class="tl-knob-ticks">${Array.from({length:9},(_,i)=>{const a=(i*30-120)*Math.PI/180;return`<circle cx="${(32+29.5*Math.sin(a)).toFixed(1)}" cy="${(32-29.5*Math.cos(a)).toFixed(1)}" r="1"/>`;}).join('')}</g><g class="tl-knob-dots"><circle cx="32" cy="1.6" r="1.3"/><circle cx="58.6" cy="46.7" r="1.3"/><circle cx="5.4" cy="46.7" r="1.3"/></g><g class="tl-knob-cap"><path d="M32 9.5c1 0 2 .4 3 1.2C42 16 50.5 22 50.5 32a18.5 18.5 0 0 1-37 0C13.5 22 22 16 29 10.7c1-.8 2-1.2 3-1.2z"/><circle cx="32" cy="32" r="14.2"/></g></svg><i></i>`;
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
 get value(){const controller=this.card.controller;return this.shown??turnedValue(controller,this.index)??controller?.historyPreviewValues?.get(this.index)??controller?.parameterWriteValue?.(this.index)??this.control?.value;}
 get text(){const control=this.control,row=this.row,value=this.value,tuner=this.card.tuner&&tunerText(this.name,value);if(tuner)return tuner;if(control.form!=='physical'&&row?.display){const text=String(row.display).trim();return row.unit&&!text.includes(row.unit)?`${text} ${row.unit}`:text;}return discrete(control)?this.card.choiceLabel(this,value):shortValue(control,value);}
 /** The settings of a pick-one control: [[value, words]]. */
 get choices(){const {min,max}=this.control;return Array.from({length:Math.round(max-min)+1},(_,index)=>[min+index,this.card.choiceLabel(this,min+index)]);}
 paint(){for(const view of this.views)view();}
 /** During a gesture: draw it, and let Freestyle hear it (at most one save in flight; the newest value wins). */
 preview(value){if(this.before===null)this.before=this.value;this.shown=value;this.paint();this.card.editing.add(this);this.card.sendLive(this,value);}
 commit(value=this.shown){return this.card.commit([[this,value]]);}
 set(value){this.before??=this.value;return this.commit(clamp(value,this.control.min,this.control.max));}
 get resetValue(){const row=this.row,control=this.control,value=control?.form==='physical'?row?.physicalDefault??row?.range?.rawDefault:row?.default;return Number.isFinite(Number(value))&&value!==null&&value!==undefined?Number(value):null;}
}

class EffectCard{
 constructor(panel,context){this.panel=panel;this.doc=panel.doc;Object.assign(this,context);this.labels=new Map();this.editing=new Set();this.parameters=new Map();this.collapsed=false;this.module=null;this.band=0;this.lookName=lookOf(this.plugin);this.look=LOOKS[this.lookName]||null;this.state='loading';this.tuner=typeOf(this.plugin)==='tuun';this.element=this.doc.createElement('article');this.element.className='tl-fxc';this.element.dataset.instance=instanceOf(this.plugin)||'';this.about=effectAbout(this.plugin.name||'',typeOf(this.plugin));this.frame();}
 get busy(){return this.editing.size>0||!!this.eq?.drag||!!this.moduleEq?.drag;}
 choiceLabel(parameter,value){const row=parameter.row,own=Array.isArray(row?.choices)?row.choices.find(choice=>Number(choice?.value)===value)?.label:null;return named(own)||this.labels.get(`${parameter.id}:${value}`)||(parameter.id==='tonic'?NOTES[value]:'')||(isSwitch(parameter.control)?(value>=.5?'On':'Off'):String(value-parameter.control.min+1));}
 update(context){const from=this.plugin.index;Object.assign(this,context);this.paintHead();if(this.plugin.index!==from)this.rebind();}
 /** Another slot number after an add, move or removal. The card stays as it is; its controls are only read again when the
  * controller cannot carry them over. */
 async rebind(){
  if(this.eq||this.rebinding)return;if(!this.loading&&!this.busy&&this.controller?.renumberSlot?.(this.plugin))return;this.rebinding=true;
  try{await this.loading;while(this.busy&&!this.gone)await new Promise(done=>setTimeout(done,60));if(this.gone||this.controller?.renumberSlot?.(this.plugin))return;this.body.inert=true;await this.load();}finally{this.rebinding=false;this.body.inert=false;}
 }
 /** Gone from the screen at the click; back again when Freestyle could not remove it. */
 async leave(){this.element.hidden=true;try{await this.panel.deps.remove(this);}finally{this.element.hidden=false;}}
 frame(){
  const name=this.plugin.name||'Effect',hue=this.look?.hue||(typeOf(this.plugin)==='native-graphic-eq'?'taupe':'');this.element.dataset.skin=hue?'pedal':'panel';this.element.dataset.hue=hue;if(hue){const [card,dots]=PEDAL_COLORS[hue];this.element.style.setProperty('--pedal',card);this.element.style.setProperty('--pedal-dots',dots);}if(this.look)this.element.style.setProperty('--w',`${this.look.width}px`);this.element.setAttribute('aria-label',name);
  this.element.innerHTML=`<header class="tl-fxc-head"><button type="button" class="tl-fxc-collapse" aria-label="Collapse ${esc(name)}" title="Collapse">${ICON.back}</button><button type="button" class="tl-fxc-power" role="switch" aria-label="${esc(name)} on"></button><b class="tl-fxc-title" title="${esc(name)}">${pluginArtImage(this.plugin)}${esc(name)}</b><button type="button" class="tl-fxc-info" aria-label="About ${esc(name)}" title="About this effect">${ICON.info}</button><button type="button" class="tl-fxc-remove" aria-label="Remove ${esc(name)}" title="Remove">${ICON.close}</button></header><div class="tl-fxc-body"></div>`;
  this.body=this.element.querySelector('.tl-fxc-body');const on=(selector,run)=>this.element.querySelector(selector).addEventListener('click',event=>{event.stopPropagation();run(event);});
  on('.tl-fxc-collapse',()=>{this.collapsed=!this.collapsed;this.paintHead();});on('.tl-fxc-power',()=>this.panel.run(()=>this.panel.deps.bypass(this)));on('.tl-fxc-remove',()=>this.panel.run(()=>this.leave()));on('.tl-fxc-info',()=>this.toggleInfo());
  this.element.querySelector('.tl-fxc-head').addEventListener('contextmenu',event=>{event.preventDefault();event.stopPropagation();this.panel.deps.slotMenu?.(event,this);});
  this.element.addEventListener('click',()=>{if(this.collapsed){this.collapsed=false;this.paintHead();}});
  this.paintHead();this.message('Reading its controls…');
 }
 paintHead(){
  const power=this.element.querySelector('.tl-fxc-power'),on=this.plugin.bypassed!==true;power.setAttribute('aria-checked',String(on));power.title=on?'Turn off':'Turn on';power.disabled=!!this.chainBusy;this.element.querySelector('.tl-fxc-remove').disabled=!!this.chainBusy;
  this.element.classList.toggle('is-off',!on);this.element.classList.toggle('is-collapsed',this.collapsed);const collapse=this.element.querySelector('.tl-fxc-collapse');collapse.setAttribute('aria-expanded',String(!this.collapsed));collapse.title=this.collapsed?'Expand':'Collapse';
 }
 toggleInfo(){
  const open=this.element.querySelector('.tl-fxc-about');if(open)return open.remove();const about=this.doc.createElement('div');about.className='tl-fxc-about';about.innerHTML=`<p>${esc(this.about)}</p><p>Drag a control up or down. Hold Shift for fine steps, double-click to reset, right-click for more.</p><button type="button">${ICON.open}<span>All parameters</span></button>`;
  about.querySelector('button').addEventListener('click',event=>{event.stopPropagation();about.remove();this.panel.run(()=>this.panel.deps.open(this));});this.element.append(about);
 }
 message(text,{retry=false}={}){this.body.innerHTML=`<p class="tl-fxc-note" role="status">${esc(text)}${retry?' <button type="button">Try again</button>':''}</p>`;if(retry)this.body.querySelector('button').addEventListener('click',()=>this.load());}
 // ── reading
 async load(){
  if(this.loading)return this.loading;const run=(async()=>{
   try{
    if(!hasCard(this.plugin)){this.state='ready';this.renderPlugin();return;}
    if(isEq(this.plugin)&&!eqRow(this.row)){this.state='ready';this.renderPlugin();return;}
    // Bound to the project and track of this moment, before any wait: a card left behind never reads for the next one.
    if(isEq(this.plugin))this.eq=this.panel.deps.eq(this);else this.controller=this.panel.deps.controller(this);
    await this.panel.deps.idle?.();if(this.gone)return;
    if(this.eq){const read=this.eq.load();if(!this.eq.bands?.length)await read;if(this.gone)return;this.eq.addEventListener?.('change',()=>this.paintEq?.());this.state='ready';this.renderEqSlot();await read;return;}
    await this.panel.deps.read(this.controller,this.plugin);if(this.gone)return;this.state='ready';this.learn();this.render();
   }catch(error){if(this.gone)return;this.state='error';this.panel.deps.log?.('effect-card-read',{message:String(error?.message||error).slice(0,160),code:error?.code??null});this.message(`Its controls could not be read. ${error?.message||''}`.trim(),{retry:true});}
  })();this.loading=run.finally(()=>{this.loading=null;});return this.loading;
 }
 /** Somebody else (or Undo) changed this slot: read its values again, never under the pointer. */
 async reread(){
  if(this.gone||this.loading||this.state!=='ready'||!hasCard(this.plugin))return;if(this.busy||this.controller?.parameterWriting){this.panel.later(this);return;}
  try{if(this.eq){await this.eq.load();this.paintEq?.();}else{await this.panel.deps.refresh(this.controller);if(this.moduleEq&&!this.moduleEq.drag)await this.moduleEq.load().then(()=>this.paintEq?.(),()=>{});if(!this.gone){this.learn();this.paint();}}}catch(error){this.panel.deps.log?.('effect-card-reread',{message:String(error?.message||error).slice(0,160)});}
 }
 /** Names of pick-one settings, as Freestyle words them. */
 learn(){for(const row of this.controller.parameters){const control=this.controller.parameterControl(row);if(control&&discrete(control)&&named(row.display))this.labels.set(`${row.id}:${control.value}`,named(row.display));}}
 // ── writing
 sendLive(parameter,value){
  if(this.chainBusy||this.panel.deps.undoing?.())return;// the slots are moving, or an Undo is being carried out: the release saves the value
  if(this.controller.liveParameter(this.plugin,parameter.index,value)!=='unavailable')return;
  // No realtime channel for this control: save the newest value every so often while it moves.
  parameter.next=value;if(parameter.timer)return;parameter.timer=setTimeout(()=>{parameter.timer=null;if(parameter.before!==null&&!this.gone)Promise.resolve(this.controller.queueParameter(this.plugin,parameter.index,parameter.next)).catch(()=>{});},160);
 }
 /** What was turned is saved; `pairs` [[parameter,value]] of one gesture are one Undo step. */
 async commit(pairs){
  const changes=[];for(const [parameter,wanted]of pairs){const value=this.tuner&&Number.isFinite(wanted)?tunerStop(parameter.name,wanted):wanted,before=parameter.before??parameter.value;clearTimeout(parameter.timer);parameter.timer=null;parameter.before=null;parameter.shown=null;
   if(!Number.isFinite(value)){this.editing.delete(parameter);parameter.paint();continue;}const token=++parameter.busy;this.editing.add(parameter);changes.push({parameter,token,index:parameter.index,id:parameter.id,name:parameter.name,form:parameter.control?.form,before,value});}
  if(!changes.length)return;const {deps}=this.panel;
  try{
   await deps.turns.save({controller:this.controller,changes,repaint:()=>this.paint(),send:async()=>{
    // An add, move or removal that is still running decides which slot this effect ends up in.
    await deps.settled?.(this);this.controller.renumberSlot?.(this.plugin);
    await Promise.all(changes.map(({parameter,index,value})=>{this.controller.liveParameter(this.plugin,index,value,{flush:true});if(!(this.controller.parameterWriteValue?.(index)===undefined&&parameter.control?.value===value))return this.controller.queueParameter(this.plugin,index,value);}));this.learn();
   },record:({changes:steps,place,scope})=>deps.record?.(this,steps.map(({index,id,name,form,before,value})=>({index,id,name,form,before,after:value})),{place,scope})});
  }catch(error){if(!this.gone&&error?.name!=='AbortError')deps.fail(error);}
  finally{for(const {parameter,token}of changes)if(token===parameter.busy&&parameter.before===null){this.editing.delete(parameter);}this.paint();}
 }
 // ── drawing
 item(row){const control=this.controller.parameterControl(row);if(!control)return null;let parameter=this.parameters.get(row.index);if(!parameter)this.parameters.set(row.index,parameter=new Parameter(this,row));return{id:isNativeEffect(this.plugin)?row.id:slug(row.name),name:row.name,control,parameter};}
 paint(){for(const parameter of this.parameters.values())parameter.paint();this.paintGraph?.();}
 render(){
  this.paintGraph=null;this.paintEq=null;for(const parameter of this.parameters.values())parameter.views.clear();
  const items=this.controller.parameters.map(row=>this.item(row)).filter(Boolean);if(!items.length){this.message('This effect has no adjustable controls.');return;}
  const layout=effectLayout(items),shape=name=>{this.element.dataset.shape=name;};this.layout=layout;this.body.replaceChildren();this.graphs=[];
  if(layout.modules){
   const focus=FOCUSED.has(this.lookName)&&layout.modules.find(module=>module.items.length&&module.enabled.parameter.value>=.5);
   if(focus){this.drawLook(this.look,this.stripped(focus),this.body);shape(this.look.kind);}else{shape('modules');this.renderModules(layout);}
  }else if(layout.faders){shape('faders');this.body.append(this.faderBank(layout.faders));const foot=layout.rest.map(item=>this.knob(item,{size:'t'}));this.section('tl-fxc-foot',foot);this.body.insertAdjacentHTML('beforeend',`<svg class="tl-pattern" viewBox="0 0 300 ${PATTERN_HEIGHT}" aria-hidden="true">${patternMarkup('diamonds',300)}</svg>`);}
  else if(layout.multiband){shape('multiband');const knobs=layout.rest.filter(item=>!discrete(item.control));this.multiband({multiband:layout.multiband,knobs,choices:layout.rest.filter(item=>!knobs.includes(item))});}
  else if(layout.eq){shape('eq');const knobs=layout.rest.filter(item=>!discrete(item.control));this.bandEq({eq:layout.eq,knobs,choices:layout.rest.filter(item=>!knobs.includes(item))});}
  else{const look=this.look||{kind:'panel',width:null,rows:[]};this.drawLook(look,layout.rest,this.body);shape(look.kind);}
  this.paint();
 }
 stripped(module){return module.items.map(item=>({...item,id:item.id.slice(module.prefix.length)}));}
 // ── a look (tl-effect-looks.js)
 drawLook(look,items,host){
  const placed=placeControls(look,items),extra=placed.extra,wide=item=>discrete(item.control)&&!isSwitch(item.control);
  // Whatever the look does not name goes below: settings first, then knobs, five in a row.
  const more=[...extra.filter(wide),...extra.filter(item=>!wide(item))].map(item=>({item,label:item.name,size:look.kind==='pedal'?'c':discrete(item.control)?isSwitch(item.control)?'s':'d':'t'}));
  const rows=[...placed.rows];while(more.length)rows.push(more.splice(0,5));
  const width=Math.max(look.width||0,...look.width&&!extra.length?[]:rows.map(row=>32+row.reduce((sum,cell)=>sum+({d:132,s:90,c:76,m:92}[cell.size]||(look.kind==='line'?92:74)),0)));if(host===this.body)this.element.style.setProperty('--w',`${Math.max(170,width)}px`);
  if(look.kind==='line'&&placed.main)return this.drawLine(look,placed,rows,host,host===this.body?width:null);
  if(look.kind==='pedal')host.insertAdjacentHTML('beforeend',`<svg class="tl-pattern" viewBox="0 0 ${width} ${PATTERN_HEIGHT}" aria-hidden="true">${patternMarkup(look.pattern,width)}</svg>`);
  const box=this.doc.createElement('div');box.className=`tl-rows${look.values?' with-values':''}`;box.dataset.rows=String(rows.length);
  for(const row of rows){const line=this.doc.createElement('div');line.className='tl-row';line.dataset.count=String(row.length);if(look.gap)line.style.setProperty('--gap',`${look.gap}px`);line.append(...row.map(cell=>this.cell(cell,look)));box.append(line);}
  host.append(box);
 }
 cell(cell,look){return cell.size==='d'?this.pick(cell,look?.stops?.[cell.id]):cell.size==='s'?this.choice(cell.item,{label:cell.label}):this.knob(cell.item,cell);}
 /** One large control as a line across a drawing; its other controls are small sliders below. */
 drawLine(look,placed,rows,host,width){
  const two=rows.length>1,height=two?100:132,inset=16,travel=height-32,box=this.doc.createElement('div'),{parameter}=placed.main.item,id=`tl-art-${Math.random().toString(36).slice(2,9)}`;box.className='tl-visual';box.style.setProperty('--h',`${height}px`);
  box.innerHTML=`<svg class="tl-art" aria-hidden="true"></svg><span class="tl-line"><small></small><b>${esc(placed.main.label)}${ICON.updown}</b></span>`;host.append(box);
  const art=box.querySelector('svg'),value=box.querySelector('small'),cells=rows.flat(),w=width||390;art.setAttribute('viewBox',`0 0 ${w} ${height}`);this.bind(box,placed.main.item,{pixels:travel});
  const paint=()=>{const at=toPosition(parameter.control,parameter.value),y=inset+(1-at)*travel;box.style.setProperty('--y',`${y.toFixed(1)}px`);value.textContent=plainValue(parameter.control,parameter.value);art.innerHTML=ARTS[look.art]({w,h:height,c:look.accent,at,y,id,values:Object.fromEntries(cells.map(cell=>[cell.item.id,cell.item.parameter.value]))});};
  box.style.setProperty('--line-accent',look.accent);host.style.setProperty('--line-accent',look.accent);parameter.views.add(paint);if(look.art==='dots'||look.art==='sway')for(const cell of cells)cell.item.parameter.views.add(paint);
  const minis=this.doc.createElement('div');minis.className='tl-minis';for(const row of rows){const line=this.doc.createElement('div');line.className='tl-mini-row';line.append(...row.map(cell=>discrete(cell.item.control)?this.pick(cell,null,{mini:true}):this.mini(cell)));minis.append(line);}host.append(minis);
 }
 mini({item,label}){
  const box=this.doc.createElement('div');box.className='tl-mini';box.innerHTML=`<i></i><b>${esc(label)}</b><span></span>`;const text=box.lastElementChild;this.bind(box,item,{pixels:120});item.parameter.views.add(()=>{text.textContent=item.parameter.control.form==='physical'?plainValue(item.parameter.control,item.parameter.value):item.parameter.text;});return box;
 }
 /** Label above, value below; the browser's own list opens on a click. `stops` limits a number to a few values. */
 pick({item,label},stops=null,{mini=false}={}){
  const {parameter}=item,box=this.doc.createElement('label');box.className=`tl-pick${mini?' is-mini':''}`;box.innerHTML=`<b>${esc(label)}</b><span></span>${ICON.down}<select aria-label="${esc(item.name)}"></select>`;const select=box.querySelector('select'),text=box.querySelector('span');let drawn='';
  const options=()=>stops?[...new Set([...stops,parameter.value])].sort((a,b)=>a-b).map(value=>[value,plainValue(parameter.control,value)]):parameter.choices;
  parameter.views.add(()=>{const list=options(),markup=list.map(([value,name])=>`<option value="${value}">${esc(name)}</option>`).join('');if(markup!==drawn){drawn=markup;select.innerHTML=markup;}select.value=String(parameter.value);text.textContent=list.find(([value])=>value===parameter.value)?.[1]??parameter.text;});
  select.addEventListener('change',()=>{parameter.set(Number(select.value));select.blur();});box.addEventListener('contextmenu',event=>{event.preventDefault();event.stopPropagation();this.panel.deps.parameterMenu?.(event,this,parameter);});return box;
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
 knob(item,{label=item.name,size='t',dots=false,signs=false}={}){
  const box=this.doc.createElement('div');box.className='tl-knob';box.dataset.size=size;if(dots)box.dataset.dots=signs?'signs':'plain';const {min,max}=item.control,center=min<0&&max>0?toPosition(item.control,0):0;box.dataset.origin=center?'center':'start';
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
 graph(className,width,height,host=this.body){const svg=this.doc.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox',`0 0 ${width} ${height}`);svg.setAttribute('class','tl-graph '+className);host.append(svg);return svg;}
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
 eqGraph({bands,range,move,commit,select,selected,menu,host=this.body}){
  const width=420,height=150,low=20,high=20000,svg=this.graph('tl-graph-eq',width,height,host),x=value=>Math.log(clamp(value,low,high)/low)/Math.log(high/low)*width,y=gain=>height/2-gain/range*(height/2-10);
  svg.innerHTML=`<path class="grid" d="${[50,100,200,500,1000,2000,5000,10000].map(value=>`M${x(value).toFixed(1)} 0V${height}`).join('')}M0 ${y(range/2)}H${width}M0 ${y(-range/2)}H${width}"/><path class="zero" d="M0 ${height/2}H${width}"/>${[100,1000,10000].map(value=>`<text class="tick" x="${x(value)}" y="${height-3}">${hz(value)}</text>`).join('')}<svg width="${width}" height="${height}"><path class="area"/><path class="line"/></svg>${bands().map((_,index)=>`<g class="point" data-point="${index}"><circle r="8"/><text>${index+1}</text></g>`).join('')}`;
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
  paint=this.eqGraph({bands:all,range:Math.max(18,eq.bands[0].fields.gain_db.control.max),selected:()=>this.band,select,move:(index,patch)=>write(index,patch),commit:index=>this.commit(Object.values(eq.bands[index].fields).filter(item=>item.parameter.before!==null).map(item=>[item.parameter,item.parameter.shown]))});this.paintGraph=paint;
  this.body.append(row);select(this.band);this.section('tl-fxc-choices',choices.map(item=>this.choice(item)));
 }
 /** The EQ slot keeps its bands outside the parameter list (getLaneEq / setLaneEqBand). */
 renderEqSlot(eq=this.eq,host=this.body){
  const row=this.doc.createElement('div'),fail=error=>this.panel.deps.fail(error),shown=()=>eq.bands.map(band=>({...band,frequency_hz:eqDisplayFrequency(band)}));row.className='tl-bandrow';host.replaceChildren();if(host===this.body){this.element.dataset.shape='eq';if(EQ_KNOBS[this.lookName]&&this.renderEqKnobs(eq))return;this.element.style.setProperty('--w','452px');}
  const commit=(index,patch={})=>Promise.resolve(eq.commit(index,patch)).catch(fail),ready=(index,patch)=>({frequency_hz:shown()[index].frequency_hz,...patch,enabled:patch.enabled??true});
  const graph=this.eqGraph({host,bands:shown,range:18,selected:()=>this.band,select:index=>{this.band=index;rowPaint(true);graph();},move:(index,patch)=>{eq.preview(index,ready(index,patch));this.paintEq();},commit:index=>commit(index)});
  let drawn=null;const views=[];
  const fake=(key,label,min,max,step,unit)=>{// the same knob, fed by the band instead of a parameter row
   const control={form:'physical',min,max,step,unit},parameter={views:new Set(),name:`Band ${this.band+1} ${label}`,before:null,get control(){return{...control,value:shown()[card.band][key]};},get value(){return shown()[card.band][key];},get text(){return key==='q'?String(Number(this.value.toFixed(2))):shortValue(control,this.value);},resetValue:key==='gain_db'?0:null,preview:value=>{eq.preview(card.band,ready(card.band,{[key]:value}));card.paintEq();},commit:()=>commit(card.band),set:value=>{eq.preview(card.band,ready(card.band,{[key]:value}));card.paintEq();return commit(card.band);}},card=this;
   const node=this.knob({id:key,name:parameter.name,control,parameter},{label});views.push(()=>{for(const view of parameter.views)view();});return node;};
  const rowPaint=force=>{const band=eq.bands[this.band];if(force||drawn!==this.band){drawn=this.band;views.length=0;row.innerHTML=`<b class="tl-bandrow-n">${this.band+1}</b><button type="button" class="tl-fxc-power" role="switch" aria-label="Band ${this.band+1} on"></button><span class="tl-step"><button type="button" aria-label="Previous shape">${ICON.back}</button><output></output><button type="button" aria-label="Next shape">${ICON.back}</button></span>`;const [power,previous,next]=row.querySelectorAll('button'),go=way=>{const at=EQ_BAND_TYPES.indexOf(eq.bands[this.band].type),type=EQ_BAND_TYPES[(at+way+EQ_BAND_TYPES.length)%EQ_BAND_TYPES.length];commit(this.band,ready(this.band,{type}));this.paintEq();};power.addEventListener('click',()=>{commit(this.band,ready(this.band,{enabled:!eq.bands[this.band].enabled}));this.paintEq();});previous.addEventListener('click',()=>go(-1));next.addEventListener('click',()=>go(1));row.append(fake('gain_db','Gain',...EQ_LIMITS.gain,.1,'dB'),fake('frequency_hz','Freq',...EQ_LIMITS.frequency,1,'Hz'),fake('q','Width',...EQ_LIMITS.q,.01,''));}
   row.querySelector('.tl-fxc-power').setAttribute('aria-checked',String(!!band.enabled));row.querySelector('output').textContent=eqTypeLabel(band.type);for(const view of views)view();};
  this.paintEq=()=>{graph();rowPaint(false);};host.append(row);this.band=clamp(this.band,0,eq.bands.length-1);this.paintEq();
 }
 renderModules(layout){
  const {modules}=layout,active=modules.filter(module=>module.enabled.parameter.value>=.5);if(!modules.some(module=>module.prefix===this.module))this.module=(active[0]||modules[0]).prefix;
  const tabs=this.doc.createElement('div');tabs.className='tl-modules';tabs.setAttribute('role','tablist');const host=this.doc.createElement('div');host.className='tl-module';this.body.append(tabs,host);
  const show=()=>{const current=modules.find(module=>module.prefix===this.module);this.paintEq=null;for(const item of current.items)item.parameter.views.clear();host.replaceChildren();host.dataset.module=current.prefix;for(const tab of tabs.children)tab.setAttribute('aria-selected',String(tab.dataset.module===this.module));
   if(!current.items.length)return this.showModuleEq(host);
   const items=this.stripped(current);this.drawLook(moduleLook(current.prefix)||{kind:'panel',width:390,rows:[]},items,host);for(const item of current.items)item.parameter.paint();};
  for(const module of modules){const tab=this.doc.createElement('div');tab.className='tl-module-tab';tab.dataset.module=module.prefix;tab.setAttribute('role','tab');tab.tabIndex=0;tab.innerHTML=`<button type="button" class="tl-fxc-power" role="switch" aria-label="${esc(module.label)} on"></button><span>${esc(module.label)}</span>`;const power=tab.querySelector('button');power.addEventListener('click',event=>{event.stopPropagation();const parameter=module.enabled.parameter;parameter.set(parameter.value>=.5?0:1);});const pick=()=>{this.module=module.prefix;show();};tab.addEventListener('click',pick);tab.addEventListener('keydown',event=>{if(event.target===tab&&['Enter',' '].includes(event.key)){event.preventDefault();pick();}});module.enabled.parameter.views.add(()=>{const on=module.enabled.parameter.value>=.5;power.setAttribute('aria-checked',String(on));tab.classList.toggle('on',on);});tabs.append(tab);}
  show();this.paint();
 }
 /** The EQ of a multi-effect keeps its bands where an EQ slot does. */
 async showModuleEq(host){
  if(!eqRow(this.row)){host.innerHTML='<p class="tl-fxc-note">This EQ can be edited on a track or a bus.</p>';return;}
  host.innerHTML='<p class="tl-fxc-note" role="status">Reading the EQ…</p>';
  try{if(!this.moduleEq){this.moduleEq=this.panel.deps.eq(this);await this.moduleEq.load();this.moduleEq.addEventListener?.('change',()=>this.paintEq?.());}if(this.gone||host.dataset.module!=='eq_'||!host.isConnected&&this.element.isConnected)return;this.renderEqSlot(this.moduleEq,host);}
  catch(error){this.moduleEq=null;if(this.gone)return;host.innerHTML='<p class="tl-fxc-note" role="status"></p>';host.firstElementChild.textContent=`The EQ could not be read. ${error?.message||''}`.trim();const again=this.doc.createElement('button');again.type='button';again.textContent='Try again';again.addEventListener('click',()=>this.showModuleEq(host));host.firstElementChild.append(again);}
 }
 /** The enabled bands of an EQ slot as knobs: low / mid / high, or high pass, one bell and low pass, or one filter. */
 renderEqKnobs(eq){
  const on=eq.bands.map((band,index)=>({...band,index})).filter(band=>band.enabled),of=pattern=>on.find(band=>pattern.test(band.type)),name=this.lookName,card=this,fail=error=>this.panel.deps.fail(error);
  const low=of(/low_shelf/),bell=of(/bell|proportional/),high=of(/high_shelf/),highpass=of(/high_pass/),lowpass=of(/low_pass/),views=[];
  const cell=(band,key,label,size,dots='')=>{const [min,max]=EQ_LIMITS[key==='gain_db'?'gain':key==='q'?'q':'frequency'],control={form:'physical',min,max,step:key==='gain_db'?.1:key==='q'?.01:1,unit:key==='gain_db'?'dB':key==='q'?'':'Hz'},read=()=>key==='frequency_hz'?eqDisplayFrequency(eq.bands[band.index]):eq.bands[band.index][key],write=value=>{eq.preview(band.index,{frequency_hz:eqDisplayFrequency(eq.bands[band.index]),[key]:value,enabled:true});card.paintEq();},commit=()=>Promise.resolve(eq.commit(band.index,{})).catch(fail);
   const parameter={views:new Set(),name:label,before:null,get control(){return{...control,value:read()};},get value(){return read();},get text(){return key==='q'?String(Number(read().toFixed(2))):shortValue(control,read());},resetValue:key==='gain_db'?0:null,preview:write,commit,set:value=>{write(value);return commit();}};
   views.push(()=>{for(const view of parameter.views)view();});return this.knob({id:key,name:label,control,parameter},{label,size,dots:!!dots,signs:dots==='+'});};
  let rows=null,extra='';
  if(name==='eq-three'&&low&&bell&&high)rows=[[cell(low,'gain_db','Low','c'),cell(bell,'gain_db','Mid','c'),cell(high,'gain_db','High','c')],[cell(bell,'frequency_hz','Mid Sweep','t')]];
  else if(name==='eq-easy'&&highpass&&bell&&lowpass){rows=[[cell(highpass,'frequency_hz','High Pass','c'),cell(bell,'gain_db','Gain','t'),cell(bell,'frequency_hz','Frequency','c','.'),cell(bell,'q','Width','t'),cell(lowpass,'frequency_hz','Low Pass','c')]];extra='<svg class="tl-eq-marks" viewBox="0 0 448 24" aria-hidden="true"><path d="M58 16l4-12h9M217 16c3 0 3-12 7-12s4 12 7 12M377 4h9l4 12"/><path class="dim" d="M112 18V10H209M239 10H344V18"/></svg>';}
  else if(name==='filter'&&on[0])rows=[[cell(on[0],'frequency_hz','Frequency','c','+')],[cell(on[0],'q','Resonance','t'),cell(on[0],'gain_db','Gain','t')]];
  if(!rows)return false;this.element.style.setProperty('--w',`${EQ_KNOBS[name].width}px`);this.element.dataset.shape='panel';
  const box=this.doc.createElement('div');box.className='tl-rows';box.innerHTML=extra;for(const row of rows){const line=this.doc.createElement('div');line.className='tl-row';line.dataset.count=String(row.length);line.append(...row);box.append(line);}this.body.append(box);this.paintEq=()=>{for(const view of views)view();};this.paintEq();return true;
 }
 renderPlugin(){this.element.dataset.shape='plugin';this.body.innerHTML=`<button type="button" class="tl-fxc-open"><span aria-hidden="true">${esc((this.plugin.name||'?').trim().slice(0,1).toUpperCase())}${pluginArtImage(this.plugin)}</span><b>${esc(this.plugin.name||'Plug-in')}</b><small>Open its window</small></button>`;this.body.firstElementChild.addEventListener('click',event=>{event.stopPropagation();this.panel.run(()=>this.panel.deps.open(this));});}
 destroy(){this.gone=true;this.leaveViews?.();for(const parameter of this.parameters.values())clearTimeout(parameter.timer);this.element.remove();}
}

/**
 * @param {object} deps
 * controller(card), read(controller,plugin), refresh(controller)   parameter access for one slot
 * eq(card)                                                          LaneEqController for an EQ slot
 * bypass(card), remove(card), open(card), add(event)                slot actions
 * turns · undoing()       knob-turns.js, and whether an Undo is being carried out
 * record(card,changes,{place,scope})                                              one Undo step per gesture
 * parameterMenu(event,card,parameter), slotMenu(event,card)         context menus
 * mixer(row) → {gain,pan} each {value,known,enabled} · mix.preview / mix.commit(row,control,before,value)
 */
export class EffectsPanel{
 constructor(deps){this.deps={fail:error=>console.error(error),log:()=>{},turns:createKnobTurns(),...deps};this.doc=deps.document||globalThis.document;this.cards=new Map();this.key=null;this.signatures=new Map();this.root=this.doc.createElement('div');this.root.className='tl-fxp';watchPluginArt(this.root);this.root.innerHTML=`<div class="tl-fxp-cards"></div><aside class="tl-fxp-mix"></aside><svg class="tl-fxp-defs" width="0" height="0" aria-hidden="true"><defs><linearGradient id="tl-knob-shade" x1="0" y1="0" x2="0" y2="1"><stop offset=".15" stop-color="#fff"/><stop offset="1" stop-color="#9a9a9a"/></linearGradient></defs></svg>`;this.list=this.root.children[0];this.mixHost=this.root.children[1];this.addButton=this.doc.createElement('button');this.addButton.type='button';this.addButton.className='tl-fxp-add';this.addButton.innerHTML=`${ICON.plus}<span>Add Effect</span>`;this.addButton.addEventListener('click',event=>{const anchor=event.currentTarget;this.run(()=>this.deps.add({currentTarget:anchor}));});}
 run(task){return Promise.resolve().then(task).catch(this.deps.fail);}
 /** The drawer is about to rewrite its HTML: keep the scroll position and the keyboard focus for the next render. */
 hold(){if(!this.root.isConnected)return;const active=this.doc.activeElement;this.held={left:this.list.scrollLeft,focus:this.root.contains(active)?active:null};}
 /** Repaint for the selected track. Cards of the same slots are kept, so nothing reloads or jumps. */
 render(host,{key,row,c,plugins=[],busy=false,reading=false,ready=true,signature=()=>''}){
  if(key!==this.key){for(const card of this.cards.values())card.destroy();this.cards.clear();this.signatures.clear();this.key=key;this.mixer=null;}
  const live=plugins.filter(plugin=>Number.isInteger(plugin.index)&&plugin.index>=0&&!plugin.pending&&instanceOf(plugin)),waiting=plugins.filter(plugin=>!live.includes(plugin)),wanted=new Set(live.map(instanceOf));
  // While the chain is read again its rows come without a slot number: a card on screen waits for it instead of starting over.
  const slotOf=plugin=>instanceOf(plugin)??plugin?.pluginKey??null,resting=new Set(waiting.map(slotOf).filter(id=>id&&this.cards.has(id)));
  for(const [id,card]of this.cards)if(!wanted.has(id)&&!resting.has(id)){card.destroy();this.cards.delete(id);this.signatures.delete(id);}
  const nodes=[],fresh=[];
  for(const plugin of plugins){
   if(!live.includes(plugin)){if(resting.has(slotOf(plugin)))nodes.push(this.cards.get(slotOf(plugin)).element);else fresh.push(plugin);continue;}
const id=instanceOf(plugin),mark=signature(plugin);let card=this.cards.get(id);const context={plugin,row,c,chainBusy:busy};if(!card){card=new EffectCard(this,context);this.cards.set(id,card);this.signatures.set(id,mark);card.load();}else{card.update(context);if(this.signatures.get(id)!==mark){this.signatures.set(id,mark);this.later(card);}}nodes.push(card.element);}
  const note=fresh.length||reading&&!nodes.length?this.placeholder(fresh):null;if(note)nodes.push(...note);this.addButton.disabled=!ready;nodes.push(this.addButton);
  // Only move nodes that are out of place: re-attaching a card would cut its keyboard focus.
  nodes.forEach((node,index)=>{if(this.list.children[index]!==node)this.list.insertBefore(node,this.list.children[index]||null);});while(this.list.children.length>nodes.length)this.list.lastElementChild.remove();
  this.renderMix(row);if(this.root.parentElement!==host)host.append(this.root);const held=this.held;this.held=null;if(held){this.list.scrollLeft=held.left;if(held.focus&&this.root.contains(held.focus)&&this.doc.activeElement!==held.focus)held.focus.focus({preventScroll:true});}
 }
 /** Show the end of the row, where a new card appears. */
 reveal(){this.list.scrollTo({left:this.list.scrollWidth,behavior:'smooth'});}
 placeholder(waiting){return(waiting.length?waiting:[{name:''}]).map(plugin=>{const box=this.doc.createElement('article');box.className='tl-fxc is-waiting';box.setAttribute('aria-busy','true');box.innerHTML=`<header class="tl-fxc-head"><b class="tl-fxc-title">${pluginArtImage(plugin)}${esc(plugin.name||'')}</b></header><div class="tl-fxc-body"></div>`;return box;});}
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
