import {logicVoice} from './logic-live.js';

const pitches=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
const label=p=>pitches[p%12]+(Math.floor(p/12)-2);
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const rowHeight=17;
const byTiming=(a,b)=>a[0]-b[0]||a[1]-b[1]||a[2]-b[2]||a[3]-b[3]||a[4]-b[4];

export function nativePiano({getLive,send,notice}){
 const make=(parent,tag,cls,text)=>{
  const node=document.createElement(tag);node.className=cls;
  if(tag==='button')node.type='button';
  if(text!=null)node.textContent=text;
  parent.append(node);return node;
 };
 const host=make(document.querySelector('#piano'),'div','native-roll');
 const toolbar=make(host,'div','native-roll-toolbar'),regions=make(toolbar,'select','');
 regions.setAttribute('aria-label','Logic MIDI region');
 const status=make(toolbar,'span','');
 const velocity=make(toolbar,'input','');
 velocity.type='range';velocity.min=1;velocity.max=127;velocity.value=100;velocity.title='Velocity';velocity.setAttribute('aria-label','Velocity');
 const remove=make(toolbar,'button','','Delete note');
 const viewport=make(host,'div','native-roll-viewport'),body=make(viewport,'div','native-roll-body');
 const keys=make(body,'div','native-roll-keys'),grid=make(body,'div','native-roll-grid');
 let key=null,value=null,ppq=960,selected=null,editable=false,voice=null,displayed=null,pending=null,patternList='';
 let pixelsPerTick=0,needsCenter=false;
 function centerNotes(){
  if(!needsCenter||!value||!viewport.clientHeight)return;
  viewport.scrollTop=Math.max(0,(127-(value.nt[0]?.[2]??60))*rowHeight-viewport.clientHeight/2);
  needsCenter=false;
 }
 new ResizeObserver(centerNotes).observe(viewport);
 function release(){voice?.release();voice=null;}
 function preview(pitch,level){
  release();
  const live=getLive();
  if(!editable||!value||live.controller?.noteChannel?.name!==value.tr)return;
  voice=logicVoice(live,pitch,level/127,notice);
 }
 window.addEventListener('blur',release);
 for(let p=127;p>=0;p--){
  const black=pitches[p%12].includes('♯');
  const button=make(keys,'button',black?'black-key':'',p%12===0?label(p):'');
  button.title=label(p);button.setAttribute('aria-label',label(p));
  button.onpointerdown=e=>{
   if(e.button!==0)return;
   e.preventDefault();button.setPointerCapture(e.pointerId);preview(p,Number(velocity.value));
  };
  button.onlostpointercapture=release;
 }
 function select(index){
  selected=index;
  const note=value?.nt?.[index];
  remove.disabled=!editable||!note;
  velocity.disabled=!editable||!value;
  if(note)velocity.value=note[3];
  status.textContent=note?label(note[2])+' · Velocity '+note[3]:'Double-click to add a note';
  for(const node of grid.children)node.classList.toggle('selected',node.dataset.index===String(index));
 }
 function commit(index,replacement){
  if(!editable||!value||pending)return;
  const live=getLive();
  if(live.state()[key]!==value){notice('This MIDI region just changed. Select the note again.');return;}
  const nt=value.nt.slice();
  if(index==null)nt.push(replacement);
  else if(replacement)nt[index]=replacement;
  else nt.splice(index,1);
  nt.sort(byTiming);
  if(!send(key,{...value,nt}))return;
  selected=replacement?nt.indexOf(replacement):null;
  const edit=pending={key,value};
  grid.classList.add('pending');
  setTimeout(()=>{if(pending===edit){pending=null;grid.classList.remove('pending');paint();}},1800);
 }
 remove.onclick=()=>{if(selected!=null)commit(selected,null);};
 velocity.oninput=()=>{status.textContent='Velocity '+velocity.value;};
 velocity.onchange=()=>{
  if(selected==null)return;
  const note=value.nt[selected].slice();note[3]=Number(velocity.value);commit(selected,note);
 };
 function place(el,note){
  el.style.left=((note[0]-(value.so||0))*pixelsPerTick)+'px';
  el.style.width=Math.max(4,note[1]*pixelsPerTick-1)+'px';
  el.style.top=((127-note[2])*rowHeight)+'px';
 }
 function paint(){
  grid.replaceChildren();
  if(!value){select(null);return;}
  pixelsPerTick=Math.min(512/ppq,Math.max(80/ppq,Math.min(900,viewport.clientWidth-56)/value.l));
  grid.style.width=(value.l*pixelsPerTick)+'px';grid.style.setProperty('--beat-px',ppq*pixelsPerTick+'px');
  for(const [index,note] of value.nt.entries()){
   if(note[0]-(value.so||0)>=value.l||note[0]+note[1]<=(value.so||0))continue;
   const el=make(grid,'button','native-note');
   place(el,note);
   el.dataset.index=index;el.title=label(note[2])+' · Velocity '+note[3];
   el.setAttribute('aria-label',el.title);el.style.setProperty('--strength',note[3]/127);
   el.oncontextmenu=e=>{e.preventDefault();commit(index,null);};
   el.onpointerdown=e=>{
    if(e.button!==0||pending)return;
    e.preventDefault();select(index);if(!editable)return;
    const origin=value,offset=origin.so||0,resize=el.getBoundingClientRect().right-e.clientX<6;
    el.setPointerCapture(e.pointerId);preview(note[2],note[3]);
    const next=note.slice();
    el.onpointermove=m=>{
     if(origin!==value)return;
     const unit=m.altKey?1:ppq/4;
     const dt=Math.round((m.clientX-e.clientX)/pixelsPerTick/unit)*unit;
     if(resize)next[1]=clamp(note[1]+dt,1,offset+origin.l-note[0]);
     else{
      next[0]=clamp(note[0]+dt,offset,Math.max(offset,offset+origin.l-note[1]));
      next[2]=clamp(note[2]+Math.round((e.clientY-m.clientY)/rowHeight),0,127);
     }
     place(el,next);
    };
    el.onpointerup=()=>{
     if(origin===value&&byTiming(next,note)!==0)commit(index,next);
    };
    el.onlostpointercapture=()=>{release();el.onpointermove=null;el.onpointerup=null;if(!pending&&origin===value)place(el,note);};
   };
  }
  select(value.nt[selected]?selected:null);
 }
 grid.ondblclick=e=>{
  if(!value||!editable||e.target!==grid||pending)return;
  const rect=grid.getBoundingClientRect(),unit=ppq/4;
  const start=clamp(Math.floor((e.clientX-rect.left)/pixelsPerTick/unit)*unit,0,value.l-1);
  const pitch=clamp(127-Math.floor((e.clientY-rect.top)/rowHeight),0,127);
  commit(null,[start+(value.so||0),Math.min(unit,value.l-start),pitch,Number(velocity.value),1]);
 };
 function render(tracks,resolution,canEdit,chosen){
  const midi=tracks.flatMap(t=>t.regions.filter(r=>r.value.k==='m'&&r.value.l>0&&Array.isArray(r.value.nt)&&r.value.nt.every(n=>Array.isArray(n)&&n.length===5&&n.every(Number.isFinite))).map(r=>({...r,name:t.name})));
  const next=midi.find(r=>r.key===(chosen||key))||midi[0];
  const list=JSON.stringify(midi.map(r=>[r.key,r.name,r.value.n]));
  if(list!==patternList){
   patternList=list;regions.replaceChildren();
   if(!midi.length)make(regions,'option','','No MIDI regions');
   for(const r of midi)make(regions,'option','',r.name+' · '+(r.value.n||'MIDI')).value=r.key;
  }
  if(next?.value===value&&editable===canEdit&&ppq===resolution)return;
  release();pending=null;grid.classList.remove('pending');
  key=next?.key;value=next?.value;ppq=resolution;editable=canEdit;
  regions.value=key||'';regions.disabled=!value;viewport.hidden=!value;
  const changed=displayed!==key;
  if(changed)selected=null;
  displayed=key;
  paint();
  if(!value)status.textContent='Create or select a MIDI region in Logic Pro.';
  else if(changed){needsCenter=true;centerNotes();}
 }
 regions.onchange=()=>{key=regions.value;redraw();};
 let redraw=()=>{};
 return {render(tracks,ppq,editable,chosen){redraw=()=>render(tracks,ppq,editable);render(tracks,ppq,editable,chosen);},
  clear(){release();render([],960,false);redraw=()=>{};}};
}
