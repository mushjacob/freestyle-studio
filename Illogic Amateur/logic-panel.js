import {throttleRange} from './live-input-throttle.js';
import {freestyleHost} from './freestyle-host-transport.js';
import {bindNativeAudioDrop,pickNativeAudio} from './native-audio-drop.js';
// LogicSDKSidecar identifies tracks by room key. Never infer a destination from a
// cloud lane number, display name, or the order in which tracks arrived.
export function logicTracks(state){
 const tracks=new Map();
 for(const [key,value] of Object.entries(state)){
  if(!/^lg\/tk\/[^/]+$/.test(key)||!['instrument','audio'].includes(value?.k))continue;
  const id=key.slice(6);
  tracks.set(id,{id,index:value.i,name:value.n||value.k,mix:[],regions:[],effects:[],routes:[]});
 }
 for(const [key,value] of Object.entries(state)){
  if(key.startsWith('lg/rg/')&&['a','p','m'].includes(value?.k)){
   tracks.get(value.tr)?.regions.push({key,value});continue;
  }
  const route=/^lg\/mix\/([^/]+)\/route\/(input|output|send\/[1-8])$/.exec(key);
  if(route&&typeof value?.name==='string'&&Number.isInteger(value.index)){
   tracks.get(route[1])?.routes.push({field:route[2],key,value});continue;
  }
  const match=/^lg\/(mix|fx)\/([^/]+)\/([^/]+)$/.exec(key);
  if(!match)continue;
  const [,type,id,field]=match,track=tracks.get(id);
  if(!track)continue;
  if(type==='fx'){
   const effect=value?.legacy?value:value?.state,slot=Number(field);
   if(effect?.name&&Number.isInteger(slot)&&slot>=1&&slot<=64)track.effects.push({key,slot,name:effect.name,value});
  }else if(['volume','pan'].includes(field)?Number.isFinite(value):['mute','solo'].includes(field)&&typeof value==='boolean'){
   track.mix.push({key,field,value});
  }
 }
 for(const track of tracks.values()){
  track.regions.sort((a,b)=>a.value.t-b.value.t);
  track.effects.sort((a,b)=>a.slot-b.slot);
  track.routes.sort((a,b)=>a.field.localeCompare(b.field));
  track.mix.sort((a,b)=>a.field.localeCompare(b.field));
 }
 return [...tracks.values()].sort((a,b)=>a.index-b.index);
}

// Logic 13 supplies host parameter IDs and formatted strings without the
// optional Logic 10 labels. Keep the actual IDs instead of guessing controls.
function parameterInfo(state,id){
 const detail=state.parameter_details?.[id];
 if(detail)return detail;
 if(state.scope==='host_parameters'&&state.version===1&&state.family==='audio_effect'&&
    /^(0|[1-9]\d{0,4})$/.test(id)&&Number(id)<=32767)return {name:'Parameter '+id};
}

export function logicEffectEdit(value,field,next){
 const state=value?.legacy===true?value:value?.state;
 if(!state?.name)return null;
 let update;
 if(field===null){
  if(typeof state.bypassed!=='boolean'||typeof next!=='boolean')return null;
  update={...state,bypassed:next};
 }else{
  const detail=parameterInfo(state,field);
  if(!detail?.name||detail.read_only===true||typeof state.parameters?.[field]!=='string'||
     typeof next!=='string'||!next.trim()||next.length>128)return null;
  update={...state,parameters:{...state.parameters,[field]:next}};
 }
 return value.legacy===true?update:{...value,state:update};
}

export function toggleLogicStep(value,row,step){
 const bits=value?.steps?.[row];
 if(value?.k!=='p'||!Array.isArray(value.steps)||typeof bits!=='string'||!/^[01]{1,128}$/.test(bits)||!Number.isInteger(step)||!bits[step])return null;
 const steps=value.steps.slice();
 steps[row]=bits.slice(0,step)+(bits[step]==='1'?'0':'1')+bits.slice(step+1);
 return {...value,steps};
}

