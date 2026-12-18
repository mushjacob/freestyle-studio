import {sourceWindow} from './abl-live-wave.js';
// Match the beat and sample units used by Freestyle's Live Remote Script.
const round=x=>Math.round(x*10000)/10000;
const MIN=.0005;
export function liveId(){
 const bytes=crypto.getRandomValues(new Uint8Array(5));
 return bytes.reduce((n,b)=>n*256+b,0).toString(36).padStart(8,'0');
}
const snap=(v,free)=>free?round(v):Math.round(v*4)/4;
export function trimmed(clip,start,end,tempo){
 const {s,k,w,l,ls,le,sm}=clip;
 const result={...clip,s:round(start),e:round(end)};
 const unit=k==='a'&&!w?60/tempo:1;
 if(l){
  let marker=round(sm+(start-s)*unit);
  if(marker>=le&&le>ls){
   const a=Math.round(ls*10000),b=Math.round(le*10000);
   marker=(a+(Math.round(marker*10000)-a)%(b-a))/10000;
  }
  result.sm=marker;
 }else{
  result.ls=result.sm=round(ls+(start-s)*unit);
  result.le=round(result.ls+(end-start)*unit);
 }
 return result;
}

// Keep source seconds fixed when changing the beat scale. Native markers are
// [beat, sampleTime], with a final pair giving the slope beyond the last anchor.
function warped(clip,duration,tempo,off){
 const session=clip.s==null;
 if(clip.k!=='a'||!clip.f||!(tempo>0)||clip.ln)return;
 const view=sourceWindow({...clip,session},tempo);
 if(!view)return;
 const fields=session?['ls','le','sm','em']:['ls','le','sm'];
 const next={...clip};
 if(off){
  if(!clip.w||clip.l)return;
  for(const field of fields)next[field]=round(view.seconds(clip[field]));
  if(next.ls<0||next.le<=next.ls)return;
  if(!session)next.e=round(clip.s+(next.le-next.ls)*tempo/60);
  next.w=0;delete next.mk;delete next.wm;
 }else{
  const span=session||!clip.w?clip.le-clip.ls:clip.e-clip.s;
  if(!(Number.isFinite(duration)&&duration>=.01&&span>0))return;
  const ratio=duration/span;
  next.w=1;
  if(clip.w){
   next.mk=clip.mk.map(([b,t])=>[Number((b*ratio).toFixed(6)),t]);
  }else{
   if(clip.l||ratio<.1||ratio>20)return;
   next.wm=0;
   // Live anchors a trimmed audio file at its first audible sample.
   // Using the file origin here creates a second native anchor at the
   // trim point and can leave the heard part playing at its old speed.
   next.mk=[[0,clip.ls],[1,Number((clip.ls+1/ratio).toFixed(6))]];
  }
  for(const field of fields)next[field]=round((clip[field]-(clip.w?0:clip.ls))*ratio);
  if(!session)next.e=round(clip.s+duration);
 }
 if(fields.some(k=>!Number.isFinite(next[k]))||next.le<=next.ls||!sourceWindow({...next,session},tempo))return;
 return next;
}

function warpClip(getLive,key,expected,notice,duration,off=false){
 const live=getLive(),state=live.state(),clip=state[key];
 if(!live.canEdit||!clip||JSON.stringify(clip)!==JSON.stringify(expected))return notice('The clip changed. Select it again.');
 const next=warped(clip,duration,state.tempo||live.positionAt()?.bpm,off);
 if(!next)return notice('Cannot map the source timing. Check the clip markers and stretch length.');
 if(clip.s!=null){
  const prefix=key.slice(0,key.lastIndexOf('/')+1);
  for(const [field,other] of Object.entries(state)){
   if(field===key||!field.startsWith(prefix)||field.slice(prefix.length).includes('/')||other?.ln)continue;
   if(next.s<other?.e-MIN&&next.e>other?.s+MIN)return notice('Stretch into empty space to avoid overwriting the next clip.');
  }
 }
 if(!live.sendOps([[key,next]]))notice('Live did not accept the Warp edit.');
}

