import {throttleRange} from './live-input-throttle.js';
import {liveMidiTake} from './abl-live-midi-take.js';
import {watchNumber,reflectNumber} from './abl-number-edit.js';
import {cacheUploadedWave,paintLiveWave} from './abl-live-wave.js';
import {freestyleHost} from './freestyle-host-transport.js';
import {bindNativeAudioDrop,pickNativeAudio} from './native-audio-drop.js';
// Render the connected Set directly from the Live bridge. Never write a synthetic
// project into the saved cloud timeline. The cloud editors survive disconnect.
import {warpEditor,arrangementEditor,attachClipGesture,editClip,pianoRoll,readNotes,liveId} from './abl-live-edits.js';
import {sessionEnvelopes} from './abl-live-envelope.js';
import {liveTracks} from './abl-native-room.js';

function el(tag,cls,text){
 const node=document.createElement(tag);node.className=cls;
 if(text!=null)node.textContent=String(text);
 return node;
}
const order=(a,b)=>a.o<b.o?-1:a.o>b.o?1:0;
const color=(n,defaultColor)=>Number.isInteger(n)&&n>=0&&n<=0xffffff?'#'+n.toString(16).padStart(6,'0'):defaultColor;
const palette=['#8ce697','#77ccd2','#ffb67e','#eb98be','#a69ce1','#e5d46e'];

export function projectLiveSet(state){
 const tracks=liveTracks(state).map((t,i)=>({...t,mx:'al/mx/'+t.id,clips:[],devices:[],
  color:color(state['al/mx/'+t.id+'/color'],t.kind==='M'?'#cfed32':palette[i%palette.length])}));
 const byId=new Map(tracks.map(t=>[t.id,t])),scenes=[],parameters=new Map();
 let end=0;
 for(const [key,value] of Object.entries(state)){
  if(!key.startsWith('al/')||value==null)continue;
  const [,type,id,part,name]=key.split('/');
  if(type==='s'&&!part)scenes.push({id,o:value.o,name:state[key+'/name']});
  if(type==='d'&&part==='p'&&name&&Number.isFinite(value)){
   if(!parameters.has(id))parameters.set(id,new Map());
   parameters.get(id).set(name,value);
  }
  if(type==='d'&&!part){
   const track=byId.get(value.in);
   if(track)track.devices.push({id,key,o:value.o,name:state[key+'/name']||value.n||value.c,cls:value.c});
  }
  if((type==='a'||type==='c')&&part&&!name){
   const track=byId.get(id);if(!track)continue;
   if(type==='a'){
    if(!Number.isFinite(value.s)||!Number.isFinite(value.e)||value.e<=value.s)continue;
    end=Math.max(end,value.e);
   }
   track.clips.push({...value,key,id:part,session:type==='c',name:state[key+'/name']||value.fn||track.name,
    color:color(state[key+'/color'],track.color),notes:state[key+'/n']});
  }
 }
 const returns=tracks.filter(t=>t.kind==='r').map(t=>t.id);
 for(const track of tracks){
  track.returns=returns;
  track.devices.sort(order);
  for(const dev of track.devices){
   const snap=state[dev.key+'/pv'];
   dev.params=new Map(snap?.[0]===dev.cls?Object.entries(snap[1]||{}):[]);
   for(const [param,value] of parameters.get(dev.id)||[])dev.params.set(param,value);
  }
 }
 return {tracks,scenes:scenes.sort(order),end};
}

