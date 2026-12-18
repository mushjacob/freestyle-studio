import {logicEffectEdit} from './logic-panel.js';
import {throttleInput} from './live-input-throttle.js';
// Live strips are keyed by the same room track identities as the timeline.
// The abbreviated names from Logic's control surface are display hints only.
export function nativeMixer({openInspector,openEffect,bypass,select,write,send,setPan,endDrag,beginDrag}){
 const mixer=document.querySelector('#mixer'),host=document.createElement('div');
 host.id='logic-native-mixer';mixer.append(host);
 const strips=new Map();
 const create=(parent,tag,name='',text='')=>{
  const el=document.createElement(tag);
  if(tag==='button')el.type='button';
  el.className=name;el.textContent=text;parent.append(el);return el;
 };
 function createStrip(id){
  const el=create(host,'article');el.dataset.logicTrack=id;
  const heading=create(el,'button','native-strip-name'),source=create(el,'span','native-source');
  const fx=create(el,'section','native-insert-list');
  const pan=create(el,'span','logic-knob');
  pan.setAttribute('role','slider');pan.setAttribute('aria-label','Pan');pan.setAttribute('aria-valuemin',-64);pan.setAttribute('aria-valuemax',63);
  const readout=create(el,'output');
  const volume=create(el,'input');
  volume.type='range';volume.min=0;volume.max=1;volume.step=.001;volume.setAttribute('aria-label','Volume');
  const controls=create(el,'div');
  const mute=create(controls,'button','','M'),solo=create(controls,'button','','S');
  mute.setAttribute('aria-label','Mute');solo.setAttribute('aria-label','Solo');
  const strip={el,heading,source,fx,pan,readout,volume,mute,solo,mix:{}};
  el.onpointerdown=()=>{if(!strip.surface)select(id);};
  heading.onclick=()=>{if(!strip.surface){select(id);openInspector(id);}};
  mute.onclick=()=>write(id,'mute',!strip.mix.mute);
  solo.onclick=()=>write(id,'solo',!strip.mix.solo);
  volume.onpointerdown=e=>{beginDrag(volume);volume.setPointerCapture(e.pointerId);};
  volume.onlostpointercapture=endDrag;
  const sendVolume=throttleInput(v=>{if(strip.surface)send(strip.surface+'vol',v);else write(id,'volume',v);});
  volume.oninput=()=>{readout.value=Math.round(volume.value*100)+'%';sendVolume(Number(volume.value));};
  for(const type of ['change','pointerup','lostpointercapture'])volume.addEventListener(type,()=>sendVolume.flush());
  const writePan=throttleInput(v=>write(id,'pan',v));
  function changePan(raw){
   const value=Math.max(-1,Math.min(1,raw));setPan(pan,value);writePan(value);
  }
  pan.onpointerdown=e=>{
   if(e.button!==0||pan.tabIndex<0)return;
   e.preventDefault();beginDrag(pan);pan.setPointerCapture(e.pointerId);
   const initial=strip.mix.pan;
   pan.onpointermove=m=>changePan(initial+(m.clientX-e.clientX+e.clientY-m.clientY)/90);
  };
  pan.onlostpointercapture=()=>{pan.onpointermove=null;writePan.flush();endDrag();};
  pan.ondblclick=()=>{if(pan.tabIndex>=0)changePan(0);};
  pan.onkeydown=e=>{
   if(pan.tabIndex<0||!e.key.startsWith('Arrow'))return;
   e.stopPropagation();e.preventDefault();
   changePan(strip.mix.pan+(['ArrowRight','ArrowUp'].includes(e.key)?1:-1)/64);
  };
  return strip;
 }
 function highlight(id){
  for(const [key,strip] of strips)strip.el.classList.toggle('native-selected',id===key);
 }
 function render(tracks,state,visible,editable){
  const known=new Set();
  let index=0;
  // The surface reports output strips after the top-level tracks. They
  // lack track UUIDs and must never inherit a drum child’s mixer controls.
  const count=state['lg/mx/count'],outputs=[];
  if(Number.isInteger(count)&&count>0&&count<=256&&/^master$/i.test(state['lg/mx/'+count+'/name'])){
   const roots=tracks.filter(t=>!state['lg/tk/'+t.id]?.parent).length;
   for(let i=count===roots+2?count-1:count;i<=count;i++){
    const name=state['lg/mx/'+i+'/name'];
    if(typeof name!=='string'||!name)continue;
    outputs.push({id:'surface:'+i,index:i,name,kind:'output',effects:[],mix:[],surface:'lg/mx/'+(i===count?0:i)+'/'});
   }
  }
  for(const track of [...tracks,...outputs]){
   const {id,name,effects,kind}=track;
   known.add(id);
   const strip=strips.get(id)||createStrip(id);strips.set(id,strip);
   const {el,heading,source,fx,pan,readout,volume,mute,solo}=strip;
   if(host.children[index]!==el)host.insertBefore(el,host.children[index]||null);
   index++;
   strip.surface=track.surface;el.classList.toggle('stack-child',!!track.parent&&!visible.has(id));
   el.classList.toggle('output-strip',!!track.surface);el.dataset.kind=track.stack?'stack':track.kind;
   heading.disabled=!!track.surface;
   heading.textContent=name;heading.title=track.surface?name:name+' · Open channel settings and routing';
   const prefix='lg/mx/'+track.index+'/';
   source.textContent=track.surface?'Output':kind==='audio'?'Audio':track.stack?'Stack':visible.has(id)&&state[prefix+'inst']||'Instrument';
   const slots=effects.map(effect=>effect.name);
   if((track.surface||!track.parent)&&!slots.length){
    for(let i=1;i<=8;i++)if(typeof state[prefix+'fx/'+i]==='string')slots.push(state[prefix+'fx/'+i]);
   }
   strip.effects=effects;
   // Keep pointer targets stable while other controls and meters update.
   const signature=JSON.stringify([slots,editable,effects.map(e=>[e.key,(e.value.legacy?e.value:e.value.state).bypassed])]);
   if(strip.signature!==signature){
    strip.signature=signature;fx.replaceChildren();
    if(!effects.length){
     const button=create(fx,'button','native-inserts',slots.join(' · ')||'Audio FX');
     button.disabled=!!track.surface;button.title=slots.join(', ')||'Open live track settings';
     button.onclick=()=>openInspector(id);
    }
    effects.forEach((effect,i)=>{
     const row=create(fx,'div','native-slot');
     const state=effect.value.legacy?effect.value:effect.value.state;
     if(typeof state.bypassed==='boolean'){
      const power=create(row,'button','native-power','⏻');
      power.title=(state.bypassed?'Enable ':'Bypass ')+effect.name;
      power.setAttribute('aria-label',power.title);power.setAttribute('aria-pressed',String(!state.bypassed));
      power.disabled=!editable;
      power.onclick=()=>{
       const current=strip.effects[i],update=logicEffectEdit(current.value,null,!state.bypassed);
       if(update)bypass(current,update);
      };
     }
     const button=create(row,'button','native-inserts',effect.name);
     button.title='Insert '+effect.slot+' · '+effect.name;
     button.onclick=()=>openEffect(id,effect.key);
    });
   }
   const mix=strip.mix=Object.fromEntries(track.mix.map(m=>[m.field,m.value]));
   if(track.surface)mix.volume=state[track.surface+'vol'];
   mute.disabled=!editable||typeof mix.mute!=='boolean';solo.disabled=!editable||typeof mix.solo!=='boolean';
   mute.setAttribute('aria-pressed',String(mix.mute===true));solo.setAttribute('aria-pressed',String(mix.solo===true));
   pan.tabIndex=editable&&Number.isFinite(mix.pan)?0:-1;pan.setAttribute('aria-disabled',String(pan.tabIndex<0));
   pan.hidden=!!track.surface;mute.parentElement.hidden=!!track.surface;
   setPan(pan,mix.pan??0);
   volume.disabled=!editable||!Number.isFinite(mix.volume);
   volume.value=mix.volume??0;readout.value=Number.isFinite(mix.volume)?Math.round(mix.volume*100)+'%':'—';
  }
  for(const [id,strip] of strips)if(!known.has(id)){strip.el.remove();strips.delete(id);}
 }
 return {render,highlight,clear:()=>{strips.clear();host.replaceChildren();}};
}
