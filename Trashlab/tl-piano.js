/** Trashlab MIDI editor panel: the column left of the keyboard (tools, note actions, Smart View), Fold and zoom.
 * Presentation only: every action calls a handler the application passes in. */
const svg=(body,box=24)=>`<svg viewBox="0 0 ${box} ${box}" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const ICONS={
 close:svg('<path d="M6 6l12 12M18 6 6 18"/>'),
 instrument:svg('<path d="M4 4.500h7c2.500 0 3 2 3.200 4 .2 2 1.300 2.500 3 2.500s2.800 1.200 2.800 3v3H4z"/><path d="M6 17v3M18 17v3"/>'),
 drums:svg('<rect x="4" y="4" width="6.500" height="6.500" rx="1.500"/><rect x="13.500" y="4" width="6.500" height="6.500" rx="1.500"/><rect x="4" y="13.500" width="6.500" height="6.500" rx="1.500"/><rect x="13.500" y="13.500" width="6.500" height="6.500" rx="1.500"/>'),
 arrow:svg('<path d="m5 4 5.500 15 2.400-6.100L19 10.500z"/><path d="m13.300 13.300 5.200 5.700"/>'),
 pencil:svg('<path d="M5 19l1-4.300L15.700 5a2.100 2.100 0 0 1 3 3L9.200 17.800z"/><path d="m14 6.700 3.200 3.200"/>'),
 preview:svg('<path d="M4.500 17v-4a7.500 7.500 0 0 1 15 0v4"/><rect x="3.700" y="13.700" width="4.300" height="6.300" rx="2"/><rect x="16" y="13.700" width="4.300" height="6.300" rx="2"/>'),
 notes:svg('<path d="M9 17V6l10-2v11"/><circle cx="6.800" cy="17" r="2.300"/><circle cx="16.800" cy="15" r="2.300"/>'),
 smart:svg('<rect x="3.500" y="4" width="17" height="16" rx="2.500"/><path d="M9.200 4v9M14.800 4v9M9.200 13v7M14.800 13v7"/>'),
 info:svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5.500M12 7.500h.01" stroke-width="2.200"/>'),
 out:svg('<circle cx="10.500" cy="10.500" r="6"/><path d="m15 15 5 5M8 10.500h5"/>'),
 in:svg('<circle cx="10.500" cy="10.500" r="6"/><path d="m15 15 5 5M8 10.500h5M10.500 8v5"/>'),
};
export const PIANO_QUANTIZE=Object.freeze([['4','1/1'],['2','1/2'],['1','1/4'],['0.6666666666666666','1/4 T'],['0.5','1/8'],['0.3333333333333333','1/8 T'],['0.25','1/16'],['0.16666666666666666','1/16 T'],['0.125','1/32']]);
export const SMART_ROOTS=Object.freeze(['C','C#','D','D#','E','F','F#','G','G#','A','A#','B']);

export function mountPianoPanel({root,scales,actions}){
 const doc=root.ownerDocument,option=(value,label)=>`<option value="${value}">${label}</option>`;
 const panel=doc.createElement('aside');panel.className='tl-mp';panel.id='tl-piano-panel';panel.setAttribute('aria-label','MIDI editor tools');
 panel.innerHTML=`<header><button type="button" class="tl-mp-close" data-act="close" title="Close the editor" aria-label="Close the editor">${ICONS.close}</button><i class="tl-mp-icon" aria-hidden="true">${ICONS.instrument}</i><b class="tl-mp-name"></b></header>