// Live compresses larger clips. Serialize decompression and abandon old
// renders before allocating canvases for a zoomed or replaced arrangement.
let previews=Promise.resolve();
function previewMidi(caption,clip,pixels){
 previews=previews.then(async()=>{
  if(!caption.isConnected)return;
  const rows=await readNotes(clip.notes);
  if(!caption.isConnected||!rows.length)return;
  const span=clip.e-clip.s,{ls,le}=clip,loop=!!clip.l&&le>ls;
  let offset=clip.sm??ls??0;
  if(loop&&offset>=le)offset=ls+(offset-ls)%(le-ls);
  const canvas=el('canvas','als-midi-preview');
  canvas.width=Math.max(1,Math.min(4096,Math.ceil(pixels*devicePixelRatio)));
  canvas.height=96;
  let low=127,high=0;
  for(const [pitch] of rows){low=Math.min(low,pitch);high=Math.max(high,pitch);}
  // Paint the first, possibly trimmed pass and a single repeat tile.
  // A very short loop may repeat thousands of times inside a single pixel.
  function paint(surface,from,length){
   const ctx=surface.getContext('2d'),scale=surface.width/length;
   for(const [pitch,start,duration,,muted] of rows){
    const a=Math.max(from,start),b=Math.min(start+duration,from+length);
    if(b<=a)continue;
    ctx.fillStyle=muted?'#14141455':'#141414';
    ctx.fillRect(Math.floor((a-from)*scale),85-77*(pitch-low)/Math.max(1,high-low),
     Math.max(1,(b-a)*scale),6);
   }
  }
  const first=loop?Math.min(span,le-offset):span,scale=canvas.width/span;
  const ctx=canvas.getContext('2d');
  ctx.save();ctx.beginPath();ctx.rect(0,0,first*scale,canvas.height);ctx.clip();
  paint(canvas,offset,span);ctx.restore();
  if(first<span){
   const tile=el('canvas'),length=Math.min(le-ls,span-first);
   const width=Math.max(1,length*scale);
   tile.width=Math.ceil(width);tile.height=canvas.height;
   paint(tile,ls,length);
   for(let x=first*scale;x<canvas.width;x+=width)ctx.drawImage(tile,x,0,width,canvas.height);
  }
  caption.replaceWith(canvas);
 }).catch(()=>{caption.textContent='MIDI preview unavailable';});
}

