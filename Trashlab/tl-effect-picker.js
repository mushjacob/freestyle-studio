/** Add Effect: a list over the + button. Categories on the left, every effect on the right with a drawing and one line about it.
 *
 * The list is Freestyle's own plug-in catalog (listPluginCatalog). This file sorts it into categories and draws it; the caller
 * loads the chosen one. The last catalog is kept, so the list opens filled.
 */
import {TYPE_LOOKS,thumbnail} from './tl-effect-looks.js';
import {pluginArtImage} from './tl-plugin-art.js';
import {pluginDisplayName} from './plugin-names.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
/** Category order, and the line under each title. */
export const CATEGORIES=[
 ['Favorites',''],['Recommended',''],['One Knobs','Quick results from a control or two.'],['Polish','Clean up a recording before you mix it.'],['Amps & Cabs','The tone of guitar amplifiers and speaker cabinets.'],
 ['Pitch Shift','Correct, move or stack the pitch.'],['Compressor','Keep the level smooth and balanced.'],['Limiter','Stop peaks and raise the overall level.'],['Rhythmic','Movement and pulse in time with the track.'],
 ['EQ','Boost or cut chosen frequencies.'],['Delay','Echoes, from a short slap to long repeats.'],['Modulation','Movement, width and shimmer.'],['Distortion','Grit, crunch and broken-up tones.'],
 ['Saturation','Warmth and extra harmonics.'],['Reverb','Place the sound in a space.'],['Utility','Level, width and tools for the whole track.']
];
const R='Recommended',ONE='One Knobs';
/** Freestyle's own effects: type → [one line, categories…]. */
const OWN={
 tuun:['Pulls a vocal onto the notes of your key.',R,'Pitch Shift'],
 'native-effects':['Nine effects in one: dynamics, tone, delay and space.',R,'Utility'],
 'native-compressor':['Evens out loud and quiet parts.',R,'Compressor'],'native-vintage-compressor':['Compression with the colour of older hardware.',R,'Compressor'],'native-multiband-compressor':['Compresses four frequency areas on their own.',R,'Compressor'],
 'native-transient-shaper':['Shapes the attack and the tail of each hit.',R,'Compressor'],'native-limiter':['Holds peaks under a ceiling you set.',R,'Limiter'],'native-vintage-limiter':['Loud and dense, with older-hardware character.','Limiter'],
 'native-eq':['Eight bands you drag on a curve.',R,'EQ'],'native-graphic-eq':['Seven sliders, one per frequency area.',R,'EQ'],'native-automated-eq':['A curve EQ whose moves can be automated.','EQ'],
 'native-delay':['One echo with a tone control.',R,'Delay'],'native-echo':['Repeats that fade away.','Delay'],'native-advanced-delay':['Separate left and right times, with ping pong.','Delay'],'native-reverse-delay':['Plays short pieces of the sound backwards.',ONE,'Delay'],
 'native-reverb':['A room you can size, from small to huge.',R,'Reverb'],
 'native-chorus':['Thickens a sound with moving copies.',R,'Modulation'],'native-advanced-chorus':['A pedal chorus with bass and treble.','Modulation'],'native-phaser':['Notches that sweep through the sound.','Modulation'],'native-envelope-filter':['A filter that opens as you play louder.','Modulation'],
 'native-tremolo':['Moves the level up and down.','Rhythmic','Modulation'],'native-phase-tremolo':['A steady pump behind the beat.',ONE,'Rhythmic'],
 'native-distortion':['Drive with a tone control.',R,'Distortion'],'native-clip-distortion':['Hard-edged clipping with filters.','Distortion'],'native-bitcrusher':['Low-resolution digital grit.','Distortion'],
 'native-tone-drive':['An amplifier, a cabinet and tape in one.','Amps & Cabs','Saturation'],'native-cabinet-filter':['A speaker cabinet and its microphone.','Amps & Cabs'],'native-harmonic-exciter':['Adds brightness and presence.','Saturation','Polish'],
 'native-pitch':['Moves the pitch in semitones and cents.','Pitch Shift'],'native-harmony-shifter':['Adds harmony voices around your part.','Pitch Shift'],
 'native-stereo-width':['Wider highs, tighter lows.',R,'Utility'],'native-feedback-suppressor':['Finds ringing tones and turns them down.',ONE,'Polish'],'native-amplify':['Turns the track up or down.',ONE,'Utility']
};
/** Everything else goes by the words in its catalog category, then in its name. */
const WORDS=[[/pitch|harmon|tune\b|octav/,'Pitch Shift'],[/de-?ess|noise|gate|feedback|restor/,'Polish'],[/amp\b|amplifier|cabinet|\bcab\b|guitar/,'Amps & Cabs'],[/limit|clipper/,'Limiter'],[/trem|pump|gater|rhythm|stutter/,'Rhythmic'],[/reverb|room|hall|plate|spatial/,'Reverb'],
 [/delay|echo/,'Delay'],[/satur|tape|excit/,'Saturation'],[/distort|drive|fuzz|crush/,'Distortion'],[/chorus|phaser|flang|vibrato|modulat|filter|wah/,'Modulation'],[/\beq\b|equal/,'EQ'],[/compress|dynamic|transient|level/,'Compressor']];
