/** The Instrument tab of the bottom panel: a playable keyboard for the selected instrument track, its patches, scale and Smart
 * Keys, with Smart Chords and the arpeggiator beside it. Notes go through InstrumentPlayer, patches through PatchDeck. */
import {typingCode} from './logic-typing.js';
import {pluginArtImage,watchPluginArt} from './tl-plugin-art.js';
import {InstrumentPlayer,TrackSettings} from './tl-instrument-player.js';
import {ARP_STYLES,KEY_LABELS,KEY_STEPS,OCTAVES,ROOTS,SCALES,inScale,pianoKeys,pitchClassName,pitchName,rateFromSlider,scaleOf,sliderFromRate,smartKeyLabel,smartKeys,typedPitch} from './tl-music.js';

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
const svg=(body,size=16)=>`<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
export const INSTRUMENT_ICON=svg('<path d="M4 19V7a3 3 0 0 1 3-3h1.500C12 4 11.500 7.500 13 9.500s7 1.500 7 5.500v4z"/><path d="M4 14.500h16M9 14.500V19M14.500 14.500V19"/>');
const I={close:svg('<path d="M5 5l14 14M19 5 5 19"/>'),left:svg('<path d="m14.500 6-6 6 6 6"/>'),right:svg('<path d="m9.500 6 6 6-6 6"/>'),down:svg('<path d="m6 9.500 6 6 6-6"/>'),minus:svg('<path d="M5 12h14"/>'),plus:svg('<path d="M12 5v14M5 12h14"/>'),
 shift:svg('<path d="M12 4 4.500 12H9v7h6v-7h4.500z"/>'),keys:svg('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v9M15 4v9M9 13v7M15 13v7" />'),more:svg('<path d="M12 5v.01M12 12v.01M12 19v.01" stroke-width="3.200"/>'),info:svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.800v.01"/>'),check:svg('<path d="m5 12.500 4.500 4.500L19 7.500"/>'),search:svg('<circle cx="11" cy="11" r="6"/><path d="m15.500 15.500 4 4"/>')};
const STYLE_ICONS={Up:'<path d="M6 18 18 6M10 6h8v8"/>',Down:'<path d="M6 6l12 12M18 10v8h-8"/>','Up And Down':'<path d="M3 17 9 6l6 11 6-11"/>','Down And Up':'<path d="M3 7l6 11L15 7l6 11"/>',Random:'<path d="M3 7h4l9 10h5M3 17h4l3-3.500M13 10.200 16 7h5M18.500 4.500 21 7l-2.500 2.500M18.500 14.500 21 17l-2.500 2.500"/>',Repeat:'<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="4"/>'};
const CHORD_HELP='Smart Chords turns every key into a chord that fits the scale. Move across the pad for the chord’s spread, up for richer chords; click it to hold that setting. Strum plays the notes one after another, upwards or downwards.';
const ARP_HELP='The arpeggiator plays the held notes one after another. Choose their order, how fast they come and how long each one lasts. Swing moves every second note later.';
const NEED_SCALE=new Set(['major','minor']),WHITE=50;

/** A slider or knob: drag, arrow keys, double-click for the usual value. */
function control(doc,{kind,label,value,reset,origin=0,text,onInput}){
 const el=doc.createElement('div');el.className=`tl-in-${kind}`;el.tabIndex=0;el.setAttribute('role','slider');el.setAttribute('aria-label',label);el.setAttribute('aria-valuemin','0');el.setAttribute('aria-valuemax','100');
 el.innerHTML=kind==='knob'?`<svg viewBox="0 0 48 48" aria-hidden="true"><path class="track" d="M11.300 36.700a18 18 0 1 1 25.400 0" pathLength="100"/><path class="fill" d="M11.300 36.700a18 18 0 1 1 25.400 0" pathLength="100"/><g class="hand"><circle cx="24" cy="24" r="12"/><path d="M24 14v6"/></g></svg><b></b><span>${esc(label)}</span>`:'<i class="track"><i class="fill"></i><i class="dot"><output></output></i></i>';
 let at=value,start=null;const out=el.querySelector(kind==='knob'?'b':'output');
 const paint=()=>{const words=text(at);out.textContent=words;el.setAttribute('aria-valuenow',String(Math.round(at*100)));el.setAttribute('aria-valuetext',words);
  if(kind==='knob'){el.querySelector('.fill').style.strokeDasharray=`${at*100} 200`;el.querySelector('.hand').style.transform=`rotate(${-135+at*270}deg)`;}
  else{el.querySelector('.dot').style.left=`${at*100}%`;const fill=el.querySelector('.fill');fill.style.left=`${Math.min(at,origin)*100}%`;fill.style.width=`${Math.abs(at-origin)*100}%`;}};
 const set=next=>{next=Math.max(0,Math.min(1,next));if(next===at)return;at=next;onInput(at);paint();};
 el.addEventListener('pointerdown',event=>{if(event.button)return;event.preventDefault();el.setPointerCapture(event.pointerId);el.classList.add('dragging');start={x:event.clientX,y:event.clientY,at};if(kind==='slider'){const box=el.firstElementChild.getBoundingClientRect();set((event.clientX-box.left)/box.width);}});
 el.addEventListener('pointermove',event=>{if(!start)return;if(kind==='slider'){const box=el.firstElementChild.getBoundingClientRect(),next=(event.clientX-box.left)/box.width;set(origin&&Math.abs(next-origin)<.02?origin:next);}else set(start.at+(start.y-event.clientY+event.clientX-start.x)/(event.shiftKey?600:150));});
 const end=()=>{start=null;el.classList.remove('dragging');};el.addEventListener('pointerup',end);el.addEventListener('pointercancel',end);el.addEventListener('dblclick',()=>set(reset));
 el.addEventListener('keydown',event=>{const step={ArrowUp:.05,ArrowRight:.05,ArrowDown:-.05,ArrowLeft:-.05}[event.key];if(!step)return;event.preventDefault();event.stopPropagation();set(at+step);});
 paint();return{el,put(next){if(start||next===at)return;at=next;paint();}};
}

/**
 * @param {object} deps
 * target() → {laneId, name, color, instrument:{id,name}, patches:{family,preset}|null, noPatches} | null (not an instrument) | undefined (not known now)
 * startVoice(pitch, velocity) clock() menu(event, items) fail(error) storage deck categories
 * projectKey() → {root, scale} instruments() → [{id,name}] swap({id,name}) openWindow() inputItems() → menu items
 * onToggle(open) onUnavailable()
 */
export function installInstrumentPanel(host,deps){
 const doc=host.ownerDocument,win=doc.defaultView,root=doc.createElement('section');root.id='tl-instrument';root.className='tl-in hidden';root.setAttribute('aria-label','Instrument');
 root.innerHTML=`<header class="tl-in-bar"><button type="button" class="tl-in-round" data-act="close" title="Close" aria-label="Close Instrument">${I.close}</button><span class="tl-in-icon">${INSTRUMENT_ICON}</span><b class="tl-in-name"></b>
