// LogicLaneSync and LogicAudioLanes key each anchor by ticks * 65536.
// Region clocks start at the visible left edge. Never write a whole curve.
const scale=65536;
const canonical=/^(0|[1-9]\d*)$/;
const bars=beats=>'calc(var(--bar) * '+beats/4+')';
const bounded=(v,min,max)=>Math.max(min,Math.min(max,v));

export function nativeLanes(tracks,state){
 const lanes=new Map(),regions=new Map();
 for(const track of tracks){
  const group=new Map();
  for(const field of ['volume','pan']){
   const prefix='lg/auto/'+track.id+'/'+field+'/';
   group.set(prefix,{field,prefix,label:field==='volume'?'Volume':'Pan',points:[],track});
  }
  lanes.set(track.id,group);
  for(const region of track.regions)if(region.value.k==='a'&&region.value.o===0)regions.set(region.key.slice(6),region);
 }
 for(const [key,raw] of Object.entries(state)){
  if(!key.startsWith('lg/auto/')||raw==null)continue;
  const parts=key.slice(8).split('/'),clock=parts.pop(),prefix=key.slice(0,-clock.length);
  if(!canonical.test(clock)||!Number.isSafeInteger(+clock))continue;
  let lane=lanes.get(parts[0])?.get(prefix);
  if(!lane&&parts[0]==='x'&&['t','r'].includes(parts[1])){
   const [,scope,id,slot,param,index]=parts,region=scope==='r'?regions.get(id):null;
   const group=lanes.get(scope==='r'?region?.value.tr:id);
   const track=group?.values().next().value.track;
   if(!track||track.kind!=='audio'||!Number.isFinite(raw)||!canonical.test(slot))continue;
   lane=group.get(prefix);
   if(!lane){
    let field,label,fx;
    if(region&&slot==='0'&&parts.length===5&&['volume','pan'].includes(param)){
     field=param;label=field==='volume'?'Volume':'Pan';
    }else{
     if(parts.length!==6||!canonical.test(index))continue;
     fx=track.effects.find(effect=>effect.slot===+slot);
     const plugin=fx?.value.legacy?fx.value:fx?.value.state;
     if(!plugin||plugin.family!=='audio_effect'||plugin.scope!=='host_parameters'||
        !Object.hasOwn(plugin.parameters||{},index)||plugin.parameter_details?.[index]?.read_only)continue;
     const name=plugin.name==='Comp'?'Compressor':plugin.name==='Chan EQ'?'Channel EQ':plugin.name;
     // Check the product, not just the slot, after replacing an insert.
     if(name.length>1024||btoa(String.fromCharCode(...new TextEncoder().encode(name))).replaceAll('/','_')!==param)continue;
     field='plugin';label=slot+' · '+name+' · '+(plugin.parameter_details?.[index]?.name||'Parameter '+index);
    }
    if(region)label=(region.value.n||region.value.fn||'Region')+' · '+label;
    lane={field,prefix,label,points:[],track,region,fx};group.set(prefix,lane);
   }
  }
  if(lane)lane.points.push({clock:+clock,raw,value:raw?.value??raw});
 }
 for(const group of lanes.values())for(const lane of group.values()){
  const volume=lane.field==='volume';
  lane.native=lane.points.some(point=>!Number.isFinite(point.value));
  lane.min=lane.native?0:volume?-144:lane.field==='pan'?-1:0;
  lane.max=lane.native?(volume?255:127):volume?6:1;
  lane.points.sort((a,b)=>a.clock-b.clock);
  for(const point of lane.points){
   if(lane.native)point.value=point.raw.native;
   if(!Number.isFinite(point.value)||point.value<lane.min||point.value>lane.max||
      (lane.native&&!Number.isInteger(point.value)))lane.invalid=true;
  }
 }
 return lanes;
}