export const effectId=item=>String(item?.id??item?.type??'');
/** A catalog row as the list shows it. `look` and `description` from Freestyle win over the tables here. */
export function describeEffect(item){
 const id=effectId(item),own=OWN[id],name=pluginDisplayName({type_id:id,name:item?.name??item?.label},id),category=typeof item?.category==='string'?item.category.trim():'',by=text=>WORDS.find(([words])=>words.test(text.toLowerCase()))?.[1];
 const type=id==='native-graphic-eq'?'faders':/^native-(automated-)?eq$/.test(id)?'eq':id==='native-multiband-compressor'?'multiband':id==='native-effects'?'modules':TYPE_LOOKS[id]||'';
 return{id,name,look:typeof item?.look==='string'&&item.look?item.look:type,about:item?.description||own?.[0]||(category&&category!=='Native'?`${category} plug-in with its own window.`:'A plug-in with its own window.'),categories:own?own.slice(1):[by(category==='Native'?name:category)||by(name)||'Utility'],pro:item?.requiresPro===true,disabled:!!item?.hostGated,iconUrl:item?.iconUrl};
}
/** [{name,about,items}] in category order, without the empty ones. */
export function effectSections(catalog,favorites=new Set()){
 const rows=catalog.map(describeEffect).filter(row=>row.id),order=Object.keys(OWN),rank=row=>{const at=order.indexOf(row.id);return at<0?order.length:at;};rows.sort((a,b)=>rank(a)-rank(b)||a.name.localeCompare(b.name));
 return CATEGORIES.map(([name,about])=>({name,about,items:rows.filter(row=>name==='Favorites'?favorites.has(row.id):row.categories.includes(name))})).filter(section=>section.items.length);
}
export function searchEffects(catalog,query){const parts=query.toLowerCase().split(/\s+/).filter(Boolean);return catalog.map(describeEffect).filter(row=>row.id&&parts.every(part=>`${row.name} ${row.categories.join(' ')} ${row.about}`.toLowerCase().includes(part))).sort((a,b)=>Number(b.name.toLowerCase().startsWith(parts[0]))-Number(a.name.toLowerCase().startsWith(parts[0]))||a.name.localeCompare(b.name));}

const STAR='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 4 2.45 5 5.55.8-4 3.9.95 5.5L12 16.6 7.05 19.2 8 13.7 4 9.8l5.55-.8z"/></svg>',CROWN='<svg class="tl-adder-pro" viewBox="0 0 16 16" role="img" aria-label="Pro"><path d="M2.5 12.5h11l1-7-3.5 2.5L8 3.5 5 8 1.5 5.5z"/></svg>',FIND='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>';
const STORE='trashlab-effect-favorites';
/**
 * @param {object} deps
 * known() → catalog rows|null      what is known now; the list opens with it in the same frame
 * load() → Promise<catalog rows>   the catalog for the track the list was opened on
 * fail(error)
 */