export function warpEditor({box,clip,getLive,notice}){
 const live=getLive(),owner=live.controller,state=live.state(),expected=state[clip.key];
 const tempo=state.tempo||live.positionAt()?.bpm;
 const duration=round(clip.session?(clip.le-clip.ls)*(clip.w?1:tempo/60):clip.e-clip.s);
 const submit=(length,off=false)=>{
  if(box.isConnected&&owner===getLive().controller)warpClip(getLive,clip.key,expected,notice,length,off);
 };
 const heading=document.createElement('strong');heading.textContent='Audio timing';
 const toggle=document.createElement('button');toggle.type='button';toggle.className='als-switch';
 toggle.textContent='Warp';toggle.setAttribute('aria-pressed',String(!!clip.w));
 toggle.disabled=!!clip.l;toggle.title=clip.l?'Looped audio requires Warp':clip.w?'Restore original speed':'Enable Warp at the current length';
 toggle.onclick=()=>submit(duration,!!clip.w);
 const field=document.createElement('label'),input=document.createElement('input');
 field.className='als-edit';field.textContent=(clip.session&&clip.l?'Loop':'Length')+' (beats)';
 input.type='number';input.min='.01';input.step='any';input.value=duration;input.setAttribute('aria-label','Stretch length in beats');
 input.onkeydown=e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();submit(input.valueAsNumber);}};
 field.append(input);
 box.append(heading,toggle,field);
 for(const [label,value] of [['½',.5],['2×',2],['Stretch',null]]){
  const button=document.createElement('button');button.type='button';button.textContent=label;
  button.className='als-add-effect';button.onclick=()=>submit(value?round(duration*value):input.valueAsNumber);
  box.append(button);
 }
}

export function editClip(getLive,key,action,beat,expected,notice){
 const live=getLive(),state=live?.state(),clip=state?.[key],tempo=state?.tempo||live?.positionAt()?.bpm;
 if(!live?.canEdit||!clip||JSON.stringify(clip)!==JSON.stringify(expected))return notice('This clip changed or is no longer editable.');
 if(!Number.isFinite(beat)||beat<0||clip.ln||!['s','e','ls','le','sm'].every(k=>Number.isFinite(clip[k])))return notice('Select a main-lane clip and a valid beat.');
 if(clip.k==='a'&&(!clip.f||(!clip.w&&!(tempo>0))))return notice('Wait for Live to finish preparing this audio.');
 const prefix=key.slice(0,key.lastIndexOf('/')+1);
 const ops=[];
 if(action==='split'){
  if(beat<=clip.s+MIN||beat>=clip.e-MIN)return notice('Choose a split point inside the clip.');
  if(clip.k==='m'&&!Array.isArray(state[key+'/n'])&&!String(state[key+'/n']).startsWith('z:'))return notice('Wait for the MIDI notes before splitting.');
  const right=prefix+liveId();
  if(state[right])return notice('Try splitting the clip again.');
  ops.push([key,trimmed(clip,clip.s,beat,tempo)],[right,trimmed(clip,beat,clip.e,tempo)]);
  // Both halves need the same source, notes, timing, gain and pitch. The
  // markers determine which part of that source is heard.
  for(const [field,value] of Object.entries(state))if(field.startsWith(key+'/'))ops.push([right+field.slice(key.length),value]);
 }else{
  const next=action==='move'?{...clip,s:round(beat),e:round(beat+clip.e-clip.s)}:
   trimmed(clip,action==='left'?beat:clip.s,action==='right'?beat:clip.e,tempo);
  if(next.e-next.s<MIN||next.ls<0||next.le<=next.ls)return notice('Keep a positive length inside the clip source.');
  if(action!=='move'&&!clip.l&&(next.s<clip.s||next.e>clip.e))return notice('Trim inside the available source.');
  for(const [field,other] of Object.entries(state)){
   if(field===key||!field.startsWith(prefix)||field.slice(prefix.length).includes('/')||other?.ln)continue;
   if(next.s<other?.e-MIN&&next.e>other?.s+MIN)return notice('Move to free space so no existing clip is overwritten.');
  }
  ops.push([key,next]);
 }
 if(!live.sendOps(ops))return notice('Live did not accept the clip edit.');
 return true;
}