<div class="tl-in-right"><span>Octave</span><div class="tl-in-spin" role="group" aria-label="Octave"><button type="button" data-act="octave-down" title="Octave down (Z)" aria-label="Octave down">${I.minus}</button><output></output><button type="button" data-act="octave-up" title="Octave up (X)" aria-label="Octave up">${I.plus}</button></div>
<span class="tl-in-sustain" title="Hold Shift to sustain the notes">${I.shift}Sustain</span><button type="button" class="tl-in-round tl-in-typing" data-act="typing" title="Musical Typing: play with the computer keyboard (⌘K)" aria-label="Musical Typing">${I.keys}</button><button type="button" class="tl-in-round" data-act="more" title="Input settings" aria-label="Input settings" aria-haspopup="menu">${I.more}</button></div></header>
<div class="tl-in-tools"><div class="tl-in-group"><span>Instrument</span><div class="tl-in-patch"><button type="button" data-act="patch-previous" aria-label="Previous patch">${I.left}</button><button type="button" data-act="browse" aria-haspopup="dialog" aria-expanded="false"><span></span></button><button type="button" data-act="patch-next" aria-label="Next patch">${I.right}</button></div></div>
<div class="tl-in-group"><span>Mode</span><div class="tl-in-segments" role="radiogroup" aria-label="Mode"><button type="button" role="radio" data-mode="keyboard">Keyboard</button><button type="button" role="radio" data-mode="smart">Smart Keys</button></div></div>
<div class="tl-in-group"><span>Scale</span><button type="button" class="tl-in-pick" data-act="root" aria-haspopup="menu" aria-label="Root note"><span></span>${I.down}</button><button type="button" class="tl-in-pick wide" data-act="scale" aria-haspopup="menu" aria-label="Scale"><span></span>${I.down}</button></div></div>
<div class="tl-in-body"><div class="tl-in-piano"><div class="tl-in-keys" role="group" aria-label="Keyboard"></div></div>
${['chords','arp'].map(id=>`<section class="tl-in-fx" data-fx="${id}" aria-label="${id==='chords'?'Smart Chords':'Arpeggiator'}"><header><button type="button" class="tl-in-fold" data-act="fold"></button><button type="button" class="tl-in-switch" role="switch" data-act="switch" aria-label="${id==='chords'?'Smart Chords':'Arpeggiator'}"><i></i></button><span class="tl-in-title"></span><button type="button" class="tl-in-info" data-act="info" aria-label="About ${id==='chords'?'Smart Chords':'the Arpeggiator'}">${I.info}</button></header><div class="tl-in-fx-body"></div></section>`).join('')}</div>`;
 host.append(root);const $=selector=>root.querySelector(selector),keysBox=$('.tl-in-keys'),piano=$('.tl-in-piano'),store=new TrackSettings(deps.storage);
 let open=false,typing=true,target=null,settings=store.get(''),keys=[],drawn='',popover=null,shown='';
 const player=new InstrumentPlayer({startVoice:deps.startVoice,settings:()=>settings,clock:deps.clock,onError:deps.fail,onChange:()=>paintLit()});
 const load=()=>{const key=deps.projectKey?.()||{};settings=store.get(target?.laneId||'',{root:ROOTS.includes(key.root)?key.root:'C',scale:NEED_SCALE.has(key.scale)?key.scale:'chromatic'});};
 const save=patch=>{store.set(target?.laneId,patch);load();paint();};

 /* ---- keyboard ---- */
 const smart=()=>settings.mode==='smart'?smartKeys(settings.octave,settings.root,settings.scale):null;
 function drawKeys(){
  const row=smart();keys=row||pianoKeys(settings.octave,Math.max(5,Math.floor(piano.clientWidth/WHITE)));const mark=JSON.stringify([keys.map(key=>key.pitch),settings.mode,settings.root,settings.scale,typing]);if(mark===drawn)return;drawn=mark;
  const codes=new Map(Object.entries(KEY_STEPS).map(([code,step])=>[keys[0].pitch+step,KEY_LABELS[code]])),scaled=settings.scale!=='chromatic';
  keysBox.classList.toggle('smart',!!row);keysBox.innerHTML=keys.map(({pitch,black,slot})=>{
   const inKey=scaled&&inScale(pitch,settings.root,settings.scale),octave=pitch%12===0,name=octave?pitchName(pitch,settings.root,settings.scale):inKey||row?pitchClassName(pitch,settings.root,settings.scale):'',key=typing?row?smartKeyLabel(slot):codes.get(pitch):'';
   return`<div class="tl-in-key ${black?'black':'white'}${inKey?' in-key':''}" data-pitch="${pitch}"><div>${name?`<span>${name}</span>`:''}${key?`<kbd>${esc(key)}</kbd>`:''}</div></div>`;}).join('');shown='';paintLit();
 }
 function paintLit(){
  const lit=player.lit(),mark=[...lit].join();if(mark!==shown){shown=mark;for(const el of keysBox.children){const state=lit.get(Number(el.dataset.pitch));el.classList.toggle('on',!!state);el.classList.toggle('added',state==='chord');}}
  $('.tl-in-sustain').classList.toggle('on',player.pedal);const title=$('[data-fx=chords] .tl-in-title'),words=player.chord||'Smart Chords';if(title.textContent!==words){title.textContent=words;title.classList.toggle('playing',!!player.chord);if(player.chord)pad.pulse();}
 }
 const under=event=>{const el=doc.elementFromPoint(event.clientX,event.clientY)?.closest?.('.tl-in-key');return el&&keysBox.contains(el)?Number(el.dataset.pitch):null;};
 const pointers=new Map();
 keysBox.addEventListener('pointerdown',event=>{if(event.button)return;const pitch=under(event);if(pitch===null)return;event.preventDefault();pointers.set(event.pointerId,pitch);player.press(`pointer ${event.pointerId}`,pitch);});
 win.addEventListener('pointermove',event=>{if(!pointers.has(event.pointerId))return;const pitch=under(event);if(pitch===pointers.get(event.pointerId))return;player.release(`pointer ${event.pointerId}`);pointers.set(event.pointerId,pitch);if(pitch!==null)player.press(`pointer ${event.pointerId}`,pitch);});
 for(const type of ['pointerup','pointercancel'])win.addEventListener(type,event=>{if(pointers.delete(event.pointerId))player.release(`pointer ${event.pointerId}`);});
 const silence=()=>{pointers.clear();player.releaseAll();};win.addEventListener('blur',silence);doc.addEventListener('visibilitychange',()=>{if(doc.hidden)silence();});
 function setOctave(next){next=Math.max(OCTAVES.min,Math.min(OCTAVES.max,next));if(next===settings.octave)return;silence();save({octave:next});}
 const writing=event=>!!event.target?.closest?.('input,select,textarea,[contenteditable=true],dialog')||!!doc.querySelector('dialog[open]')||!!doc.querySelector('#context-menu:not(.hidden)');
 /** True when the key was the panel's (the application then leaves it alone). */
 function keyDown(event){
  if(!open||!target||!typing||writing(event)||event.isComposing)return false;if(event.key==='Shift'){if(event.ctrlKey||event.metaKey||event.altKey)return false;player.sustain(true);return true;}
  // The key-up of Shift went to another window (⇧⌘4 for a screenshot): no pedal without Shift.
  if(player.pedal&&!event.shiftKey)player.sustain(false);if(event.ctrlKey||event.metaKey||event.altKey)return false;
  const code=typingCode(event);if(code==='KeyZ'||code==='KeyX'){if(!event.repeat)setOctave(settings.octave+(code==='KeyZ'?-1:1));return true;}
  if(!Object.hasOwn(KEY_STEPS,code??''))return false;const pitch=typedPitch(code,{octave:settings.octave,smart:smart()});if(pitch!==null&&!event.repeat){player.release(code);/* still held: its key-up went to another window */player.press(code,pitch);}return true;
 }
 function keyUp(event){if(event.key==='Shift'){if(!player.pedal)return false;player.sustain(false);return true;}return player.release(typingCode(event));}

 /* ---- Smart Chords and arpeggiator ---- */
 const pad=chordPad(),strum=control(doc,{kind:'slider',label:'Strum',value:.5,reset:.5,origin:.5,text:at=>`${Math.round((at-.5)*200)}%`,onInput:at=>save({chords:{strum:at*2-1}})});
 $('[data-fx=chords] .tl-in-fx-body').append(pad.el,footer('Strum:',strum.el));
 const rate=control(doc,{kind:'knob',label:'Rate',value:sliderFromRate(16),reset:sliderFromRate(16),text:at=>`1/${rateFromSlider(at)}`,onInput:at=>{const next=rateFromSlider(at);if(next!==settings.arp.rate)save({arp:{rate:next}});}});
 const length=control(doc,{kind:'knob',label:'Note Length',value:.5,reset:.5,text:at=>`${Math.round(at*100)}%`,onInput:at=>save({arp:{length:at}})}),swing=control(doc,{kind:'slider',label:'Swing',value:0,reset:0,text:at=>`${Math.round(at*100)}%`,onInput:at=>save({arp:{swing:at}})});
 {const styles=doc.createElement('div'),knobs=doc.createElement('div');styles.className='tl-in-styles';styles.setAttribute('role','radiogroup');styles.setAttribute('aria-label','Order');styles.innerHTML=ARP_STYLES.map(style=>`<button type="button" role="radio" data-style="${style}" title="${style}" aria-label="${style}">${svg(STYLE_ICONS[style])}</button>`).join('');knobs.className='tl-in-knobs';knobs.append(rate.el,length.el);$('[data-fx=arp] .tl-in-fx-body').append(styles,knobs,footer('Swing:',swing.el));}
 function footer(label,el){const box=doc.createElement('footer');box.innerHTML=`<span>${label}</span>`;box.append(el);return box;}
 function chordPad(){
  const el=doc.createElement('div');el.className='tl-in-pad';el.innerHTML='<canvas></canvas><span class="x">Spread</span><span class="y">Complexity</span><i></i><em>Click to engage</em>';const canvas=el.querySelector('canvas'),puck=el.querySelector('i');let glow=0,frame=0;
  const draw=()=>{
   frame=0;const w=el.clientWidth,h=el.clientHeight;if(!w||!h)return;const ratio=win.devicePixelRatio||1;if(canvas.width!==Math.round(w*ratio)||canvas.height!==Math.round(h*ratio)){canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);}
   const {on,spread,complexity}=settings.chords,x=spread*w,y=(1-complexity)*h,c=canvas.getContext('2d');c.setTransform(ratio,0,0,ratio,0,0);c.clearRect(0,0,w,h);puck.style.transform=`translate(${x}px,${y}px)`;
   const accent=win.getComputedStyle(root).getPropertyValue('--in-c').trim()||'#b400ff',reach=52+glow*70;
   for(let dy=12;dy<h-8;dy+=8)for(let dx=12;dx<w-8;dx+=8){const near=on?Math.max(0,1-Math.hypot(dx-x,dy-y)/reach):0;c.globalAlpha=on?.2+near*.8:.1;c.fillStyle=near?accent:'#fff';c.beginPath();c.arc(dx,dy,.7+near*(1.3+glow),0,7);c.fill();}
   c.globalAlpha=1;if(glow>0){glow=Math.max(0,glow-.06);frame=win.requestAnimationFrame(draw);}
  };
  const schedule=()=>{if(!frame)frame=win.requestAnimationFrame(draw);},move=event=>{const box=el.getBoundingClientRect(),clamp=value=>Math.max(0,Math.min(1,value));save({chords:{spread:clamp((event.clientX-box.left)/box.width),complexity:clamp(1-(event.clientY-box.top)/box.height)}});};
  el.addEventListener('pointermove',event=>{if(settings.chords.on&&settings.chords.engaged)move(event);});
  el.addEventListener('pointerdown',event=>{if(event.button||!settings.chords.on)return;event.preventDefault();const engaged=!settings.chords.engaged;if(engaged)move(event);save({chords:{engaged}});});
  return{el,paint(){el.classList.toggle('engaged',settings.chords.on&&settings.chords.engaged);el.classList.toggle('free',settings.chords.on&&!settings.chords.engaged);schedule();},pulse(){glow=1;schedule();}};
 }
 function toggleFx(id){
  silence();const on=!settings[id].on;if(id==='arp')return save({arp:{on}});
  const patch={chords:{on,...on?{engaged:true,used:true}:{}}};if(on&&!settings.chords.used)patch.octave=OCTAVES.start;
  if(on&&!NEED_SCALE.has(settings.scale)){patch.scale='major';const pick=$('[data-act=scale]');pick.classList.remove('changed');void pick.offsetWidth;pick.classList.add('changed');}save(patch);
 }
 function paintFx(){
  for(const id of ['chords','arp']){const box=$(`[data-fx=${id}]`),row=settings[id];box.classList.toggle('active',row.on);box.classList.toggle('folded',!row.open);const toggle=box.querySelector('[data-act=switch]'),fold=box.querySelector('[data-act=fold]');toggle.setAttribute('aria-checked',String(row.on));fold.innerHTML=row.open?I.left:I.right;fold.title=row.open?'Fold':'Open';fold.setAttribute('aria-label',fold.title);fold.setAttribute('aria-expanded',String(row.open));}
  $('[data-fx=arp] .tl-in-title').textContent='Arpeggiator';strum.put((settings.chords.strum+1)/2);rate.put(rateFromSlider(Number(rate.el.getAttribute('aria-valuenow'))/100)===settings.arp.rate?Number(rate.el.getAttribute('aria-valuenow'))/100:sliderFromRate(settings.arp.rate));length.put(settings.arp.length);swing.put(settings.arp.swing);
  for(const button of root.querySelectorAll('[data-style]'))button.setAttribute('aria-checked',String(button.dataset.style===settings.arp.style));pad.paint();
 }

 /* ---- patches ---- */
 function paintPatch(){
  const {deck}=deps,has=!!target?.patches,name=deck.current||target?.instrument?.name||'No instrument',label=$('[data-act=browse]>span');if(label.textContent!==name)label.textContent=name;$('[data-act=browse]').title=has?`${target.instrument.name}: ${name}`:name;$('.tl-in-patch').classList.toggle('loading',has&&deck.wanted.has(target.laneId));
  const known=has?deck.rows().length:0,alone=has&&known===1&&deck.isCurrent(deck.rows()[0]);for(const [act,word]of [['patch-previous','Previous'],['patch-next','Next']]){const button=$(`[data-act=${act}]`);button.disabled=!has||alone;button.title=has?alone?'This is the only patch in the list':`${word} patch`:target?.noPatches||'';}
  popover?.paint?.();
 }
 function closePopover(){if(!popover)return;const {el,off}=popover;popover=null;off();el.remove();$('[data-act=browse]').setAttribute('aria-expanded','false');}
 function float(anchor,className){
  closePopover();const el=doc.createElement('div');el.className=`tl-in-pop ${className}`;el.setAttribute('role','dialog');el.style.setProperty('--in-c',target?.color||'');doc.body.append(el);const box=anchor.getBoundingClientRect();
  const place=()=>{el.style.left=`${Math.max(8,Math.min(box.left,win.innerWidth-el.offsetWidth-8))}px`;el.style.bottom=`${win.innerHeight-box.top+8}px`;el.style.maxHeight=`${Math.min(576,box.top-16)}px`;};
  const outside=event=>{if(!el.contains(event.target)&&!anchor.contains(event.target))closePopover();},escape=event=>{if(event.key!=='Escape')return;event.stopPropagation();event.preventDefault();closePopover();};
  doc.addEventListener('pointerdown',outside,true);win.addEventListener('keydown',escape,true);popover={el,place,off(){doc.removeEventListener('pointerdown',outside,true);win.removeEventListener('keydown',escape,true);}};return popover;
 }
 function info(anchor,title,text){if(popover?.anchor===anchor)return closePopover();const pop=float(anchor,'tl-in-help');pop.anchor=anchor;pop.el.innerHTML=`<b>${esc(title)}</b><p>${esc(text)}</p>`;pop.place();}
 function browse(){
  const anchor=$('.tl-in-patch');if(popover?.browser)return closePopover();const {deck}=deps,pop=float(anchor,'tl-in-browser');pop.browser=true;$('[data-act=browse]').setAttribute('aria-expanded','true');pop.el.setAttribute('aria-label','Browse instruments');
  let tab=target.patches?deck.list:'',words='',mark='';if(tab&&!deps.categories.some(([,query])=>query===tab))words=tab;
  pop.el.innerHTML=`<label class="tl-in-search">${I.search}<input type="search" autocomplete="off" spellcheck="false"></label><nav></nav><div class="tl-in-list" role="listbox"></div>`;watchPluginArt(pop.el);const input=pop.el.querySelector('input'),list=pop.el.querySelector('.tl-in-list');input.value=words;
  pop.paint=()=>{
   const patches=!!target?.patches,instruments=!tab,rows=instruments?deps.instruments().filter(item=>!words||item.name.toLowerCase().includes(words.toLowerCase())):deck.rows(tab),busy=!instruments&&deck.busy(tab)&&!rows.length;
   const next=JSON.stringify([target?.laneId,tab,rows.map(row=>row.patchKey||row.id),busy,deck.error(tab),deck.current,target?.instrument?.id]);if(next===mark)return;const moved=!mark||JSON.parse(mark)[1]!==tab;mark=next;
   input.placeholder=instruments?'Search instruments':`Search ${target.instrument.name} patches`;input.setAttribute('aria-label',input.placeholder);
   pop.el.querySelector('nav').innerHTML=`<button type="button" data-tab="" aria-pressed="${instruments}">Instruments</button>${patches?`<h4>${esc(target.instrument.name)}</h4>${deps.categories.map(([label,query])=>`<button type="button" data-tab="${esc(query)}" aria-pressed="${query===tab}">${esc(label)}</button>`).join('')}`:''}`;
   list.innerHTML=busy?'<p>Looking through the patches…</p>':rows.length?rows.map((row,index)=>{const now=instruments?row.id===target?.instrument?.id:deck.isCurrent(row);return`<button type="button" role="option" aria-selected="${now}" data-index="${index}"${instruments&&row.unavailable?` disabled title="${esc(row.unavailable)}"`:''}>${instruments?`<i>${esc(row.name.slice(0,1))}${pluginArtImage(row)}</i>`:''}<span>${esc(row.name)}${row.pack?`<small>${esc(row.pack)}</small>`:''}</span>${now?I.check:''}</button>`;}).join(''):`<p>${esc(!instruments&&deck.error(tab)||'Nothing found.')}</p>`;
   pop.rows=rows;if(moved)list.querySelector('[aria-selected=true]')?.scrollIntoView({block:'center'});
  };
  const go=next=>{tab=next;if(tab)deck.choose(tab).then(()=>pop.paint());pop.paint();};let wait=0;
  input.addEventListener('input',()=>{words=input.value.trim();win.clearTimeout(wait);if(!tab)return pop.paint();if(words.length>2)wait=win.setTimeout(()=>go(words.toLowerCase()),600);});
  input.addEventListener('keydown',event=>{if(event.key==='Escape')return;event.stopPropagation();if(event.key==='Enter'&&tab&&words){win.clearTimeout(wait);go(words.toLowerCase());}});
  pop.el.addEventListener('click',event=>{const button=event.target.closest('button');if(!button)return;if(button.dataset.tab!==undefined){words=input.value='';win.clearTimeout(wait);return go(button.dataset.tab);}
   const row=pop.rows[Number(button.dataset.index)];if(!row)return;if(tab)deck.pick(row);else if(row.id!==target?.instrument?.id){closePopover();Promise.resolve().then(()=>deps.swap(row)).catch(deps.fail);}});
  pop.paint();pop.place();list.querySelector('[aria-selected=true]')?.scrollIntoView({block:'center'});if(tab)deck.ensure(tab).then(()=>pop.paint());
 }

 /* ---- panel ---- */
 function paint(){
  if(!open)return;root.style.setProperty('--in-c',target?.color||'#b400ff');$('.tl-in-name').textContent=target?.name||'';$('.tl-in-spin output').textContent=String(settings.octave);$('[data-act=octave-down]').disabled=settings.octave<=OCTAVES.min;$('[data-act=octave-up]').disabled=settings.octave>=OCTAVES.max;
  $('.tl-in-typing').setAttribute('aria-pressed',String(typing));for(const button of root.querySelectorAll('[data-mode]'))button.setAttribute('aria-checked',String(button.dataset.mode===settings.mode));$('[data-act=root]>span').textContent=settings.root;$('[data-act=scale]>span').textContent=scaleOf(settings.scale).name;
  drawKeys();paintPatch();paintFx();
 }
 /** Follow the selected track. */
 function follow(){
  const next=deps.target();if(next===undefined)return;if(!next){if(target)silence();target=null;deps.deck.show(null);if(open){close();deps.onUnavailable?.();}return;}
  if(next.laneId!==target?.laneId){silence();closePopover();target=next;load();}else target=next;
  deps.deck.show(target.patches?{laneId:target.laneId,...target.patches}:null);if(open&&target.patches)deps.deck.ensure();paint();
 }
 function show(){if(open)return true;follow();if(!target)return false;open=true;root.classList.remove('hidden');deps.onToggle?.(true);load();paint();if(target.patches)deps.deck.ensure();return true;}
 function close(){if(!open)return;silence();closePopover();open=false;root.classList.add('hidden');deps.onToggle?.(false);}
 const below=button=>{const box=button.getBoundingClientRect();return{clientX:box.left,clientY:box.bottom+4};};
 const pickMenu=(button,rows,now,run)=>deps.menu(below(button),rows.map(([id,label])=>({label,checked:id===now,run:()=>{if(id===now)return;silence();run(id);}})));
 root.addEventListener('click',event=>{
  const button=event.target.closest('button');if(!button||button.disabled)return;if(event.detail)button.blur();/* Space stays Play after a click */const fx=button.closest('[data-fx]')?.dataset.fx;
  if(button.dataset.mode){if(button.dataset.mode!==settings.mode){silence();save({mode:button.dataset.mode});}return;}if(button.dataset.style)return save({arp:{style:button.dataset.style}});
  ({close:()=>close(),'octave-down':()=>setOctave(settings.octave-1),'octave-up':()=>setOctave(settings.octave+1),typing:()=>toggleTyping(),more:()=>{event.stopPropagation();deps.menu(below(button),deps.inputItems());},browse:()=>browse(),
   'patch-previous':()=>deps.deck.step(-1).catch(deps.fail),'patch-next':()=>deps.deck.step(1).catch(deps.fail),root:()=>{event.stopPropagation();pickMenu(button,ROOTS.map(name=>[name,name]),settings.root,id=>save({root:id}));},scale:()=>{event.stopPropagation();pickMenu(button,SCALES.filter(scale=>!settings.chords.on||NEED_SCALE.has(scale.id)).map(scale=>[scale.id,scale.name]),settings.scale,id=>save({scale:id}));},
   fold:()=>save({[fx]:{open:!settings[fx].open}}),switch:()=>toggleFx(fx),info:()=>info(button,fx==='chords'?'Smart Chords':'Arpeggiator',fx==='chords'?CHORD_HELP:ARP_HELP)})[button.dataset.act]?.();
 });
 function toggleTyping(force){typing=typeof force==='boolean'?force:!typing;silence();paint();return typing;}
 if(win.ResizeObserver)new win.ResizeObserver(()=>{if(open)drawKeys();}).observe(piano);
 return{root,player,get open(){return open;},get typing(){return open&&typing;},show,close,follow,paint,paintPatch,toggleTyping,keyDown,keyUp,silence,
  /** A MIDI keyboard's note, through the same chords and arpeggiator. */
  midiVoice(pitch,velocity){const source={};player.press(source,pitch,velocity);return{ready:Promise.resolve(true),release:()=>{player.release(source);}};}};
}