export function logicPanel({getLive,anchor,notice}){
 function make(parent,tag,text){
  const node=document.createElement(tag);
  if(tag==='button')node.type='button';
  if(text!=null)node.textContent=text;
  parent.append(node);
  return node;
 }
 const toggle=document.createElement('button');toggle.type='button';toggle.hidden=true;
 toggle.className='logic-tracks-toggle';toggle.textContent='Logic Tracks';
 anchor.before(toggle);
 const panel=make(document.body,'section');
 panel.id='logic-live-panel';panel.hidden=true;
 panel.setAttribute('aria-label','Logic Pro live controls');
 toggle.setAttribute('aria-controls',panel.id);toggle.setAttribute('aria-expanded','false');
 const header=make(panel,'div'),close=make(header,'button','Close');
 make(header,'strong','Logic Pro · Live tracks');
 const content=make(panel,'div');
 const expanded=new Set();
 let bound=null,picture=null,editable=false,editing=false;
 function show(open){
  const changed=panel.hidden===open;
  panel.hidden=!open;toggle.setAttribute('aria-expanded',String(open));
  if(changed)window.dispatchEvent(new Event('logic-inspector-changed'));
  if(open)refresh();
 }
 toggle.onclick=()=>show(panel.hidden);close.onclick=()=>show(false);
 panel.addEventListener('keydown',event=>{if(event.key==='Escape'){show(false);toggle.focus();}event.stopPropagation();});
 panel.addEventListener('pointerdown',()=>{editing=true;});
 const end=()=>{if(editing){editing=false;requestAnimationFrame(refresh);}};
 window.addEventListener('pointerup',end,true);window.addEventListener('pointercancel',end,true);window.addEventListener('blur',end);
 function refresh(){
  const live=getLive();
  toggle.hidden=!live?.connected;
  if(toggle.hidden||bound&&live.controller!==bound){
   expanded.clear();bound=null;picture=null;show(false);content.replaceChildren();editing=false;
  }
  if(panel.hidden||editing)return;
  if(document.activeElement?.closest?.('#logic-live-panel input[type=text],#logic-live-panel input[type=number]'))return;
  const state=live.state(),session=live.controller;
  if(state===picture&&editable===live.canEdit)return;
  picture=state;bound=session;editable=live.canEdit;
  const tracks=logicTracks(state);
  const scroll=content.scrollTop,left=content.scrollLeft;
  content.replaceChildren();
  if(!tracks.length)make(content,'p','Waiting for Logic Pro tracks…');
  const ppq=Number.isSafeInteger(state['lg/ppq'])&&state['lg/ppq']>0?state['lg/ppq']:null;
  function send(key,value){
   if(live.controller!==session||!live.canEdit||!Object.hasOwn(live.state(),key)||!live.sendOps([[key,value]])){
    notice('Logic Pro did not receive the edit. Check the connection and editing access.');picture=null;refresh();return false;
   }
   return true;
  }
  for(const {id,name,mix,regions,effects,routes} of tracks){
   const strip=make(content,'article');strip.setAttribute('data-track-id',id);
   make(strip,'strong',name);
   const controls=make(strip,'div');
   for(const {key,field,value} of mix){
    const label=make(controls,'label',field);
    const input=make(label,'input');input.disabled=!editable;
    if(typeof value==='boolean'){
     input.type='checkbox';input.checked=value;
     input.onchange=()=>send(key,input.checked);
    }else{
     input.type='range';input.min=field==='pan'?'-1':'0';input.max='1';input.step='.001';input.value=value;
     throttleRange(input,v=>send(key,v));
    }
   }
   if(state['lg/tk/'+id]?.k==='audio'){
    const options={getLive,trackId:id,daw:'logic',getHost:freestyleHost,beatAt:()=>getLive().positionAt()?.beat??0,notice};
    bindNativeAudioDrop(strip,options);
    const add=make(controls,'button','Add audio at playhead');
    add.disabled=!editable;add.onclick=()=>pickNativeAudio(options);
   }
   for(const {field,key,value} of routes){
    const row=make(strip,'div');
    make(row,'span',field.replace('send/','Send ')+' · '+value.name);
    if(!field.startsWith('send/')||value.index<0||!Number.isFinite(value.level)||typeof value.muted!=='boolean')continue;
    const level=make(make(row,'label','Level'),'input'),mute=make(make(row,'label','Mute'),'input');
    level.type='range';level.min=0;level.max=1;level.step=.001;level.value=value.level;
    mute.type='checkbox';mute.checked=value.muted;
    level.disabled=mute.disabled=!editable;
    // One refusal ends this control's stream: the panel is drawn again once the pointer is up.
    let refused=false;
    function update(delta){
     if(refused)return;
     const current=live.state()[key];
     if(current?.index!==value.index||current.name!==value.name||!Number.isFinite(current.level)||typeof current.muted!=='boolean'){
      refused=true;notice('The send destination changed. Check the new routing.');picture=null;refresh();return;
     }
     if(live.positionAt()?.playing!==false){
      refused=true;notice('Stop Logic Pro playback to change a send.');picture=null;refresh();return;
     }
     send(key,{...current,...delta});
    }
    // The send level follows the drag (at most every 32 ms, last value wins, final value on release), as the
    // strip's volume and pan do. `update` reads the room's current object each time, so every op is a whole set.
    throttleRange(level,value=>{if(Number.isFinite(value))update({level:value});});
    mute.onchange=()=>update({muted:mute.checked});
   }
   for(const fx of effects){
    const state=fx.value.legacy?fx.value:fx.value.state;
    const group=make(strip,'details');group.setAttribute('data-effect-key',fx.key);group.open=expanded.has(fx.key);
    group.ontoggle=()=>{if(group.isConnected)group.open?expanded.add(fx.key):expanded.delete(fx.key);};
    make(group,'summary',fx.slot+' · '+fx.name);
    const change=(field,next)=>{
     const current=live.state()[fx.key];
     if(current!==fx.value){notice('This effect changed. Check its new settings and try again.');refresh();return;}
     const update=logicEffectEdit(current,field,next);
     if(update)send(fx.key,update);
    };
    if(typeof state.bypassed==='boolean'){
     const bypass=make(make(group,'label','Bypass'),'input');
     bypass.type='checkbox';bypass.checked=state.bypassed;bypass.disabled=!editable;
     bypass.onchange=()=>change(null,bypass.checked);
    }
    for(const [id,value] of Object.entries(state.parameters||{})){
     const detail=parameterInfo(state,id);
     if(!detail?.name||typeof value!=='string'||detail.read_only===true)continue;
     const label=make(group,'label',detail.name);
     const input=make(label,'input');input.type='text';input.value=value;input.disabled=!editable;input.maxLength=128;
     make(label,'span',detail.unit||'');
     input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();input.blur();}else if(e.key==='Escape'){e.stopPropagation();input.value=value;input.blur();}};
     input.onchange=()=>change(id,input.value);input.onblur=()=>requestAnimationFrame(refresh);
    }
   }
   for(const {key,value} of regions){
    const row=make(strip,'div'),name=value.n||value.fn||({p:'Pattern',a:'Audio',m:'MIDI'})[value.k];
    const jump=make(row,'button',name);jump.disabled=!editable||!ppq;
    jump.onclick=()=>{if(live.controller===session)live.transport('seek',value.t/ppq);};
    if(ppq){
     const start=make(make(row,'label','Beat'),'input');
     start.type='number';start.step='any';start.min=1;start.disabled=!editable;
     start.value=+(1+value.t/ppq).toFixed(5);
     start.onchange=()=>{
      const t=Math.round((start.valueAsNumber-1)*ppq);
      if(Number.isSafeInteger(t)&&t>=0&&live.state()[key]===value)send(key,{...value,t});
      else notice('Check the beat and the latest region before moving it.');
     };
     start.onblur=()=>requestAnimationFrame(refresh);
     make(row,'span',`${+(value.l/ppq).toFixed(3)} beats`);
    }
    const mute=make(make(row,'label','Mute'),'input');
    mute.type='checkbox';mute.checked=value.m===true;mute.disabled=!editable;
    mute.onchange=()=>{
     if(live.state()[key]!==value)return refresh();
     const next={...value,m:true};if(!mute.checked)delete next.m;send(key,next);
    };
    // A pattern op is a full region, so rebase each gesture on the latest
    // received rows and hold further clicks until the room echoes this edit.
    if(value.k!=='p'||!Array.isArray(value.steps))continue;
    const grid=make(strip,'fieldset');grid.disabled=!editable;
    value.steps.slice(0,128).forEach((bits,r)=>{
     if(typeof bits!=='string'||!/^[01]{1,128}$/.test(bits))return;
     const line=make(grid,'div');
     make(line,'span',r+1);
     [...bits].forEach((bit,s)=>{
      const step=make(line,'button');step.setAttribute('aria-pressed',String(bit==='1'));
      step.setAttribute('aria-label',`${name} row ${r+1} step ${s+1}`);
      step.onclick=()=>{
       const current=live.state()[key];
       if(!current||current.tr!==value.tr||current.steps?.[r]?.[s]!==bit){refresh();return;}
       const next=toggleLogicStep(current,r,s);
       if(next&&send(key,next)){
        grid.disabled=true;
        setTimeout(()=>{if(grid.isConnected){picture=null;refresh();}},1500);
       }
      };
     });
    });
   }
  }
  content.scrollTop=scroll;content.scrollLeft=left;
 }
 return {refresh,get open(){return !panel.hidden;},close(){show(false);},focus(id,effectKey){
  show(true);const target=Array.from(content.children).find(strip=>strip.dataset.trackId===id);
  if(!target)return;
  const group=effectKey&&Array.from(target.querySelectorAll('details')).find(el=>el.dataset.effectKey===effectKey);
  if(group){group.open=true;expanded.add(effectKey);}
  content.scrollTop=(group||target).offsetTop-content.offsetTop;
 }};
}