export function attachClipGesture({block,clip,getLive,beatWidth,notice,select}){
 for(const side of ['left','right']){
  const edge=document.createElement('span');edge.className='als-edge als-'+side;edge.dataset.trim=side;edge.title='Trim '+side+(side==='right'&&clip.k==='a'?' · Shift-drag to stretch':'');block.append(edge);
 }
 let moved=false;
 block.onclick=e=>{e.stopPropagation();if(!moved)select();moved=false;};
 block.onpointerdown=e=>{
  moved=false;if(e.button!==0||!getLive().canEdit||clip.ln)return;
  const live=getLive(),source=live.controller,captured=live.state()[clip.key],start=e.clientX,action=e.target.dataset.trim||'move';
  const stretch=action==='right'&&clip.k==='a'&&e.shiftKey;
  const origin=action==='right'?clip.e:clip.s;
  let beat=origin;
  block.setPointerCapture(e.pointerId);e.stopPropagation();
  block.onpointermove=event=>{
   const delta=event.clientX-start;if(!moved&&Math.abs(delta)<3)return;
   moved=true;beat=Math.max(0,snap(origin+delta/beatWidth,event.altKey));
   if(action==='right')beat=Math.max(clip.s+.01,beat);
   if(action==='left')beat=Math.min(clip.e-.01,beat);
   const s=action==='right'?clip.s:beat;
   const duration=action==='move'?clip.e-clip.s:action==='left'?clip.e-beat:beat-clip.s;
   block.style.left=s*beatWidth+'px';block.style.width=duration*beatWidth+'px';block.classList.add('als-preview');
  };
  const end=event=>{
   block.onpointermove=block.onpointerup=block.onpointercancel=block.onlostpointercapture=null;
   block.classList.remove('als-preview');block.style.left=clip.s*beatWidth+'px';block.style.width=(clip.e-clip.s)*beatWidth+'px';
   if(moved&&event.type==='pointerup'&&source===getLive().controller){
    if(stretch)warpClip(getLive,clip.key,captured,notice,beat-clip.s);
    else editClip(getLive,clip.key,action,beat,captured,notice);
   }
  };
  block.onpointerup=block.onpointercancel=block.onlostpointercapture=end;
 };
}

export function arrangementEditor({box,clip,getLive,notice}){
 const captured=getLive().state()[clip.key],owner=getLive().controller;
 for(const [label,action,value] of [['Move to','move',clip.s],['Trim start','left',clip.s],['Trim end','right',clip.e],['Split at','split',(clip.s+clip.e)/2]]){
  const field=document.createElement('label'),input=document.createElement('input'),button=document.createElement('button');
  field.className='als-edit';button.textContent=label;button.type='button';
  input.type='number';input.step='any';input.min='1';input.value=round(value+1);input.setAttribute('aria-label',label+' beat');
  button.onclick=()=>{if(box.isConnected&&owner===getLive().controller)editClip(getLive,clip.key,action,input.valueAsNumber-1,captured,notice);};
  input.onkeydown=e=>{e.stopPropagation();if(e.key==='Enter')button.click();};
  field.append(button,input);box.append(field);
 }
}

