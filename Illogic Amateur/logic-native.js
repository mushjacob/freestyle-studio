import {throttleInput,throttleRange} from './live-input-throttle.js';
import {toggleLogicTake,stopLogicTake} from './logic-live-take.js';
import {paintLogicWave} from './logic-live-wave.js';
import {freestyleHost} from './freestyle-host-transport.js';
import {bindNativeAudioDrop} from './native-audio-drop.js';
import {nativePiano} from './logic-native-piano.js';
import {nativeLanes,paintNativeLane} from './logic-native-automation.js';
import {nativeMixer} from './logic-native-mixer.js';
import {logicTracks,toggleLogicStep} from './logic-panel.js';
import {logicTrackHeaderHtml} from './logic-shell.js';

// Keep room UUIDs throughout. Display row numbers change as stacks open and
// close, and a project imported from disk may have different lanes entirely.
function trackTree(state){
 const tracks=logicTracks(state);
 for(const row of tracks){
  const value=state['lg/tk/'+row.id];
  row.kind=value.k;row.stack=value.stack===true;row.parent=value.parent;
  row.collapsed=value.collapsed!==false;
 }
 // Older projects have no stack metadata. A terminal drum pattern with one
 // consecutive, empty software instrument per row can still fold visually.
 // This display hint never changes the track or region used for an edit.
 if(!tracks.some(t=>t.stack||t.parent)){
  for(const [i,track] of tracks.entries()){
   const rows=track.regions.find(r=>r.value.k==='p')?.value.steps?.length;
   if(!rows||rows<2||tracks.length!==i+1+rows||state['lg/mx/'+track.index+'/inst']!=='DMD')continue;
   const children=tracks.slice(i+1);
   if(!children.every((t,n)=>t.kind==='instrument'&&!t.regions.length&&t.index===track.index+n+1))continue;
   track.stack=true;
   for(const child of children)child.parent=track.id;
  }
 }
 return tracks;
}

function paintPreview(canvas,region){
 const ctx=canvas.getContext('2d');
 const width=canvas.width=640,height=canvas.height=64;
 if(region.k==='p'&&Array.isArray(region.steps)){
  const rows=region.steps.slice(0,128),h=height/Math.min(12,rows.length||1);
  for(const [y,bits] of rows.slice(0,12).entries()){
   if(typeof bits!=='string'||!bits.length)continue;
   const w=width/bits.length;
   for(let x=0;x<bits.length;x++){
    ctx.fillStyle=bits[x]==='1'?'#fff9ca':'#ffffff35';
    ctx.fillRect(x*w+1,y*h,w-3,h*.66);
   }
  }
 }else if(region.k==='m'&&Array.isArray(region.nt)){
  ctx.fillStyle='#daf1c8';
  for(const note of region.nt){
   if(!Array.isArray(note))continue;
   const [tick,length,pitch]=note;
   ctx.fillRect(width*(tick-(region.so||0))/region.l,height*(1-pitch/128),Math.max(2,width*length/region.l),3);
  }
 }
}

// Timeline positions are project ticks. Audio bounds are source *frames*.
// Keep the opposite edge sample-exact. Unknown or stretched media cannot
// safely use the constant-tempo conversion.
function trimAudio(value,edge,tick,ppq,bpm){
 const {o,frames,sr,t,l}=value;
 if(![o,frames,sr,t,l,ppq,tick].every(Number.isSafeInteger)||o<0||frames<=0||sr<=0||ppq<=0||
    !Number.isFinite(bpm)||bpm<=0||value.bpm!=null&&Math.abs(value.bpm-bpm)>.0001)return null;
 const perTick=sr*60/(bpm*ppq);
 if(Math.abs(frames/perTick-l)>1)return null;
 const left=edge==='left',cut=left?tick-t:t+l-tick;
 if(cut<=0)return value;
 if(l-cut<4)return null;
 const removed=Math.round(cut*perTick);
 if(removed<1||removed>=frames)return null;
 return {...value,t:left?tick:t,l:l-cut,o:left?o+removed:o,frames:frames-removed};
}