export function paintNativeLane({row,group,getLive,getView,session,state,notice,quantize,select,start,end}){
 row.curve?.remove();row.curve=null;
 if(!group){row.picker?.remove();row.picker=null;return;}
 const track=group.values().next().value.track;
 if(!row.picker?.isConnected){
  const picker=row.picker=document.createElement('select');
  picker.className='logic-native-picker';picker.setAttribute('aria-label',track.name+' automation');
  row.header.querySelector('.logic-track-main').append(picker);
 }
 const picker=row.picker,options=JSON.stringify([...group.values()].map(l=>[l.label,l.prefix]));
 if(picker.dataset.options!==options){
  const preferred=picker.value;
  picker.replaceChildren(...[...group.values()].map(l=>new Option(l.label,l.prefix)));
  if(group.has(preferred))picker.value=preferred;
  picker.dataset.options=options;
 }
 const draw=()=>{
  row.curve?.remove();
  const lane=group.get(picker.value),ppq=state['lg/ppq'];
  if(!lane||lane.invalid||!Number.isSafeInteger(ppq)||ppq<=0){picker.title='Waiting for valid Logic automation data';return;}
  const {field,min,max,native,region,points,prefix,fx}=lane,offset=region?.value.t??0;
  const overlay=row.curve=document.createElement('div');overlay.className='logic-native-curve';
  overlay.style.setProperty('--curve-color',field==='volume'?'#ffc740':field==='pan'?'#6ed8ff':'#b491fe');
  if(region){overlay.style.left=bars(offset/ppq);overlay.style.width=bars(region.value.l/ppq);}
  const hint='Click to add · Drag vertically to adjust · Option-click to remove';
  overlay.title=picker.title=hint;
  row.grid.append(overlay);
  function quantized(value){
   if(native)return Math.round(value);
   if(field==='volume')return Math.round(value*10)/10;
   if(field==='pan'){
    const units=value<0?64:63;
    return Math.round(value*units)/units;
   }
   return Number(value.toFixed(4));
  }
  const format=value=>Number(quantized(value).toFixed(3))+(native?' native':field==='volume'?' dB':'');
  const y=value=>(max-value)/(max-min);
  // Anchor guide only. Desktop sends no interpolation or tension metadata.
  if(points.length>1){
   const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
   const line=document.createElementNS(svg.namespaceURI,'polyline');
   const last=points.at(-1).clock;
   svg.style.width=bars(last/scale/ppq);
   svg.setAttribute('viewBox','0 0 1 1');svg.setAttribute('preserveAspectRatio','none');
   line.setAttribute('points',points.map(p=>p.clock/last+','+y(p.value)).join(' '));
   line.setAttribute('vector-effect','non-scaling-stroke');
   svg.append(line);overlay.append(svg);
  }
  function write(clock,value){
   const live=getLive(),now=live?.state(),key=prefix+clock,pos=live?.positionAt();
   if(!live?.connected||!live.canEdit||live.controller!==session||!now||now['lg/ppq']!==ppq||
      now['lg/tk/'+track.id]!==state['lg/tk/'+track.id]||now[key]!==state[key]||
      (region&&now[region.key]!==region.value)||(fx&&now[fx.key]!==fx.value)){
    notice('Check the current Logic track and editing access before editing automation.');return;
   }
   if(pos?.playing!==false||pos.recording){notice('Stop Logic playback and recording to edit automation.');return;}
   if(!Number.isSafeInteger(clock)||clock<0||(region&&clock>=region.value.l*scale)){
    notice('Choose a point inside this Logic lane.');return;
   }
   if(!live.sendOps([[key,native&&value!==null?{native:value}:value]]))notice('Logic automation edit could not be sent.');
  }
  function valueAt(event){
   const rect=overlay.getBoundingClientRect();
   const raw=max-bounded((event.clientY-rect.top)/rect.height,0,1)*(max-min);
   return quantized(raw);
  }
  for(const point of points){
   const dot=document.createElement('button');dot.type='button';
   dot.style.left=bars(point.clock/scale/ppq);dot.style.top=y(point.value)*100+'%';
   dot.title='Beat '+Number((1+(point.clock/scale+offset)/ppq).toFixed(5))+' · '+format(point.value)+' · '+hint;
   dot.setAttribute('aria-label',lane.label+' · '+dot.title);overlay.append(dot);
   dot.onkeydown=e=>{
    if(!['Backspace','Delete','ArrowUp','ArrowDown'].includes(e.key))return;
    e.preventDefault();e.stopPropagation();
    const step=native?1:field==='volume'?0.1:field==='pan'?1/63:0.01;
    write(point.clock,e.key.startsWith('Arrow')?quantized(bounded(point.value+(e.key==='ArrowUp'?step:-step),min,max)):null);
   };
   dot.onpointerdown=e=>{
    if(e.button!==0)return;
    e.preventDefault();e.stopPropagation();select(track.id);
    if(e.altKey){write(point.clock,null);return;}
    start(dot);dot.setPointerCapture(e.pointerId);
    const label=document.createElement('span');dot.append(label);label.textContent=format(point.value);
    let value=point.value;
    dot.onpointermove=m=>{
     value=valueAt(m);dot.style.top=y(value)*100+'%';label.textContent=format(value);
    };
    dot.onpointerup=()=>{if(value!==point.value)write(point.clock,value);};
    dot.onlostpointercapture=end;
   };
  }
  overlay.onpointerdown=e=>{
   if(e.button!==0||e.target!==overlay)return;
   e.preventDefault();e.stopPropagation();select(track.id);
   if(e.altKey)return;
   const pxPerBar=getView().scale;
   const beat=(e.clientX-row.grid.getBoundingClientRect().left)*4/pxPerBar;
   const clock=Math.round(((e.shiftKey?beat:quantize(beat))*ppq-offset)*scale);
   if(state[prefix+clock]!=null){notice('Drag the existing automation point to change its value.');return;}
   write(clock,valueAt(e));
  };
 };
 picker.onchange=draw;draw();
}