async function convertNotes(input,decode){
 const bytes=decode?Uint8Array.from(atob(input.slice(2)),c=>c.charCodeAt(0)):new TextEncoder().encode(JSON.stringify(input));
 const codec=decode?new DecompressionStream('deflate'):new CompressionStream('deflate');
 const reader=new Blob([bytes]).stream().pipeThrough(codec).getReader();
 let length=0;const chunks=[];
 for(;;){
  const {value,done}=await reader.read();if(done)break;
  length+=value.length;if(length>8*1024*1024){await reader.cancel();throw new Error('MIDI clip exceeds the browser editing limit.');}
  chunks.push(value);
 }
 if(decode)return JSON.parse(await new Blob(chunks).text());
 let text='';
 for(const chunk of chunks)for(let i=0;i<chunk.length;i+=8192)text+=String.fromCharCode(...chunk.subarray(i,i+8192));
 return 'z:'+btoa(text);
}
export function encodeNotes(rows){
 const sorted=rows.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
 return sorted.length>48?convertNotes(sorted,false):sorted;
}
export async function readNotes(value){
 const rows=typeof value==='string'&&value.startsWith('z:')?await convertNotes(value,true):value;
 if(!Array.isArray(rows)||rows.length>50000||rows.some(row=>!Array.isArray(row)||row.length<5||!row.every(Number.isFinite)))throw new Error('Waiting for editable MIDI notes from Live.');
 return rows;
}