export function installLiveSet({getLive,layout,notice}){
 const root=document.getElementById('desktop');
 if(!root)return {refresh(){},tick(){}};
 function mount(id,name){
  const host=document.getElementById(id),node=el('div','als-surface '+name);
  host.append(node);return node;
 }
 const arrangement=mount('playlist','als-arrangement'),session=mount('abl-session','als-session'),
  detail=mount('abl-detail','als-detail'),
  // The cloud strip renderer replaces every child on update. Keep this pane
  // beside its host and share the same layout dimensions.
  mixer=mount('desktop','als-mixer');
 let currentClip=null,pending=false,source=null,follow=false,shape='',playhead=null,beatWidth=22,fields=[],selected=null,localClip=null;
 const summary=el('span','als-summary');
 document.getElementById('project-summary')?.after(summary);
 let zoom=1;
 const resize=new ResizeObserver(()=>{if(source)refresh();});
 resize.observe(arrangement);
 function write(key,value){
  const live=getLive();
  if(live?.controller===source&&live?.sendOps([[key,value]]))return true;
  notice('Live could not apply the change.');refresh();return false;
 }
 function button(cls,label,action){
  const node=el('button',cls,label);node.type='button';node.title=String(label);
  node.onclick=action;return node;
 }
 function select(track,clip=null){
  const live=getLive(),view=live.state()['al/view']||{};
  selected=track.id;localClip=clip;
  const patch={...view,main:layout.currentView()==='session'?'Session':'Arranger',track:track.id,
   clip:clip?(clip.session?[track.id,clip.id]:clip.id):null,device:clip?null:track.devices[0]?.id||null,
   slot:clip?.session?[track.id,clip.id]:null,detail:true,clipPanel:!!clip,devicePanel:!clip};
  if(clip?.session)patch.scene=clip.id;
  if(live.canEdit)write('al/view',patch);
  layout.showDetail(clip?'clip':'device');refresh();
 }
 function control(parent,state,key,label,min,max,initial=state[key]){
  if(!Number.isFinite(initial))return;
  let node;
  if(min===undefined){
   node=button('als-switch',label,()=>write(key,getLive().state()[key]?0:1));parent.append(node);
  }else{
   const box=el('label','als-field',label);node=el('input','als-input');
   if(min===null){node.type='number';node.step='any';watchNumber(node,refresh);}
   else{node.type='range';node.min=min;node.max=max;node.step='.001';}
   if(node.type==='range'){
    throttleRange(node,v=>{if(Number.isFinite(v))write(key,v);});
    // While the thumb is held, the room's value (this page's own echo, one round trip old) must not pull it back.
    node.addEventListener?.('pointerdown',()=>{node.dataset.held='1';});
    for(const type of ['pointerup','pointercancel','lostpointercapture','blur'])node.addEventListener?.(type,()=>{delete node.dataset.held;});
   }
   else node.onchange=()=>{if(Number.isFinite(node.valueAsNumber))write(key,node.valueAsNumber);};
   box.append(node);parent.append(box);
  }
  node.setAttribute('aria-label',label);node.dataset.liveKey=key;
  fields.push({node,key,initial,label});
 }
 function createMidi(track,beat,scene=null){
  const live=getLive(),state=live.state();
  if(source!==live.controller||!live.canEdit||state['al/t/'+track.id]?.k!=='m')return;
  const id=scene||liveId(),prefix=(scene?'al/c/':'al/a/')+track.id+'/',key=prefix+id;
  if(state[key]||scene&&!state['al/s/'+scene])return;
  const length=4;
  if(!scene&&Object.entries(state).some(([k,v])=>k.startsWith(prefix)&&!v?.ln&&v?.s<beat+length&&v?.e>beat))return notice('Choose four empty beats to add a MIDI clip.');
  const clip={k:'m',l:1,ls:0,le:length,sm:0,...scene?{em:length}:{s:beat,e:beat+length}};
  if(live.sendOps([[key,clip],[key+'/n',[]]]))select(track,{id,session:!!scene});
  else notice('Live could not add a MIDI clip.');
 }
 function audioOptions(track,beatAt){
  return {getLive,trackId:track.id,daw:'ableton',getHost:freestyleHost,beatAt,notice,onMedia:cacheUploadedWave};
 }
 function strip(track,state){
  const box=el('div','als-strip');box.style.setProperty('--track',track.color);
  const title=button('als-title',track.name,()=>select(track));title.dataset.trackId=track.id;
  box.append(title);
  if(track.kind==='a'&&getLive().canEdit){
   const add=button('als-chain','Add audio…',()=>pickNativeAudio(audioOptions(track,()=>getLive().positionAt()?.beat??0)));
   add.title='Add an audio file to the Arrangement at the playhead';box.append(add);
  }
  const controls=el('div','als-controls');box.append(controls);
  control(controls,state,track.mx+'/mute','M');control(controls,state,track.mx+'/solo','S');
  control(controls,state,track.mx+'/vol','Vol',0,1);control(controls,state,track.mx+'/pan','Pan',-1,1);
  for(const [i,id] of track.returns.entries())control(controls,state,track.mx+'/send/'+id,'Send '+String.fromCharCode(65+i),0,1);
  if(track.devices.length)box.append(button('als-chain',track.devices.map(d=>d.name).join(' › '),()=>select(track)));
  return box;
 }
 function tick(t){
  if(!playhead||!Number.isFinite(t?.beat))return;
  const x=t.beat*beatWidth;playhead.style.transform='translateX('+x+'px)';
  if((t.playing||t.beat===0)&&follow&&layout.currentView()==='arrangement'){
   const width=arrangement.clientWidth-230;
   if(width>0&&(x<arrangement.scrollLeft||x>arrangement.scrollLeft+width))arrangement.scrollLeft=Math.max(0,x-width*.22);
  }
 }
 function timeline({tracks,end},state){
  const bar=4*(state['al/sig']?.[0]||4)/(state['al/sig']?.[1]||4);
  const bars=Math.max(48,Math.ceil(end/bar)+4),grid=el('div','als-grid');
  const available=Math.max(1,arrangement.clientWidth-231);
  beatWidth=available/(bars*bar)*zoom;
  const step=2**Math.max(0,Math.ceil(Math.log2(36/(bar*beatWidth))));
  grid.style.width=(bars*bar*beatWidth+230)+'px';grid.style.setProperty('--bar',step*bar*beatWidth+'px');
  const ruler=el('div','als-ruler');
  const loop=state['al/loop'];
  if(Array.isArray(loop)&&loop[0]){
   const band=el('div','als-loop');band.style.left=loop[1]*beatWidth+'px';band.style.width=loop[2]*beatWidth+'px';ruler.append(band);
  }
  const labels=el('div','als-labels');
  for(let i=0;i<bars;i+=step)labels.append(el('span','',i+1));
  ruler.append(labels);
  const scale=el('div','als-zoom');
  const setZoom=next=>{zoom=Math.max(1,Math.min(128,next));refresh();};
  scale.append(button('','−',()=>setZoom(zoom/2)),button('','Fit',()=>setZoom(1)),button('','+',()=>setZoom(zoom*2)));
  scale.onclick=e=>e.stopPropagation();ruler.append(scale);
  const seek=e=>{if(getLive()?.canEdit)getLive().transport('seek',Math.max(0,(e.clientX-e.currentTarget.getBoundingClientRect().left)/beatWidth));};
  ruler.onclick=seek;grid.append(ruler);
  for(const track of tracks){
   const row=el('div','als-row'),lane=el('div','als-lane');row.dataset.track=track.id;
   // Like Logic and FL: an empty-lane click moves the playhead only while the
   // desktop is stopped and this tab has transport rights (the ruler always seeks).
   lane.onclick=e=>{const live=getLive();if(e.target===lane&&live?.controller?.canTransport&&live.positionAt()?.playing===false)seek(e);};
   if(track.kind==='a')bindNativeAudioDrop(lane,audioOptions(track,event=>{
    const at=Math.max(0,(event.clientX-lane.getBoundingClientRect().left)/beatWidth);
    return event.altKey?at:Math.round(at*4)/4;
   }));
   if(track.kind==='m'){
    lane.title='Double-click empty space to add a MIDI clip';
    lane.ondblclick=e=>{if(e.target===lane)createMidi(track,Math.max(0,Math.floor((e.clientX-lane.getBoundingClientRect().left)/beatWidth)));};
   }
   row.append(lane,strip(track,state));grid.append(row);
   for(const clip of track.clips){
    if(clip.session)continue;
    const block=button('als-clip',clip.name,e=>{e.stopPropagation();select(track,clip);});
    block.style.left=clip.s*beatWidth+'px';block.style.width=(clip.e-clip.s)*beatWidth+'px';block.style.backgroundColor=clip.color;
    block.dataset.clip=clip.id;block.title=clip.name+' · '+(clip.e-clip.s)+' beats';
    const caption=el('span','als-caption',clip.k==='a'?(clip.w?'Audio · Warp':'Audio'):'MIDI');
    block.append(caption);
    if(clip.k==='m'&&clip.notes?.length)previewMidi(caption,clip,(clip.e-clip.s)*beatWidth);
    attachClipGesture({block,clip,getLive,beatWidth,notice,select:()=>select(track,clip)});
    lane.append(block);
    if(clip.k==='a')paintLiveWave(block,clip,state.tempo??getLive()?.positionAt()?.bpm,freestyleHost()).catch(()=>{});
   }
  }
  playhead=el('div','als-cursor');grid.append(playhead);arrangement.replaceChildren(grid);
  const cycle=document.getElementById('logic-cycle');
  if(cycle&&loop){cycle.setAttribute('aria-pressed',String(!!loop[0]));cycle.classList.toggle('lit',!!loop[0]);}
 }
 function slots({tracks,scenes},state){
  const columns=[];
  for(const track of tracks){
   const column=el('div','als-column'),clips=new Map(track.clips.filter(c=>c.session).map(c=>[c.id,c]));
   const head=button('als-title',track.name,()=>select(track));head.dataset.trackId=track.id;head.style.backgroundColor=track.color;column.append(head);
   for(const scene of scenes){
    const slot=el('div','als-slot'),clip=clips.get(scene.id);
    if(clip){
     slot.style.backgroundColor=clip.color;
     const focus=state['al/view']?.slot;
     slot.classList.toggle('als-selected',focus?.[0]===track.id&&focus?.[1]===scene.id);
     const launch=button('als-launch',state['al/play/'+track.id]===scene.id?'■':'▶',()=>{
      const key='al/play/'+track.id;write(key,getLive().state()[key]===scene.id?-1:scene.id);
     });
     launch.disabled=!getLive().canEdit;launch.title='Launch or stop '+clip.name;
     const name=button('als-slot-name',clip.name,()=>select(track,clip));
     slot.append(launch,name);
     if(clip.k==='a'&&layout.currentView()==='session'){
      name.classList.add('als-audio-slot');name.title=clip.name;
      name.append(el('span','als-caption'));
      paintLiveWave(name,clip,state.tempo,freestyleHost()).catch(()=>{});
     }
    }else if(track.kind==='m'){
     slot.title='Double-click to add a MIDI clip';slot.ondblclick=()=>createMidi(track,0,scene.id);
    }else if(track.kind==='M')slot.textContent=scene.name||String(column.children.length);
    column.append(slot);
   }
   column.append(strip(track,state));columns.push(column);
  }
  session.replaceChildren(...columns);
 }
 function devices(track,clip,state){
  const cells=[],oldPiano=detail.querySelector('.als-piano'),oldEnvelope=detail.querySelector('.als-envelope');
  const scroll=oldPiano?.dataset.clip===clip?.key&&oldPiano?{top:oldPiano.scrollTop,left:oldPiano.scrollLeft}:null;
  if(clip&&layout.detailKind()==='clip'){
   const box=el('div','als-device');box.append(el('strong','',clip.name));
   control(box,state,clip.key+'/mute','Mute');control(box,state,clip.key+'/gain','Gain',0,1);
   if(!clip.session)box.append(el('span','', 'Start beat '+Number((clip.s+1).toFixed(5))+' · '+Number((clip.e-clip.s).toFixed(5))+' beats'));
   if(!clip.session&&getLive().canEdit&&!clip.ln)arrangementEditor({box,clip,getLive,notice});
   cells.push(box);
   if(clip.k==='m'){
    const piano=el('div','als-piano');piano.dataset.clip=clip.key;
    piano.title='Double-click to add or remove notes. Drag to move or resize. Shift-drag changes velocity.';
    cells.push(piano);pianoRoll({box:piano,clip,getLive,notice,scroll});
   }
   if(clip.k==='a'){
    if(getLive().canEdit&&!clip.ln){
     const warp=el('div','als-device als-warp');
     warpEditor({box:warp,clip,getLive,notice});cells.push(warp);
    }
    const preview=el('div','als-audio-preview');
    preview.style.backgroundColor=clip.color;
    preview.append(el('span','als-caption',clip.w?'Audio · Warp':'Audio'));
    cells.push(preview);
    paintLiveWave(preview,clip,state.tempo??getLive()?.positionAt()?.bpm,freestyleHost()).catch(()=>{});
   }
   if(clip.session&&getLive().canEdit){
    const env=el('div','als-device als-envelope');env.append(el('strong','','Clip automation'));
    sessionEnvelopes({box:env,track,clip,state,getLive,notice,oldEnvelope});cells.splice(1,0,env);
   }
  }else for(const dev of track?.devices||[]){
   const box=el('div','als-device');box.append(el('strong','',dev.name));
   for(const [param,value] of dev.params)control(box,state,dev.key+'/p/'+param,param,null,null,value);
   cells.push(box);
  }
  if(track&&layout.detailKind()==='device'&&getLive().canEdit){
   const box=el('div','als-device'),picker=el('select','als-effect-picker');
   picker.setAttribute('aria-label','Live effect');
   for(const [name,cls] of [['EQ Eight','Eq8'],['Reverb','Reverb'],['Compressor','Compressor2'],['Utility','StereoGain'],['Auto Filter','AutoFilter2'],['Delay','Delay']]){
    const option=el('option','',name);option.value=cls;picker.append(option);
   }
   const add=button('als-add-effect','Add effect',()=>{
    const state=getLive().state();
    if(!box.isConnected||track.kind!=='M'&&!state['al/t/'+track.id])return;
    const key='al/d/'+liveId();if(state[key])return;
    const last=track.devices.at(-1)?.o||'';
    write(key,{in:track.id,o:last+'i',n:picker.selectedOptions[0].textContent,c:picker.value});
   });
   box.append(el('strong','',track.name),picker,add,el('p','','Adding devices requires Live 12.3 or later.'));cells.push(box);
  }
  if(!cells.length)cells.push(el('span','als-none',track?track.name+' · No devices':'Select a track'));
  const scrollTop=oldEnvelope?.scrollTop;
  detail.replaceChildren(...cells);
  if(oldEnvelope?.dataset.clip===clip?.key&&clip?.session){
   const current=detail.querySelector('.als-envelope');
   if(current)current.scrollTop=scrollTop;
  }
 }
 function render(){
  pending=false;const live=getLive(),state=live?.connected?live.state():{},model=projectLiveSet(state);
  const on=!!model.tracks.length;
  if(on!==root.classList.contains('als-connected')){
   root.classList.toggle('als-connected',on);
   layout.setLiveSet?.(on);
   const status=document.getElementById('status-message');
   if(status?.textContent==='Freestyle cloud project loaded'&&on)status.textContent='Connected to Ableton Live';
   if(status?.textContent==='Connected to Ableton Live'&&!on)status.textContent='';
  }
  if(!on){if(source)for(const node of [arrangement,session,mixer,detail])node.replaceChildren();
   source=null;shape='';fields=[];playhead=null;selected=null;localClip=null;return;}
  const regular=model.tracks.filter(t=>t.kind!=='r'&&t.kind!=='M');
  const count=(n,label)=>n+' '+label+(n===1?'':'s');
  const info=[count(regular.length,'track'),count(regular.reduce((n,t)=>n+t.clips.length,0),'clip'),
   count(model.tracks.reduce((n,t)=>n+t.devices.length,0),'device')].join(' · ');
  if(summary.textContent!==info)summary.textContent=info;
  if(source!==live.controller){zoom=1;arrangement.scrollLeft=0;source=live.controller;shape='';selected=null;localClip=null;}
  const view=state['al/view'],id=live.canEdit?view?.track||selected:selected||view?.track;
  follow=!!view?.follow;
  const track=model.tracks.find(t=>t.id===id)||model.tracks[0];
  const ref=live.canEdit?view?.clip:localClip?.session?[track.id,localClip.id]:localClip?.id;
  const clip=track.clips.find(c=>c.session?Array.isArray(ref)&&ref[0]===track.id&&ref[1]===c.id:c.id===ref);
  currentClip=clip;
  const signature=JSON.stringify([zoom,arrangement.clientWidth,state.tempo,model,track.id,clip?.key,layout.detailKind(),layout.currentView(),state['al/sig'],state['al/loop'],live.canEdit,
   Object.keys(state).filter(k=>k.startsWith('al/mx/')),
   clip?.session?Object.entries(state).filter(([key])=>key.startsWith(clip.key+'/e/')):null,
   model.tracks.map(t=>[state['al/play/'+t.id],t.devices.map(d=>[...d.params.keys()])])]);
  if(shape!==signature){
   shape=signature;fields=[];
   const scroll=[arrangement,session,mixer,detail].map(n=>[n.scrollLeft,n.scrollTop]);
   timeline(model,state);slots(model,state);devices(track,clip,state);
   mixer.replaceChildren(...model.tracks.map(t=>strip(t,state)));
   for(const [i,node] of [arrangement,session,mixer,detail].entries()){node.scrollLeft=scroll[i][0];node.scrollTop=scroll[i][1];}
   for(const row of session.querySelectorAll('.als-column'))row.classList.toggle('als-selected',row.firstChild?.dataset.trackId===track.id);
   for(const row of arrangement.querySelectorAll('.als-row'))row.classList.toggle('als-selected',row.dataset.track===track.id);
   for(const block of arrangement.querySelectorAll('.als-clip'))block.classList.toggle('als-selected',block.dataset.clip===clip?.id);
  }
  for(const {node,key,initial,label} of fields){
   const value=state[key]??initial;node.disabled=!live.canEdit;node.title=label+' · '+value;
   if(node.tagName==='BUTTON')node.setAttribute('aria-pressed',String(!!value));
   else if(!node.dataset?.held)reflectNumber(node,value);
  }
  tick(live.positionAt());
 }
 function refresh(){if(!pending){pending=true;requestAnimationFrame(render);}}
 layout.onChange(refresh);
 function splitAtCursor(){
  const live=getLive();
  if(!live?.canEdit||!currentClip||currentClip.session)return notice('Select an Arrangement clip to split.');
  return editClip(getLive,currentClip.key,'split',live.positionAt()?.beat,live.state()[currentClip.key],notice);
 }
 const recording=el('div','als-midi-take');
 const midi=liveMidiTake({getLive,notice,preview:take=>{
  if(!take){recording.remove();return;}
  const lane=arrangement.querySelector('.als-row[data-track="'+CSS.escape(take.track)+'"] .als-lane');
  if(lane&&recording.parentNode!==lane)lane.append(recording);
  recording.style.left=take.start*beatWidth+'px';
  recording.style.width=Math.max(3,(take.end-take.start)*beatWidth)+'px';
  recording.textContent='● MIDI · '+take.events.length;
 }});
 return {refresh,tick,splitAtCursor,...midi};
}
