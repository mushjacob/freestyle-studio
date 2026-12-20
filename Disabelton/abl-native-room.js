import {throttleRange} from './live-input-throttle.js';
import {watchNumber,reflectNumber} from './abl-number-edit.js';
// Remote Script IDs are stable across reordering. Never use Mozart channel
// numbers, names or array indices as Live object IDs.
export function liveTracks(state){
 const rows=[];
 for(const [key,value] of Object.entries(state)){
  if(!/^al\/t\/[^/]+$/.test(key)||!['a','m','g','r'].includes(value?.k))continue;
  const id=key.slice(5);
  rows.push({id,kind:value.k,order:String(value.o||''),name:String(state['al/mx/'+id+'/name']||id)});
 }
 rows.sort((a,b)=>Number(a.kind==='r')-Number(b.kind==='r')||(a.order<b.order?-1:a.order>b.order?1:a.id.localeCompare(b.id)));
 for(const [index,row] of rows.entries()){
  row.index=index;row.name=row.name.replace(/^#(?=[ -])/,String(index+1));
 }
 if(Number.isFinite(state['al/mx/M/vol']))rows.push({id:'M',name:'Main',kind:'M'});
 return rows;
}

export function liveControls(state){
 const controls=[],groups=new Map(),parametersByDevice=new Map();
 for(const [key,value] of Object.entries(state)){
  const match=/^(al\/d\/[^/]+)\/p\/(.+)$/.exec(key);if(!match)continue;
  if(!parametersByDevice.has(match[1]))parametersByDevice.set(match[1],new Map());
  parametersByDevice.get(match[1]).set(match[2],value);
 }
 for(const row of liveTracks(state)){
  const group={name:row.name,items:[]};
  groups.set(row.id,group);controls.push(group);
  for(const [label,field,min,max] of [['Volume','vol',0,1],['Pan','pan',-1,1],['Mute','mute'],['Solo','solo']]){
   const key='al/mx/'+row.id+'/'+field;
   if(Number.isFinite(state[key]))group.items.push({label,key,min,max,type:min===undefined?'checkbox':'range',value:state[key]});
  }
 }
 for(const [key,obj] of Object.entries(state)){
  if(/^al\/[ac]\/[^/]+\/[^/]+$/.test(key)&&obj){
   const group=groups.get(key.split('/')[2]);if(!group)continue;
   const name=String(state[key+'/name']||'Clip')+(Number.isFinite(obj.s)?' · beat '+(obj.s+1):' · Session');
   if(Number.isFinite(state[key+'/mute']))group.items.push({label:name+' mute',type:'checkbox',key:key+'/mute',value:state[key+'/mute']});
   if(Number.isFinite(state[key+'/gain']))group.items.push({label:name+' gain',type:'range',key:key+'/gain',value:state[key+'/gain'],min:0,max:1});
  }
  if(!/^al\/d\/[^/]+$/.test(key)||!obj)continue;
  const group=groups.get(obj.in);if(!group)continue;
  const snapshot=state[key+'/pv'],parameters=new Map(snapshot?.[0]===obj.c?Object.entries(snapshot[1]||{}):[]);
  const name=String(state[key+'/name']||obj.n||obj.c);
  const prefix=key+'/p/';
  for(const [param,value] of parametersByDevice.get(key)||[])parameters.set(param,value);
  for(const [param,value] of parameters)if(Number.isFinite(value))group.items.push({label:name+' · '+param,type:'number',key:prefix+param,value});
 }
 return controls;
}

export function installLiveMixer({layout,anchor,tempo,notice,getLive}){
 const create=(tag,text)=>{const el=document.createElement(tag);if(text)el.textContent=text;return el;};
 const button=create('button','Live mixer'),panel=create('section');
 button.type='button';button.hidden=true;button.setAttribute('aria-expanded','false');
 panel.id='abl-live-mixer';panel.hidden=true;panel.setAttribute('aria-label','Ableton Live controls');button.setAttribute('aria-controls',panel.id);
 anchor.before(button);document.body.append(panel);
 let pending=false,receiving=false,shape='',fields=new Map(),active=false,source=null,previousView=null;
 function toggle(show){
  button.setAttribute('aria-expanded',String(show));panel.hidden=!show;
  if(show)refresh();else{fields.clear();shape='';panel.replaceChildren();}
 }
 button.onclick=()=>toggle(panel.hidden);
 panel.onkeydown=e=>{if(e.key==='Escape'){toggle(false);button.focus();}e.stopPropagation();};
 function edit(key,value,controller){
  const live=getLive();
  if(live?.controller!==controller||!Number.isFinite(value)||!live?.sendOps([[key,value]])){
   notice('Unable to change this control in Live.');refresh();
  }
 }
 function build(groups,controller){
  fields.clear();panel.replaceChildren();
  const close=create('button','Close');close.onclick=()=>toggle(false);panel.append(close,create('strong','Ableton Live'));
  if(!groups.length)panel.append(create('p','Waiting for the desktop track list…'));
  for(const group of groups){
   const section=create('details');section.open=groups.length<=5;section.append(create('summary',group.name));panel.append(section);
   for(const item of group.items){
    const label=create('label',item.label),input=create('input');input.type=item.type;fields.set(item.key,input);
    if(item.type==='range'){input.min=item.min;input.max=item.max;input.step='0.001';}
    if(item.type==='number'){input.step='any';watchNumber(input,refresh);}
    if(item.type==='range')throttleRange(input,v=>edit(item.key,v,controller));
    else input.onchange=()=>edit(item.key,item.type==='checkbox'?Number(input.checked):input.valueAsNumber,controller);
    label.append(input);section.append(label);
   }
  }
 }
 let savedTempo;
 function refresh(){
  if(pending)return;pending=true;
  requestAnimationFrame(()=>{
   pending=false;const live=getLive();button.hidden=!live?.connected;
   if(button.hidden){
    source=null;previousView=null;
    if(active){tempo.min='10';tempo.max='522';tempo.disabled=savedTempo.disabled;tempo.value=savedTempo.value;tempo.title=savedTempo.title;active=false;}
    if(!panel.hidden)toggle(false);return;
   }
   if(!active)savedTempo={value:tempo.value,disabled:tempo.disabled,title:tempo.title};
   tempo.disabled=!live.canEdit;tempo.title='Live tempo (BPM)';
   active=true;const state=live.state(),view=state['al/view'];
   tempo.min='20';tempo.max='999';
   if(Number.isFinite(state.tempo)&&document.activeElement!==tempo&&!tempo.dataset?.dragging)tempo.value=state.tempo;
   if(view&&view!==previousView){
    previousView=view;
    receiving=true;
    try{
     const main=view.main==='Session'?'session':view.main==='Arranger'?'arrangement':null;
     if(main&&main!==layout.currentView())layout.setView(main);
     if(view.detail===false&&layout.detailVisible())layout.toggleDetail(false);
     if(view.detail===true){
      const kind=view.clipPanel?'clip':view.devicePanel?'device':layout.detailKind();
      if(!layout.detailVisible()||layout.detailKind()!==kind)layout.showDetail(kind);
     }
    }finally{receiving=false;}
   }
   if(panel.hidden)return;
   const groups=liveControls(state),signature=JSON.stringify(groups,(k,v)=>k==='value'?undefined:v);
   if(shape!==signature||source!==live.controller){shape=signature;source=live.controller;build(groups,source);}
   for(const group of groups)for(const item of group.items){
    const input=fields.get(item.key);input.disabled=!live.canEdit;
    if(item.type==='checkbox')input.checked=!!item.value;
    else reflectNumber(input,item.value);
   }
  });
 }
 layout.onChange(({view,detail,reason})=>{
  if(receiving||!['view','detail'].includes(reason))return;
  const live=getLive(),previous=live?.state()['al/view'];
  if(!live?.canEdit||!previous)return;
  const main=view==='session'?'Session':'Arranger';
  if(reason==='view'&&main===previous.main)return;
  const patch=reason==='view'?{main}:{detail:detail.visible,clipPanel:detail.visible&&detail.kind==='clip',devicePanel:detail.visible&&detail.kind==='device'};
  if(!live.sendOps([['al/view',{...previous,...patch}]]))notice('Unable to change the Live view.');
 });
 return {refresh};
}