<div class="tl-mp-tools"><div class="tl-mp-seg" role="radiogroup" aria-label="Tool"><button type="button" data-tool-id="select" role="radio" title="Arrow: select, move and resize notes. Double-click the grid to add a note, double-click a note to delete it" aria-label="Arrow">${ICONS.arrow}</button><button type="button" data-tool-id="draw" role="radio" title="Note Insert Mode: click to add a note, drag to set its length (hold ⌘ to use it from any mode)" aria-label="Note Insert Mode">${ICONS.pencil}</button><button type="button" data-tool-id="velocity" role="radio" title="Velocity Mode: drag a note up or down" aria-label="Velocity Mode">V</button></div><button type="button" class="tl-mp-preview" data-act="preview" title="Note Preview: hear notes while you add or move them" aria-label="Note Preview">${ICONS.preview}</button></div>
<h4>${ICONS.notes}<span>MIDI Notes</span></h4>
<div class="tl-mp-velocity"><span>Velocity</span><output>0</output><button type="button" data-act="randomize" data-needs>Randomize</button></div>
<input type="range" class="tl-mp-slider" min="1" max="127" step="1" value="100" aria-label="Velocity of the selected notes" data-needs>
<div class="tl-mp-row tl-mp-half"><button type="button" data-act="legato" data-needs title="Stretch each note to the start of the next one">Legato</button><button type="button" data-act="humanize" data-needs title="Move timing and velocity slightly off the grid">Humanize</button></div>
<div class="tl-mp-row"><select class="tl-mp-grid" aria-label="Quantize grid" data-needs>${PIANO_QUANTIZE.map(([value,label])=>option(value,label)).join('')}</select><button type="button" data-act="quantize" data-needs>Quantize</button></div>
<div class="tl-mp-row tl-mp-transpose"><span>Transpose</span><div role="group" aria-label="Transpose">${[1,-1,12,-12].map(step=>`<button type="button" data-transpose="${step}" data-needs>${step>0?'+':''}${step}</button>`).join('')}</div></div>
<h4 class="tl-mp-smart-title">${ICONS.smart}<span>Smart View</span><button type="button" class="tl-mp-info" data-act="smart-info" title="Smart View shows only the keys of one scale, so every note you add fits" aria-label="About Smart View">${ICONS.info}</button></h4>
<div class="tl-mp-row tl-mp-smart"><button type="button" class="tl-mp-switch" role="switch" data-act="smart" aria-label="Smart View"><i></i></button><select class="tl-mp-root" aria-label="Smart View key">${SMART_ROOTS.map(name=>option(name,name)).join('')}</select><select class="tl-mp-scale" aria-label="Smart View scale">${scales.map(name=>option(name,name)).join('')}</select></div>`;
 root.querySelector('.logic-piano-body').prepend(panel);
 const main=root.querySelector('.logic-piano-main');
 const fold=doc.createElement('div');fold.className='tl-mp-fold';fold.innerHTML='<button type="button" title="Fold: show only the keys that have notes">FOLD</button>';
 const zoom=doc.createElement('div');zoom.className='tl-mp-zoom';zoom.innerHTML=`<button type="button" data-zoom="-1" title="Zoom out" aria-label="Zoom out">${ICONS.out}</button><button type="button" data-zoom="1" title="Zoom in" aria-label="Zoom in">${ICONS.in}</button>`;
 const blocked=doc.createElement('div');blocked.className='tl-mp-blocked';blocked.hidden=true;blocked.innerHTML='<b>This is an audio track</b><span>MIDI notes need an instrument track.</span><button type="button">Add an instrument track</button>';
 main.append(fold,zoom,blocked);
 const $=selector=>panel.querySelector(selector),slider=$('.tl-mp-slider'),readout=$('.tl-mp-velocity output'),smart={on:false,root:'C',scale:scales[0]};
 const fill=()=>slider.style.setProperty('--fill',`${(slider.value-1)/126*100}%`),emitSmart=()=>actions.smart({...smart});
 panel.addEventListener('click',event=>{const button=event.target.closest('button');if(!button||button.disabled)return;
  if(button.dataset.toolId)return actions.setTool(button.dataset.toolId);
  if(button.dataset.transpose)return actions.transpose(Number(button.dataset.transpose));
  const act=button.dataset.act;if(act==='smart'){smart.on=!smart.on;return emitSmart();}
  if(act==='quantize')return actions.quantize(Number($('.tl-mp-grid').value));
  actions[act]?.();});
 slider.addEventListener('input',()=>{fill();readout.textContent=slider.value;actions.velocityPreview(Number(slider.value));});
 slider.addEventListener('change',()=>{actions.velocityCommit(Number(slider.value));slider.blur();});
 for(const [selector,key]of [['.tl-mp-root','root'],['.tl-mp-scale','scale']])$(selector).addEventListener('change',event=>{smart[key]=event.target.value;event.target.blur();emitSmart();});
 $('.tl-mp-grid').value='0.25';$('.tl-mp-grid').addEventListener('change',event=>event.target.blur());
 fold.firstElementChild.addEventListener('click',()=>actions.fold());
 zoom.addEventListener('click',event=>{const button=event.target.closest('[data-zoom]');if(button)actions.zoom(Number(button.dataset.zoom));});
 blocked.querySelector('button').addEventListener('click',()=>actions.addInstrument());
 return{panel,
  paint({name='',color='#b400ff',tool='select',preview=true,velocity=null,folded=false,smart:view=null,drums=false,audio=false,busy=false}={}){
   root.style.setProperty('--tl-c',color);$('.tl-mp-name').textContent=name;$('.tl-mp-name').title=name;
   const icon=drums?ICONS.drums:ICONS.instrument;if($('.tl-mp-icon').dataset.drums!==String(drums)){$('.tl-mp-icon').dataset.drums=String(drums);$('.tl-mp-icon').innerHTML=icon;}
   for(const button of panel.querySelectorAll('[data-tool-id]')){const on=button.dataset.toolId===tool;button.classList.toggle('on',on);button.setAttribute('aria-checked',String(on));}
   $('.tl-mp-preview').classList.toggle('on',preview);$('.tl-mp-preview').setAttribute('aria-pressed',String(preview));
   const none=velocity===null||busy;for(const control of panel.querySelectorAll('[data-needs]'))control.disabled=none;
   if(doc.activeElement!==slider||none){slider.value=String(velocity??1);readout.textContent=String(velocity??0);fill();}
   panel.classList.toggle('empty',none);fold.firstElementChild.classList.toggle('on',folded);fold.firstElementChild.setAttribute('aria-pressed',String(folded));
   if(view)Object.assign(smart,view);$('.tl-mp-switch').classList.toggle('on',smart.on);$('.tl-mp-switch').setAttribute('aria-checked',String(smart.on));
   $('.tl-mp-root').value=smart.root;$('.tl-mp-scale').value=smart.scale;$('.tl-mp-root').disabled=$('.tl-mp-scale').disabled=!smart.on;
   blocked.hidden=!audio;
  }};
}