// Keep expression, probability and release columns on every note edit.
export async function pianoRoll({box,clip,getLive,notice,scroll}){
 const key=clip.key+'/n',owner=getLive().controller,snapshot=clip.notes;
 let rows;
 try{rows=await readNotes(snapshot);}catch(error){box.textContent=error.message;return;}
 if(!box.isConnected)return;
 const start=Math.min(0,clip.ls||0,...rows.map(n=>n[1])),end=Math.max(4,clip.le||0,...rows.map(n=>n[1]+n[2]));
 const grid=document.createElement('div'),pitchHeight=15,beatWidth=64,offset=46;
 grid.className='als-piano-grid';grid.style.width=(offset+(end-start)*beatWidth)+'px';grid.style.height=128*pitchHeight+'px';
 const name=p=>['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][p%12]+(Math.floor(p/12)-2);
 async function save(next){
  try{
   const payload=await encodeNotes(next);
   const live=getLive(),state=live.state();
   if(!box.isConnected||owner!==live.controller||!state[clip.key]||JSON.stringify(state[key])!==JSON.stringify(snapshot))return notice('The clip changed. Try the note edit again.');
   if(!live.sendOps([[key,payload]]))notice('Unable to edit these MIDI notes.');
  }catch(error){notice(error.message);}
 }
 function audition(node,e,pitch){
  const voice=getLive().noteVoice(0,pitch,.8,'Armed Live tracks');if(!voice)return;
  node.setPointerCapture(e.pointerId);
  const release=()=>{voice.release();node.onpointerup=node.onpointercancel=node.onlostpointercapture=null;};
  node.onpointerup=node.onpointercancel=node.onlostpointercapture=release;
 }
 for(let pitch=127;pitch>=0;pitch--){
  const line=document.createElement('div'),keyButton=document.createElement('button');
  line.className='als-piano-line'+(name(pitch).includes('♯')?' als-black':'');keyButton.textContent=name(pitch);
  keyButton.onpointerdown=e=>{e.stopPropagation();audition(keyButton,e,pitch);};
  line.ondblclick=e=>{
   if(e.target!==line||!getLive().canEdit)return;
   const time=snap((e.clientX-grid.getBoundingClientRect().left-offset)/beatWidth+start,e.altKey);
   if(time>=start&&time<end)save([...rows,[pitch,time,.25,100,0]]);
  };
  line.append(keyButton);grid.append(line);
 }
 const pos=(node,[pitch,time,len,velocity,mute])=>{
  node.style.top=(127-pitch)*pitchHeight+'px';node.style.left=offset+(time-start)*beatWidth+'px';
  node.style.width=Math.max(3,len*beatWidth)+'px';node.style.opacity=mute ? .35 : (.55+velocity/285);
  node.title=name(pitch)+' · '+len+' beats · velocity '+velocity;
 };
 for(const [idx,row] of rows.entries()){
  const node=document.createElement('button');node.className='als-piano-note';node.textContent=name(row[0]);pos(node,row);
  node.ondblclick=e=>{e.stopPropagation();if(getLive().canEdit)save(rows.filter((_,i)=>i!==idx));};
  node.onpointerdown=e=>{
   if(!getLive().canEdit||e.button!==0)return;
   e.stopPropagation();node.setPointerCapture(e.pointerId);
   const resize=e.clientX>=node.getBoundingClientRect().right-4;
   let updated;
   node.onpointermove=event=>{
    const x=event.clientX-e.clientX,y=event.clientY-e.clientY;if(!updated&&Math.hypot(x,y)<3)return;
    updated=[...row];
    if(e.shiftKey)updated[3]=Math.min(127,Math.max(1,row[3]-Math.round(y)));
    else if(resize)updated[2]=Math.max(.01,snap(row[2]+x/beatWidth,event.altKey));
    else{
     updated[0]=Math.max(0,Math.min(127,row[0]-Math.round(y/pitchHeight)));
     updated[1]=Math.max(start,snap(row[1]+x/beatWidth,event.altKey));
    }
    pos(node,updated);
   };
   node.onpointerup=node.onpointercancel=node.onlostpointercapture=event=>{
    node.onpointerup=node.onpointercancel=node.onlostpointercapture=node.onpointermove=null;
    pos(node,row);if(updated&&event.type==='pointerup')save(rows.map((n,i)=>i===idx?updated:n));
   };
  };
  grid.append(node);
 }
 box.replaceChildren(grid);
 const focus=rows[0]?.[0]??60;
 box.scrollTop=scroll?.top??Math.max(0,(127-focus)*pitchHeight-box.clientHeight*.55);
 box.scrollLeft=scroll?.left??Math.max(0,(clip.sm-start)*beatWidth);
}

// Session envelopes are arrays of native Live values with four Bézier
// coefficients per point. The bridge does not expose Arrangement envelopes.
export function sessionEnvelopes({box,clip,state,getLive,notice,oldPath}){
 const owner=getLive().controller;
 const prefix=clip.key+'/e/',paths=new Set(['vol','pan']);
 for(const key of Object.keys(state))if(key.startsWith(prefix))paths.add(key.slice(prefix.length));
 const chooser=document.createElement('select'),points=document.createElement('div');
 chooser.setAttribute('aria-label','Clip automation');box.append(chooser,points);
 for(const path of paths){
  const option=document.createElement('option');option.value=path;option.textContent=path==='vol'?'Volume':path==='pan'?'Pan':path;chooser.append(option);
 }
 if(paths.has(oldPath))chooser.value=oldPath;
 chooser.onchange=()=>{
  const key=prefix+chooser.value,rows=state[key]||[];
  points.replaceChildren();if(!Array.isArray(rows))return;
  function commit(next){
   if(!box.isConnected||owner!==getLive().controller||!getLive().state()[clip.key])return;
   if(JSON.stringify(getLive().state()[key]||[])!==JSON.stringify(rows))return notice('The envelope changed. Select it again.');
   if(!getLive().sendOps([[key,next.sort((a,b)=>a[0]-b[0])]]))notice('Unable to edit this envelope.');
  }
  for(const [idx,row] of rows.entries()){
   const field=document.createElement('div');field.className='als-edit';
   for(const col of [0,1]){
    const input=document.createElement('input');input.type='number';input.step='any';input.value=row[col];
    input.setAttribute('aria-label',col?'Value':'Beat');
    input.onchange=()=>{if(Number.isFinite(input.valueAsNumber))commit(rows.map((r,i)=>i===idx?r.map((v,c)=>c===col?input.valueAsNumber:v):r));};
    field.append(input);
   }
   const remove=document.createElement('button');remove.textContent='−';remove.title='Delete point';remove.onclick=()=>commit(rows.filter((_,i)=>i!==idx));field.append(remove);points.append(field);
  }
  const add=document.createElement('button');add.textContent='+ Point';add.onclick=()=>commit([...rows,[rows.length?rows.at(-1)[0]+1:0,rows.at(-1)?.[1]??(chooser.value==='vol' ? .85 : 0),0,0,1,1]]);
  points.append(add);
 };
 chooser.onchange();
}