export class EffectPicker{
 constructor({document:doc=globalThis.document,known=()=>null,load,fail=error=>console.error(error),storage=null}){Object.assign(this,{doc,known,load,fail});this.catalogs=new Map();try{this.storage=storage||globalThis.localStorage;this.favorites=new Set(JSON.parse(this.storage.getItem(STORE)||'[]'));}catch{this.storage=null;this.favorites=new Set();}}
 get isOpen(){return !!this.root;}
 /** Read the catalog before it is asked for. `kind` separates tracks from buses (a bus takes fewer effects). */
 async warm(kind){const rows=await this.load();this.catalogs.set(kind,rows);return rows;}
 /** `pick(row)` is called with the chosen effect; the list closes in the same moment. */
 open({anchor,kind='lane',title='Effects',pick}){
  const again=this.isOpen&&this.anchor===anchor;this.close();if(again)return;
  const doc=this.doc,root=doc.createElement('div');this.root=root;this.anchor=anchor;this.kind=kind;this.pick=pick;this.query='';this.back=doc.activeElement;
  root.className='tl-adder';root.setAttribute('role','dialog');root.setAttribute('aria-label',title);
  root.innerHTML=`<header><b>${esc(title)}</b><label>${FIND}<input type="text" placeholder="Search" aria-label="Search effects" autocomplete="off" spellcheck="false"></label></header><nav aria-label="Effect categories"></nav><div class="tl-adder-list" tabindex="-1"></div><i class="tl-adder-arrow" aria-hidden="true"></i>`;
  [this.nav,this.list]=[root.children[1],root.children[2]];this.input=root.querySelector('input');doc.body.append(root);this.place();
  this.input.addEventListener('input',()=>{this.query=this.input.value.trim();this.paint();});
  this.nav.addEventListener('click',event=>{const name=event.target.closest('button')?.dataset.category;if(!name)return;if(this.query){this.query=this.input.value='';this.paint();}const section=[...this.list.children].find(node=>node.dataset.category===name);if(section){this.held=name;this.list.scrollTop=section.offsetTop;this.mark(name);}});
  this.list.addEventListener('error',event=>{const art=event.target.closest?.('.tl-adder-art');if(art)art.innerHTML=thumbnail(art.dataset.look);},true);
  this.list.addEventListener('scroll',()=>this.follow(),{passive:true});this.list.addEventListener('wheel',()=>{this.held=null;},{passive:true});
  this.list.addEventListener('click',event=>{const row=event.target.closest('.tl-adder-row');if(!row)return;if(event.target.closest('.tl-adder-star'))return this.star(row.dataset.effect);this.choose(row.dataset.effect);});
  root.addEventListener('keydown',event=>this.key(event));
  const view=doc.defaultView,outside=event=>{if(!root.contains(event.target)&&!anchor?.contains?.(event.target))this.close();},place=()=>this.place();view.addEventListener('pointerdown',outside,true);view.addEventListener('resize',place);// Cards that finish loading push the + button along: stay over it until the pointer is on the list.
  let still=false,frame=0,seen=anchor?.getBoundingClientRect?.().left;root.addEventListener('pointerenter',()=>{still=true;},{once:true});const track=()=>{if(this.root!==root)return;const left=anchor?.isConnected?anchor.getBoundingClientRect().left:seen;if(!still&&left!==seen){seen=left;this.place();}frame=view.requestAnimationFrame(track);};if(view.requestAnimationFrame)frame=view.requestAnimationFrame(track);
  this.off=()=>{view.cancelAnimationFrame?.(frame);view.removeEventListener('pointerdown',outside,true);view.removeEventListener('resize',place);};
  try{const now=this.known();if(now?.length)this.catalogs.set(kind,now);}catch{}
  this.paint();this.input.focus({preventScroll:true});const shown=JSON.stringify(this.catalogs.get(kind)??null);
  this.warm(kind).then(rows=>{if(this.root===root&&JSON.stringify(rows)!==shown)this.paint(true);},error=>{if(this.root===root&&!this.catalogs.has(kind))this.message(`The effects could not be read. ${error?.message||''}`.trim(),true);});
 }
 close(){if(!this.root)return;this.off?.();const had=this.root.contains(this.doc.activeElement);this.root.remove();this.root=null;if(had&&this.back?.isConnected)this.back.focus?.({preventScroll:true});}
 /** Over the button, its arrow pointing at it; beside the edges it stays inside the window. */
 place(){
  if(!this.root)return;const view=this.doc.defaultView,box=this.anchor?.isConnected?this.anchor.getBoundingClientRect():{left:view.innerWidth/2,width:0,top:view.innerHeight-20,bottom:view.innerHeight-20},W=Math.min(600,view.innerWidth-16),middle=box.left+box.width/2,left=Math.max(8,Math.min(view.innerWidth-W-8,middle-W/2));
  const add=this.anchor?.classList?.contains('tl-fxp-add'),point=add?box.top+box.height/2-32:box.top-8,above=point-8,below=view.innerHeight-box.bottom-16,over=above>=Math.min(420,below),height=Math.max(220,Math.min(576,over?above:below));
  this.root.style.cssText=`left:${Math.round(left)}px;width:${W}px;height:${Math.round(height)}px;top:${Math.round(over?point-height:box.bottom+8)}px;--arrow:${Math.round(Math.max(20,Math.min(W-20,middle-left)))}px`;this.root.dataset.side=over?'over':'under';
 }
 row({id,name,about,look,pro,disabled,iconUrl}){const star=this.favorites.has(id);return`<div class="tl-adder-row" data-effect="${esc(id)}" role="button" tabindex="-1"${disabled?' aria-disabled="true"':''}><span class="tl-adder-art" data-look="${esc(look)}">${pluginArtImage({id,iconUrl})||thumbnail(look)}</span><span class="tl-adder-text"><b>${pro?CROWN:''}${esc(name)}</b><small>${esc(disabled?'Not available on this track.':about)}</small></span><button type="button" class="tl-adder-star" tabindex="-1" aria-pressed="${star}" aria-label="${star?'Remove from':'Add to'} favorites">${STAR}</button></div>`;}
 paint(keep=false){
  const catalog=this.catalogs.get(this.kind);if(!catalog)return this.message('Reading the effects…');const top=this.list.scrollTop,focused=keep?this.doc.activeElement?.closest?.('.tl-adder-row')?.dataset.effect:null;
  const sections=effectSections(catalog,this.favorites);this.nav.innerHTML=sections.map(({name})=>`<button type="button" data-category="${esc(name)}">${esc(name)}</button>`).join('');
  if(this.query){const rows=searchEffects(catalog,this.query);this.list.innerHTML=rows.length?`<section>${rows.map(row=>this.row(row)).join('')}</section>`:`<p>No effect matches “${esc(this.query)}”.</p>`;this.list.scrollTop=0;this.mark(null);return;}
  this.list.innerHTML=sections.map(({name,about,items})=>`<section data-category="${esc(name)}"><h3>${esc(name)}</h3>${about?`<p>${esc(about)}</p>`:''}${items.map(row=>this.row(row)).join('')}</section>`).join('');
  this.list.scrollTop=keep?top:0;if(focused)this.list.querySelector(`[data-effect="${CSS.escape(focused)}"]`)?.focus({preventScroll:true});this.follow();
 }
 message(text,retry=false){this.nav.replaceChildren();this.list.innerHTML=`<p role="status">${esc(text)}</p>`;if(!retry)return;const button=this.doc.createElement('button');button.type='button';button.textContent='Try again';button.addEventListener('click',()=>{this.message('Reading the effects…');this.warm(this.kind).then(()=>this.root&&this.paint(),error=>this.root&&this.message(`The effects could not be read. ${error?.message||''}`.trim(),true));});this.list.append(button);}
 /** The category under the top edge is the lit one. */
 follow(){if(this.query)return;if(this.held)return this.mark(this.held);let name=null;for(const node of this.list.children)if(node.dataset.category&&(name===null||node.offsetTop<=this.list.scrollTop+24))name=node.dataset.category;this.mark(name);}
 mark(name){for(const button of this.nav.children){const on=button.dataset.category===name;if(on===(button.getAttribute('aria-current')==='true'))continue;button.setAttribute('aria-current',String(on));if(on)button.scrollIntoView({block:'nearest'});}}
 star(id){this.favorites.has(id)?this.favorites.delete(id):this.favorites.add(id);try{this.storage?.setItem(STORE,JSON.stringify([...this.favorites]));}catch{}this.paint(true);}
 choose(id){const item=(this.catalogs.get(this.kind)||[]).map(describeEffect).find(row=>row.id===id);if(!item||item.disabled)return;const pick=this.pick;this.close();Promise.resolve().then(()=>pick(item)).catch(this.fail);}
 key(event){
  event.stopPropagation();if(event.isComposing)return;const rows=[...this.list.querySelectorAll('.tl-adder-row:not([aria-disabled])')],at=rows.indexOf(event.target.closest?.('.tl-adder-row'));
  if(event.key==='Escape'){event.preventDefault();if(this.query){this.query=this.input.value='';this.paint();this.input.focus();}else this.close();}
  else if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();this.held=null;if(event.key==='ArrowUp'&&at<=0)return this.input.focus();const next=rows[at+(event.key==='ArrowDown'?1:-1)];next?.focus({preventScroll:true});next?.scrollIntoView({block:'nearest'});}
  else if(event.key==='Enter'&&!event.target.closest?.('button')){event.preventDefault();const row=rows[Math.max(0,at)];if(row&&(at>=0||this.query))this.choose(row.dataset.effect);}
 }
}