export function nativeTimeline({getLive,viewport,cloud,getView,setView,gutter,notice,openInspector,inspector,openSteps,openPiano,quantize,setMixerFilter}){
 const lanes=document.createElement('div');lanes.id='logic-native-lanes';cloud.after(lanes);
 let previousMixerFilter=null,automation=false;
 let saved=null,session=null,snapshot=null,selected=null,armed=null,editable=false,drag=null,frame=0;
 const folds=new Map(),rows=new Map();
 const piano=nativePiano({getLive,send,notice});
 let showMidi=null;
 const mixer=nativeMixer({write,send,setPan,select,openInspector,
  openEffect:(id,key)=>inspector.focus(id,key),
  bypass:(fx,change)=>{
   const current=getLive()?.state()[fx.key];
   if(current!==fx.value){notice('The insert changed. Check its current settings.');return;}
   send(fx.key,change);
  },endDrag,beginDrag:el=>{drag=el;}});
 const steps=document.createElement('div');steps.id='logic-native-steps';
 document.querySelector('#rack-channels').before(steps);
 let selectedPattern=null,previousPattern=null,previousNames='',pending=null;
 function paintSteps(tracks){
  const patterns=tracks.flatMap(t=>t.regions.filter(r=>r.value.k==='p'&&Array.isArray(r.value.steps)));
  const pattern=patterns.find(r=>r.key===selectedPattern)||patterns[0];
  const children=tracks.filter(t=>t.parent===pattern?.value.tr&&t.parent);
  const names=JSON.stringify([editable,...children.map(t=>[t.id,t.name,valueOf(t.id,'mute'),valueOf(t.id,'solo')])]);
  // Ignore an intermediate echo of our own clicks while a newer grid is
  // still in flight. Any other desktop grid takes precedence.
  function projected(key,value){
   if(pending&&pending.key===key&&pending.echoes.has(JSON.stringify(value?.steps)))return {...value,steps:pending.steps};
   pending=null;
   return value;
  }
  const displayed=projected(pattern?.key,pattern?.value);
  if(previousPattern===pattern?.value&&previousNames===names)return;
  previousPattern=pattern?.value;previousNames=names;
  const scroll=steps.scrollTop;steps.replaceChildren();
  const heading=document.createElement('div');heading.className='native-step-title';
  heading.textContent=pattern?.value.n||(!pattern?'Select a pattern region in Logic Pro.':'Pattern');
  steps.append(heading);if(!pattern)return;
  const {key,value}=pattern;
  displayed.steps.slice(0,128).forEach((bits,i)=>{
   if(typeof bits!=='string'||!/^[01]{1,128}$/.test(bits))return;
   const row=document.createElement('div'),name=value.stepNames?.[i]||children[i]?.name?.split(' - ')[0]||'Row '+(i+1);
   row.className='native-step-line';
   const hue=/kick|bass/i.test(name)?317:/hat|ride|crash/i.test(name)?178:/snare|rim|clap/i.test(name)?35:231;
   row.style.setProperty('--row-hue',hue);
   const label=document.createElement('span');label.textContent=name;row.append(label);
   // A sequencer assignment can be in a different order to the drum stack.
   // Expose child channel controls only for an unambiguous SDK label.
   const assignment=typeof value.stepNames?.[i]==='string'?value.stepNames[i].trim():'';
   const matched=assignment&&children.filter(t=>t.name===assignment||t.name.split(' - ')[0]===assignment);
   if(matched?.length===1){
    const id=matched[0].id;
    for(const field of ['mute','solo']){
     const current=valueOf(id,field);
     if(typeof current!=='boolean')continue;
     const button=document.createElement('button');button.type='button';button.disabled=!editable;
     button.textContent=field==='mute'?'M':'S';
     button.setAttribute('aria-label',field+' '+name);button.setAttribute('aria-pressed',String(current));
     button.onclick=()=>write(id,field,!valueOf(id,field));label.append(button);
    }
   }
   [...bits].forEach((bit,j)=>{
    const cell=document.createElement('button');cell.type='button';
    cell.setAttribute('aria-label',name+' step '+(j+1));cell.setAttribute('aria-pressed',String(bit==='1'));
    cell.disabled=!editable;
    cell.onclick=()=>{
     const current=getLive().state()[key];
     if(current?.k!=='p'||current.tr!==value.tr){refresh();return;}
     const base=projected(key,current),next=toggleLogicStep(base,i,j);
     if(!next||!send(key,next))return;
     const echoes=pending?.echoes||new Set();
     echoes.add(JSON.stringify(base.steps));
     if(echoes.size>64)echoes.delete(echoes.values().next().value);
     const edit=pending={key,echoes,steps:next.steps};
     cell.setAttribute('aria-pressed',String(next.steps[i][j]==='1'));
     setTimeout(()=>{if(pending===edit){pending=null;previousPattern=null;snapshot=null;refresh();}},1500);
    };
    row.append(cell);
   });
   steps.append(row);
  });
  steps.scrollTop=scroll;
 }
 function send(key,value){
  const live=getLive();
  if(live?.controller!==session||!live.canEdit||!Object.hasOwn(live.state(),key)||!live.sendOps([[key,value]])){
   notice('Logic Pro did not receive the change. Check editing access.');snapshot=null;refresh();
   return false;
  }
  return true;
 }
 function select(id){
  selected=id;mixer.highlight(id);
  for(const [key,row] of rows)row.el.classList.toggle('logic-track-selected',key===id);
 }
 function valueOf(id,field){return getLive()?.state()['lg/mix/'+id+'/'+field];}
 function write(id,field,value){return send('lg/mix/'+id+'/'+field,value);}
 function setPan(knob,value){
  const angle=Math.max(-1,Math.min(1,value)),units=Math.round(angle*(angle<0?64:63));
  knob.style.setProperty('--pan-angle',angle*145+'deg');knob.setAttribute('aria-valuenow',units);knob.title='Pan '+units;
 }
 function makeRow(track){
  const el=document.createElement('div');el.className='track-lane';el.dataset.logicTrack=track.id;
  const grid=document.createElement('div');grid.className='lane-grid';
  if(track.kind==='audio')bindNativeAudioDrop(grid,{
   getLive,trackId:track.id,daw:'logic',getHost:freestyleHost,notice,
   beatAt:event=>Math.max(0,(event.clientX-grid.getBoundingClientRect().left)*4/getView().scale)
  });
  const row={el,grid,regions:new Map()};
  grid.onpointerdown=e=>{
   if(e.target!==grid||e.button!==0)return;
   select(track.id);
   const live=getLive();
   if(live?.controller.canTransport&&live.positionAt()?.playing===false){
    const beat=Math.max(0,(e.clientX-grid.getBoundingClientRect().left)*4/getView().scale);
    live.transport('seek',e.altKey?beat:quantize(beat));
   }
  };
  el.append(grid);
  return row;
 }
 function header(row,track,index,folded){
  const id=track.id,kind=track.stack||track.regions.some(r=>r.value.k==='p')?'pattern':track.kind;
  const signature=JSON.stringify([track.name,kind,index,track.stack,track.parent,folded]);
  if(row.signature===signature)return;
  row.signature=signature;row.header?.remove();
  row.el.insertAdjacentHTML('afterbegin',logicTrackHeaderHtml({track:index,name:track.name,kind}));
  const label=row.header=row.el.firstElementChild;
  label.removeAttribute('data-track');label.title=track.name;
  label.onpointerdown=()=>select(id);
  label.ondblclick=e=>{if(e.target.closest('.logic-track-name'))openInspector(id);};
  if(track.stack){
   const icon=label.querySelector('.logic-track-icon');
   icon.dataset.folded=String(folded);icon.role='button';icon.tabIndex=0;
   icon.title=folded?'Expand track stack':'Collapse track stack';
   icon.setAttribute('aria-expanded',String(!folded));
   icon.onclick=()=>{folds.set(id,!folded);snapshot=null;refresh();};
   icon.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();icon.click();}};
  }
  const mute=row.mute=label.querySelector('.logic-track-m'),solo=row.solo=label.querySelector('.logic-track-s');
  mute.onclick=()=>write(id,'mute',!valueOf(id,'mute'));
  solo.onclick=()=>write(id,'solo',!valueOf(id,'solo'));
  const volume=row.volume=label.querySelector('.logic-track-volume');
  volume.min=0;volume.max=1;volume.step=.001;
  volume.onpointerdown=e=>{drag=volume;volume.setPointerCapture(e.pointerId);};
  volume.onlostpointercapture=endDrag;
  throttleRange(volume,v=>write(id,'volume',v));
  const pan=row.pan=label.querySelector('.logic-track-pan');
  const writePan=throttleInput(v=>write(id,'pan',v));
  function change(value){
   const v=Math.min(1,Math.max(-1,value));setPan(pan,v);writePan(v);
  }
  pan.onpointerdown=e=>{
   if(e.button!==0||pan.tabIndex<0)return;
   e.preventDefault();drag=pan;pan.setPointerCapture(e.pointerId);
   const start=valueOf(id,'pan');
   pan.onpointermove=m=>{if(drag===pan)change(start+(m.clientX-e.clientX+e.clientY-m.clientY)/90);};
  };
  pan.onlostpointercapture=()=>{pan.onpointermove=null;writePan.flush();endDrag();};
  pan.ondblclick=()=>{if(pan.tabIndex>=0)change(0);};
  pan.onkeydown=e=>{
   if(pan.tabIndex<0||!e.key.startsWith('Arrow'))return;
   e.stopPropagation();e.preventDefault();change(valueOf(id,'pan')+(['ArrowRight','ArrowUp'].includes(e.key)?1:-1)/64);
  };
 }
 function endDrag(){drag=null;snapshot=null;refresh();}
 function region(row,{key,value},ppq){
  if(row.regions.get(key)?.value===value&&row.ppq===ppq)return;
  row.regions.get(key)?.el.remove();
  const el=document.createElement('div');el.className='logic-live-region';el.dataset.kind=value.k;
  el.classList.toggle('is-muted',value.m===true);
  el.dataset.logicRegion=key;
  el.style.left='calc(var(--bar) * '+(value.t/ppq/4)+')';
  el.style.width='calc(var(--bar) * '+(value.l/ppq/4)+')';
  const title=document.createElement('strong');title.textContent=value.n||value.fn||({a:'Audio',m:'MIDI',p:'Pattern'})[value.k];
  el.title=title.textContent+' · Double-click to edit';el.append(title);
  if(value.k!=='a'){
   const canvas=document.createElement('canvas');paintPreview(canvas,value);el.append(canvas);
  }
  if(value.k==='a'){
   el.title+=' · Drag between audio tracks · Drag a lower edge inward to trim · Option-click to split';
   for(const edge of ['left','right']){
    const handle=document.createElement('span');
    handle.dataset.trim=edge;handle.title='Trim '+edge+' edge inward · Hold Option for free placement';
    el.append(handle);
   }
  }
  el.ondblclick=()=>{if(value.k==='p'){selectedPattern=key;snapshot=null;refresh();openSteps();}else if(value.k==='m'){showMidi=key;snapshot=null;refresh();openPiano();}else openInspector(value.tr,key);};
  el.onpointerdown=e=>{
   if(e.button!==0)return;
   select(value.tr);
   if(!editable)return;
   const edge=e.target.dataset.trim;
   const split=value.k==='a'&&!edge&&e.altKey;
   const live=getLive();
   if(!live?.canEdit||live.controller!==session||live.state()[key]!==value)return notice('Wait for the latest Logic Pro region.');
   const clock=live.positionAt();
   if(value.split&&Date.now()/1000-value.split.sent<60)return notice('Waiting for Logic Pro to confirm the split.');
   if((edge||split)&&clock?.playing!==false)return notice('Stop Logic Pro playback before editing audio edges.');
   const scale=getView().scale,scroll=viewport.scrollLeft;
   if(split){
    e.preventDefault();e.stopPropagation();
    const tick=value.t+Math.round((e.clientX-el.getBoundingClientRect().left)*4*ppq/scale);
    if(tick-value.t<4||value.t+value.l-tick<4)return notice('Split inside the audio region.');
    const right=crypto.randomUUID().replaceAll('-','').slice(0,12);
    if(live.state()[key]!==value||live.state()['lg/rg/'+right])return notice('The Logic region changed. Try again.');
    if(send(key,{...value,split:{tick,right,sent:Date.now()/1000}})){
     const controller=live.controller;
     setTimeout(()=>{
      if(getLive()?.controller===controller&&live.state()[key]?.split?.right===right)
       notice('Logic Pro has not confirmed this split. Check the desktop before editing again.');
     },3500);
    }
    return;
   }
   drag=el;el.setPointerCapture(e.pointerId);
   let preview=null;
   const clearPreview=()=>{preview?.remove();preview=null;el.style.opacity='';};
   const place=region=>{
    const target=rows.get(region.tr);
    if(target&&target!==row){
     if(!preview){
      el.style.left='calc(var(--bar) * '+(value.t/ppq/4)+')';
      preview=el.cloneNode(false);delete preview.dataset.logicRegion;
      preview.setAttribute('aria-hidden','true');preview.style.pointerEvents='none';
      preview.append(title.cloneNode(true));el.style.opacity='.4';
      const wave=el.querySelector('canvas');
      if(wave){
       const copy=wave.cloneNode(false);
       copy.getContext('2d').drawImage(wave,0,0);preview.append(copy);
      }
     }
     if(preview.parentNode!==target.grid)target.grid.append(preview);
    }else clearPreview();
    const node=preview||el;
    node.style.left='calc(var(--bar) * '+(region.t/ppq/4)+')';
    node.style.width='calc(var(--bar) * '+(region.l/ppq/4)+')';
   };
   let next=value;
   el.onpointermove=m=>{
    if(drag!==el)return;
    const dx=m.clientX-e.clientX+viewport.scrollLeft-scroll;
    const canMoveTrack=!edge&&value.k==='a';
    if(Math.abs(dx)<3&&(!canMoveTrack||Math.abs(m.clientY-e.clientY)<3)){next=value;place(value);return;}
    const origin=edge==='right'?value.t+value.l:value.t;
    const beat=Math.max(0,origin/ppq+dx*4/scale);
    const tick=Math.abs(dx)<3?value.t:Math.round((m.altKey?beat:quantize(beat))*ppq);
    next=edge?trimAudio(value,edge,tick,ppq,clock.bpm):{...value,t:tick};
    if(canMoveTrack){
     // Capture stays on the original region. Hit-test the visible drop lane
     // by room identity, including when a folded stack changes row numbers.
     const grid=document.elementFromPoint(m.clientX,m.clientY)?.closest('#logic-native-lanes .lane-grid');
     const id=grid?.parentElement?.dataset.logicTrack;
     if(!id||rows.get(id)?.grid!==grid||live.state()['lg/tk/'+id]?.k!=='audio')next=null;
     else next.tr=id;
    }
    place(next||value);
   };
   el.onpointerup=event=>{
    if(drag===el)el.onpointermove(event);
    if(drag!==el||next===value)return;
    if(!next)return notice(edge?'Trim inside unstretched audio with known source bounds.':'Drop this region on an audio track.');
    const current=getLive(),cross=next.tr!==value.tr;
    if(!current?.canEdit||current.controller!==session||current.state()[key]!==value||getView().scale!==scale)
     return notice('Logic changed during this edit. Check the region and try again.');
    if(edge||cross){
     const now=current.positionAt();
     if(clock?.playing!==false||now?.playing!==false||clock.bpm!==now.bpm)
      return notice('Stop Logic Pro playback and retry at the current tempo.');
    }
    if(cross){
     // Older Logic builds move in two steps. Both the intermediate position
     // and the destination must be clear before asking the desktop to move.
     const state=current.state();
     if(state['lg/tk/'+next.tr]?.k!=='audio'||Object.entries(state).some(([other,v])=>
      other!==key&&other.startsWith('lg/rg/')&&(v?.tr===next.tr||v?.tr===value.tr)&&
      v.t<next.t+next.l&&next.t<v.t+v.l))return notice('Choose an empty section on the audio track.');
    }
    if(cross||next.t!==value.t||next.l!==value.l){
     delete next.split;
     if(send(key,next)&&cross)select(next.tr);
    }
   };
   el.onlostpointercapture=()=>{
    el.onpointermove=null;el.onpointerup=null;clearPreview();place(value);endDrag();
   };
  };
  row.grid.append(el);row.regions.set(key,{value,el});
  if(value.k==='a')paintLogicWave(el,value,ppq,freestyleHost());
 }
 function update(){
  frame=0;
  const live=getLive();
  if(session&&(!live?.connected||session!==live.controller)){
   automation=false;lanes.classList.remove('show-auto');
   document.body.classList.remove('logic-native');lanes.replaceChildren();rows.clear();folds.clear();mixer.clear();piano.clear();showMidi=null;
   drag=session=snapshot=selected=armed=selectedPattern=previousPattern=pending=null;steps.replaceChildren();
   window.dispatchEvent(new Event('logic-inspector-changed'));
   if(previousMixerFilter)setMixerFilter(previousMixerFilter);previousMixerFilter=null;
   if(saved)setView(saved);saved=null;
  }
  if(!live?.connected||drag)return;
  const state=live.state(),target=live.controller.noteChannel?.name||null;
  if(snapshot===state&&target===armed&&editable===live.canEdit)return;
  const tracks=trackTree(state);
  if(!session){
   if(!tracks.length)return;
   saved=getView();session=live.controller;
   previousMixerFilter=document.querySelector('#mixer').dataset.mixerFilter;
   setMixerFilter('tracks');
   document.body.classList.add('logic-native');
   window.dispatchEvent(new Event('logic-inspector-changed'));
   setView({scale:Math.max(48,(viewport.clientWidth-gutter)/4),rowHeight:52,scrollLeft:0,scrollTop:0});
  }
  snapshot=state;editable=live.canEdit;
  if(armed!==target){armed=target;if(target)selected=target;}
  const groups=automation?nativeLanes(tracks,state):null;
  const byId=new Map(tracks.map(t=>[t.id,t])),visible=new Set();
  const folded=t=>t.stack&&(folds.get(t.id)??t.collapsed);
  const ppq=state['lg/ppq']||live.positionAt()?.ppq||960;
  for(const track of tracks){
   const parent=byId.get(track.parent);
   if(parent&&folded(parent))continue;
   const {id}=track,index=visible.size;
   visible.add(id);
   const row=rows.get(id)||makeRow(track);rows.set(id,row);
   if(lanes.children[index]!==row.el)lanes.insertBefore(row.el,lanes.children[index]||null);
   header(row,track,index,folded(track));
   const mix=Object.fromEntries(track.mix.map(m=>[m.field,m.value]));
   row.mute.disabled=!editable||typeof mix.mute!=='boolean';row.solo.disabled=!editable||typeof mix.solo!=='boolean';
   row.mute.classList.toggle('off',!!mix.mute);row.solo.classList.toggle('on',!!mix.solo);
   row.mute.setAttribute('aria-pressed',String(!!mix.mute));row.solo.setAttribute('aria-pressed',String(!!mix.solo));
   row.volume.disabled=!editable||!Number.isFinite(mix.volume);
   row.volume.value=mix.volume??0;row.volume.title=mix.volume==null?'Volume unavailable':'Volume '+Math.round(mix.volume*100)+'%';
   row.pan.tabIndex=editable&&Number.isFinite(mix.pan)?0:-1;row.pan.setAttribute('aria-disabled',String(row.pan.tabIndex<0));
   setPan(row.pan,mix.pan??0);
   row.el.classList.toggle('is-armed',armed===id);
   const keys=new Set();
   for(const item of track.regions){keys.add(item.key);region(row,item,ppq);}
   row.ppq=ppq;
   if(automation||row.picker)paintNativeLane({row,group:groups?.get(id),getLive,getView,session,state,notice,quantize,select,
    start:dot=>{drag=dot;},end:endDrag});
   for(const [key,r] of row.regions)if(!keys.has(key)){r.el.remove();row.regions.delete(key);}
  }
  for(const [id,row] of rows)if(!visible.has(id)){row.el.remove();rows.delete(id);}
  mixer.render(tracks,state,visible,editable);
  select(visible.has(selected)?selected:tracks[0]?.id);
  paintSteps(tracks);
  piano.render(tracks,ppq,editable,showMidi);showMidi=null;
 }
 function refresh(){if(!frame)frame=requestAnimationFrame(update);}
 return {
  refresh,
  toggleMidiTake(){return toggleLogicTake(getLive(),selected,rows.get(selected)?.grid,notice);},
  stopMidiTake(){stopLogicTake();},
  get active(){return !!session;},
  get recordingTrack(){return selected;},
  get automating(){return automation;},
  toggleAutomation(force){
   automation=force??!automation;lanes.classList.toggle('show-auto',automation);
   snapshot=null;refresh();window.dispatchEvent(new Event('logic-inspector-changed'));
   return automation;
  },
  get inspecting(){return inspector.open;},
  inspect(force){
   if(force??!inspector.open)openInspector(selected);
   else inspector.close();
   return inspector.open;
  },
  toggle(field){
   const current=valueOf(selected,field);
   if(editable&&typeof current==='boolean')write(selected,field,!current);
   else notice('This control is unavailable on the selected Logic track.');
  },
  moveSelection(delta){
   const order=Array.from(lanes.children),at=order.findIndex(el=>el.dataset.logicTrack===selected);
   const next=order[Math.max(0,Math.min(order.length-1,at+delta))];
   if(next){select(next.dataset.logicTrack);next.scrollIntoView({block:'nearest'});}
  }
 };
}
