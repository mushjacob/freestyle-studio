/** The Drum Machine panel's header and ruler: play this pattern, pick or make one, its length and bar, and the
 * row options. The rows and steps themselves are the application's (renderRack). */
import {TL_ICONS} from './tl-shell.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
const PLAY='<svg class="tl-dm-play" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 2.8v10.4L13 8z"/></svg><svg class="tl-dm-stop" viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="3.5" width="9" height="9" rx="1.5"/></svg>';
/** How strongly a step is lit: its velocity, 0–1 (a plain "on" is the usual .85). */
export const stepLevel=value=>value===true?.85:Number.isFinite(value)?Math.max(0,Math.min(1,value)):0;
/** Is the saved step what was entered? A plain "on" is at whatever strength Freestyle gives a new step. */
export const sameStep=(saved,entered)=>entered===true?stepLevel(saved)>0:Math.abs(stepLevel(saved)-stepLevel(entered))<.01;
/** The ruler over 16 steps of one bar: the bar's number, then its beats. */
export const rulerLabels=bar=>Array.from({length:4},(_,beat)=>beat?`${bar+1}.${beat+1}`:String(bar+1));
/**
 * @param {object} deps
 * patterns() → [{id,name,bars}]  current() → id  bars() → n  page() → n
 * select(id) add() rename(id) remove menu(event,items) patternMenu(event,id) setPage(n) optionItems() → menu items
 */
export function installDrumMachine(root,deps){
 const doc=root.ownerDocument,header=root.querySelector('.logic-step-header'),play=root.querySelector('#rack-menu'),length=root.querySelector('#rack-steps').closest('.logic-step-field'),rows=root.querySelector('#rack-channels');
 play.innerHTML=PLAY;
 const list=doc.createElement('div');list.className='tl-dm-patterns';list.setAttribute('role','radiogroup');list.setAttribute('aria-label','Patterns');play.after(list);
 const pages=doc.createElement('div');pages.className='tl-dm-pages';pages.setAttribute('role','radiogroup');pages.setAttribute('aria-label','Bar shown');length.after(pages);
 const more=doc.createElement('button');more.type='button';more.className='tl-dm-more';more.title='Drum Machine options';more.setAttribute('aria-label','Drum Machine options');more.setAttribute('aria-haspopup','menu');more.innerHTML=TL_ICONS.kebab;header.querySelector('.panel-actions').prepend(more);
 const ruler=doc.createElement('div');ruler.className='tl-dm-ruler';ruler.setAttribute('aria-hidden','true');rows.before(ruler);
 more.addEventListener('click',event=>{event.stopPropagation();const box=more.getBoundingClientRect();deps.menu({clientX:box.left,clientY:box.bottom+4},deps.optionItems());});
 list.addEventListener('click',event=>{const button=event.target.closest('button');if(!button)return;if(button.dataset.pattern)deps.select(button.dataset.pattern);else deps.add();});
 list.addEventListener('dblclick',event=>{const id=event.target.closest('button')?.dataset.pattern;if(id)deps.rename(id);});
 list.addEventListener('contextmenu',event=>{const id=event.target.closest('button')?.dataset.pattern;if(!id)return;event.preventDefault();deps.patternMenu(event,id);});
 list.addEventListener('dragstart',event=>{const id=event.target.closest?.('button')?.dataset.pattern;if(!id)return;event.dataTransfer.setData('application/vegetable-pattern',id);event.dataTransfer.effectAllowed='copy';});
 pages.addEventListener('click',event=>{const page=event.target.closest('button')?.dataset.page;if(page!==undefined)deps.setPage(Number(page));});
 let drawn='';
 return{
  paint(){
   const patterns=deps.patterns(),current=deps.current(),bars=Math.max(1,Math.ceil(deps.bars())),page=deps.page(),accent=deps.accent();if(root.style.getPropertyValue('--dm-accent')!==accent)root.style.setProperty('--dm-accent',accent);
   const mark=JSON.stringify([patterns.map(item=>[item.id,item.name]),current,bars,page]);if(mark===drawn)return;drawn=mark;
   list.innerHTML=patterns.map((item,index)=>`<button type="button" role="radio" draggable="true" data-pattern="${esc(item.id)}" aria-checked="${item.id===current}" aria-label="${esc(item.name)}" title="${esc(item.name)}: click to edit, drag into a track to place it, double-click to rename">${index+1}</button>`).join('')+`<button type="button" class="tl-dm-add" title="New pattern" aria-label="New pattern">${TL_ICONS.plus}</button>`;
   list.querySelector('[aria-checked=true]')?.scrollIntoView?.({block:'nearest',inline:'nearest'});
   pages.hidden=bars<2;pages.innerHTML=bars<2?'':Array.from({length:bars},(_,index)=>`<button type="button" role="radio" data-page="${index}" aria-checked="${index===page}" title="Show bar ${index+1}">${index+1}</button>`).join('');
   ruler.innerHTML=rulerLabels(page).map(label=>`<span>${label}</span>`).join('');
  }
 };
}
