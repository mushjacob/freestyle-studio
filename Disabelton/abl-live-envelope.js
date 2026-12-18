// Live publishes Session envelopes as [time,value,x1,y1,x2,y2] rows.
// Retain the exact native time and curve when changing only a value.
const straight=[0,0,1,1];
const round=n=>Math.round(n*10000)/10000;
function node(tag,text){
 const el=document.createElement(tag);
 if(text!=null)el.textContent=text;
 return el;
}

function targets(state,track,prefix){
 const result=new Map();
 function add(path,label,value,limits){
  if(Number.isFinite(value))result.set(path,{label,value,limits});
 }
 add('vol','Volume',state[track.mx+'/vol']??.85,[0,1]);
 add('pan','Pan',state[track.mx+'/pan']??0,[-1,1]);
 track.returns.forEach((id,i)=>{
  const name=state['al/mx/'+id+'/name']||String.fromCharCode(65+i);
  add('send:'+id,'Send · '+name,state[track.mx+'/send/'+id],[0,1]);
 });
 // Devices may be inside the track's rack chains. Keep the original wire
 // name, including escaped slashes and duplicate suffixes.
 const entries=Object.entries(state),overrides=new Map();
 for(const [field,value] of entries){
  const match=/^(al\/d\/[^/]+)\/p\/(.+)$/.exec(field);
  if(!match||!Number.isFinite(value))continue;
  if(!overrides.has(match[1]))overrides.set(match[1],new Map());
  overrides.get(match[1]).set(match[2],value);
 }
 for(const [key,device] of entries){
  if(!/^al\/d\/[^/]+$/.test(key)||!device)continue;
  let parent=device.in;
  const visited=new Set();
  while(parent&&parent!==track.id&&!visited.has(parent)){
   visited.add(parent);
   const rack=state['al/h/'+parent]?.in;
   parent=rack&&state['al/d/'+rack]?.in;
  }
  if(parent!==track.id)continue;
  const id=key.slice(5),name=state[key+'/name']||device.n||device.c;
  const snapshot=state[key+'/pv'];
  const params=new Map(snapshot?.[0]===device.c?Object.entries(snapshot[1]||{}):[]);
  for(const [param,value] of overrides.get(key)||[])params.set(param,value);
  for(const [param,value] of params)add('d:'+id+':'+param,name+' · '+param.replaceAll('|','/'),value);
 }
 for(const [key,rows] of entries){
  if(!key.startsWith(prefix)||!rows?.length)continue;
  const path=key.slice(prefix.length);
  if(!result.has(path))add(path,path,rows[0]?.[1]);
 }
 return result;
}

export function sessionEnvelopes({box,track,clip,state,getLive,notice,oldEnvelope}){
 const owner=getLive().controller,prefix=clip.key+'/e/',paths=targets(state,track,prefix);
 box.dataset.clip=clip.key;
 const chooser=node('select'),points=node('div');
 chooser.setAttribute('aria-label','Clip automation');
 for(const [path,target] of paths){
  const option=node('option',target.label);option.value=path;chooser.append(option);
 }
 const oldPath=oldEnvelope?.querySelector('select')?.value;
 if(paths.has(oldPath))chooser.value=oldPath;
 box.append(chooser,points);
 chooser.onchange=()=>{
  const path=chooser.value,key=prefix+path,rows=state[key]||[],target=paths.get(path);
  points.replaceChildren();
  if(!Array.isArray(rows)||rows.some(r=>!Array.isArray(r)||r.length<6||!r.every(Number.isFinite))){
   points.textContent='Waiting for Live envelope points.';return;
  }
  function commit(next){
   const live=getLive(),now=live.state();
   if(!box.isConnected||!live.canEdit||owner!==live.controller||!now[clip.key])return notice('Select the connected Session clip again.');
   if(JSON.stringify(now[key]||[])!==JSON.stringify(rows))return notice('The envelope changed. Select it again.');
   next.sort((a,b)=>a[0]-b[0]);
   if(next.some(([t,v],i)=>!Number.isFinite(t)||!Number.isFinite(v)||t< -100000||t>=100000||
    next[i-2]?.[0]===t||next[i-1]?.[0]===t&&next[i-1][1]===v)){
    notice('Live accepts at most two distinct values at a time.');chooser.onchange();return;
   }
   if(!live.sendOps([[key,next]])){notice('Unable to edit this envelope.');chooser.onchange();}
  }
  const change=(idx,patch)=>rows.map((row,i)=>i===idx?Object.assign([...row],patch):row);
  const remove=idx=>commit(rows.filter((_,i)=>i!==idx));
  const add=(t,v)=>commit([...rows,[t,v,...straight]]);
  const seconds=clip.k==='a'&&!clip.w;
  const start=Math.min(clip.ls,clip.sm,rows[0]?.[0]??clip.ls);
  const end=Math.max(clip.le,rows.at(-1)?.[0]??clip.le,start+.01);
  const graph=node('canvas');graph.width=600;graph.height=152;graph.className='als-envelope-graph';
  graph.title='Click to add a point. Drag to move. Command-click to delete.';
  const plus=node('button','+ Point');
  plus.onclick=()=>add(rows.length?round(rows.at(-1)[0]+1):start,rows.at(-1)?.[1]??target.value);
  const controls=node('div');controls.className='als-envelope-tools';
  controls.append(plus,node('span',(seconds?'Seconds':'Beats')+' · Value'));
  points.append(graph,controls);
  envelopeGraph({graph,rows,start,end,target,add,change,remove,commit});
  rows.forEach((row,idx)=>{
   const field=node('div');field.className='als-edit';
   for(const col of [0,1]){
    const input=node('input');input.type='number';input.step='any';input.value=row[col];
    input.setAttribute('aria-label',col?'Value':seconds?'Seconds':'Beat');
    if(col&&target.limits){input.min=target.limits[0];input.max=target.limits[1];}
    input.onkeydown=e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();input.blur();}};
    input.onchange=()=>{
     if(!input.validity.valid||!Number.isFinite(input.valueAsNumber)){input.value=row[col];notice('Enter a value within the parameter range.');return;}
     commit(change(idx,{[col]:input.valueAsNumber}));
    };
    field.append(input);
   }
   const curve=node('select');curve.setAttribute('aria-label','Curve to next point');
   const presets=[['Line',straight],['Ease in',[.42,0,1,1]],['Ease out',[0,0,.58,1]],['S-curve',[.42,0,.58,1]]];
   for(const [name] of presets)curve.append(node('option',name));
   let current=presets.findIndex(([,control])=>control.every((value,i)=>row[i+2]===value));
   if(current<0){current=presets.length;curve.append(node('option','Custom'));}
   curve.selectedIndex=current;curve.disabled=idx===rows.length-1;
   curve.onchange=()=>{
    const control=presets[curve.selectedIndex]?.[1]||row.slice(2);
    commit(change(idx,{2:control[0],3:control[1],4:control[2],5:control[3]}));
   };
   const del=node('button','−');del.title='Delete point';del.onclick=()=>remove(idx);
   field.append(curve,del);points.append(field);
  });
 };
 chooser.onchange();
}

function envelopeGraph({graph,rows,start,end,target,add,change,remove,commit}){
 const ctx=graph.getContext('2d'),inset=10,w=graph.width-2*inset,h=graph.height-2*inset;
 // Device ranges are not on the wire. Fit native values instead of forcing
 // every device to use a unit interval. Numeric entry extends the scale.
 let [lo,hi]=target.limits||[Math.min(0,target.value),Math.max(1,target.value)];
 for(const [,v] of rows){lo=Math.min(lo,v);hi=Math.max(hi,v);}
 const x=t=>inset+(t-start)*w/(end-start),y=v=>inset+(hi-v)*h/(hi-lo);
 function paint(data){
  ctx.fillStyle='#aaa';ctx.fillRect(0,0,graph.width,graph.height);
  ctx.strokeStyle='#888';ctx.lineWidth=1;ctx.beginPath();
  for(let i=0;i<=4;i++){
   ctx.moveTo(inset+w*i/4,0);ctx.lineTo(inset+w*i/4,graph.height);
   ctx.moveTo(0,inset+h*i/4);ctx.lineTo(graph.width,inset+h*i/4);
  }
  ctx.stroke();ctx.beginPath();ctx.strokeStyle='#a11d16';ctx.lineWidth=3;
  ctx.moveTo(0,y(data[0]?.[1]??target.value));
  for(let i=0;i<data.length;i++){
   const [time,value]=data[i],a=x(time),b=y(value);
   if(!i){ctx.lineTo(a,b);continue;}
   const [pt,pv,x1,y1,x2,y2]=data[i-1],u=x(pt),v=y(pv);
   ctx.bezierCurveTo(u+x1*(a-u),v+y1*(b-v),u+x2*(a-u),v+y2*(b-v),a,b);
  }
  ctx.lineTo(graph.width,y(data.at(-1)?.[1]??target.value));ctx.stroke();
  ctx.fillStyle='#bf2116';
  for(const [t,v] of data){ctx.beginPath();ctx.arc(x(t),y(v),8,0,2*Math.PI);ctx.fill();}
 }
 paint(rows);
 graph.onpointerdown=e=>{
  if(e.button!==0)return;
  const rect=graph.getBoundingClientRect();
  const px=event=>(event.clientX-rect.left)*graph.width/rect.width;
  const py=event=>(event.clientY-rect.top)*graph.height/rect.height;
  const idx=rows.findIndex(([t,v])=>Math.hypot(x(t)-px(e),y(v)-py(e))<16);
  if(idx>=0&&(e.ctrlKey||e.metaKey)){remove(idx);return;}
  const unit=f=>Math.max(0,Math.min(1,f));
  function coords(event){
   const t=start+unit((px(event)-inset)/w)*(end-start);
   const value=hi-unit((py(event)-inset)/h)*(hi-lo);
   return [round(t),round(value)];
  }
  if(idx<0){add(...coords(e));return;}
  graph.setPointerCapture(e.pointerId);
  let next=null;
  graph.onpointermove=event=>{
   if(event.pointerId!==e.pointerId)return;
   const [t,v]=coords(event);
   next=change(idx,{0:t,1:v});next.sort((a,b)=>a[0]-b[0]);paint(next);
  };
  graph.onpointerup=graph.onpointercancel=graph.onlostpointercapture=event=>{
   if(event.pointerId!==e.pointerId)return;
   graph.onpointermove=graph.onpointerup=graph.onpointercancel=graph.onlostpointercapture=null;
   if(next&&event.type==='pointerup')commit(next);else paint(rows);
  };
 };
}
