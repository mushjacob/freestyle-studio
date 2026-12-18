// Record the same note leases used for live audition. Transport and onset
// positions come from the audible Live playhead, not the cloud project clock.
import {liveId,encodeNotes} from './abl-live-edits.js';
import {encodeMidi} from './midi.js';

const round=x=>Math.round(x*10000)/10000;
function nextBoundary(state,prefix,start){
 let end=Infinity;
 for(const [key,clip] of Object.entries(state)){
  if(key.startsWith(prefix)&&key.split('/').length===4&&!clip?.ln&&clip?.e>start)end=Math.min(end,clip.s);
 }
 const loop=state['al/loop'];
 if(loop?.[0]&&loop[1]+loop[2]>start)end=Math.min(end,loop[1]+loop[2]);
 return end;
}

// Keep unsent notes in this tab only. A new connection or an overlapping
// clip must never redirect this take into another project or overwrite data.
function recover({start,bpm,stamp},rows,reason,notice){
 let tray=document.querySelector('.als-unsent-takes');
 if(!tray){
  tray=document.createElement('aside');tray.className='als-unsent-takes';
  tray.setAttribute('aria-label','Unsent MIDI takes');document.body.append(tray);
 }
 const item=document.createElement('div'),message=document.createElement('div');
 message.textContent=reason+' · Beat '+round(start+1)+' · '+rows.length+' notes';
 const download=document.createElement('button'),dismiss=document.createElement('button');
 download.type=dismiss.type='button';
 download.textContent='Download MIDI';dismiss.textContent='Dismiss';
 item.append(message,download,dismiss);tray.append(item);
 notice('Unsent MIDI take. Download a copy before leaving this page.');
 let downloaded=false;
 download.onclick=()=>{
  // Native Live positions are measured in 960 ticks per beat.
  const ppq=960;
  let lengthTicks=1;
  const notes=rows.map(([pitch,at,len,velocity])=>{
   const start=Math.round(at*ppq),end=Math.max(start+1,Math.round((at+len)*ppq));
   lengthTicks=Math.max(lengthTicks,end);
   return {pitch,start:start/ppq,duration:(end-start)/ppq,velocity:velocity/127};
  });
  let file,extension='mid';
  try{
   const pattern={id:'take',cloudRaw:{ppq,lengthTicks},notes:{keys:notes}};
   file=encodeMidi({title:'Live take',bpm,channels:[{id:'keys'}],patterns:[pattern]},'pattern');
  }catch{
   // Retain every original note even if the standard MIDI writer refuses a take.
   file=new Blob([JSON.stringify({start,bpm,rows})],{type:'application/json'});
   extension='json';notice('MIDI export failed. Downloading the original note data.');
  }
  const a=document.createElement('a');a.href=URL.createObjectURL(file);
  a.download='Live-take-'+stamp+'.'+extension;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);downloaded=true;
 };
 dismiss.onclick=()=>{
  if(!downloaded&&!confirm('Discard this unsent MIDI take?'))return;
  item.remove();if(!tray.childElementCount)tray.remove();
 };
}

export function liveMidiTake({getLive,notice,preview}){
 let take=null;
 const button=document.getElementById('record');
 function toggleMidiRecord(){
  if(take){finishMidiRecord();return true;}
  const live=getLive(),state=live.state(),track=state['al/view']?.track;
  if(state['al/t/'+track]?.k!=='m')return false;
  if(!live.canEdit||live.controller.hello?.caps?.notes!==true){
   notice('Live MIDI input is unavailable.');return true;
  }
  const pos=live.positionAt();
  if(!Number.isFinite(pos?.beat)){notice('Wait for the Live playhead.');return true;}
  const start=round(pos.beat),prefix='al/a/'+track+'/',limit=nextBoundary(state,prefix,start);
  if(limit-start<.01){notice('Move the playhead to empty space on this MIDI track.');return true;}
  if(!pos.playing&&!live.transport('play'))return true;
  const current=take={owner:live.controller,track,prefix,start,limit,end:start,events:[],rolling:pos.playing,
   stamp:Date.now(),bpm:pos.bpm||state.tempo||120,deadline:performance.now()+4000,originalTitle:button.title};
  button.classList.add('recording');button.setAttribute('aria-pressed','true');
  button.title='Finish Live MIDI recording (F9)';
  current.unwatch=live.observeNotes((pitch,velocity)=>{
   if(current!==take||current.owner!==live.controller)return;
   const at=live.positionAt()?.beat;
   if(!Number.isFinite(at)||at>=limit)return;
   const item={pitch,velocity,on:Math.max(start,at),pressed:performance.now()};
   current.events.push(item);
   return ()=>{if(current===take&&current.owner===live.controller){item.off=live.positionAt()?.beat;item.released=performance.now();}};
  });
  notice('Recording MIDI to Arrangement. Press M to enable the computer keyboard if needed.');
  function frame(){
   if(current!==take)return;
   const pos=live.positionAt();
   if(!live.canEdit||current.owner!==live.controller||!Number.isFinite(pos?.beat))return finishMidiRecord();
   if(pos.playing){
    current.rolling=true;
    if(pos.beat<current.end-.25)return finishMidiRecord();
    current.end=Math.max(current.end,Math.min(limit,pos.beat));
    preview(current);
    if(pos.beat>=limit)return finishMidiRecord();
   }else if(current.rolling||performance.now()>current.deadline)return finishMidiRecord();
   requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return true;
 }

 async function finishMidiRecord(){
  if(!take)return;
  const current=take;take=null;
  current.unwatch();preview(null);
  button.classList.remove('recording');button.setAttribute('aria-pressed','false');button.title=current.originalTitle;
  const {owner,track,start,prefix,limit,events}=current;
  if(!events.length)return notice('No MIDI notes recorded.');
  // If transport never started, the playhead supplied no usable timing.
  // Preserve key timing for local recovery only, never for an automatic write.
  if(!current.rolling){
   const first=events[0].pressed,now=performance.now(),scale=current.bpm/60000;
   return recover(current,events.map(e=>[e.pitch,(e.pressed-first)*scale,
    Math.max(.001,((e.released??now)-e.pressed)*scale),Math.max(1,Math.round(e.velocity*127)),0]),
    'Transport did not start. Using key timing',notice);
  }
  const active=getLive(),pos=active?.controller===owner?active.positionAt():null;
  let last=current.end;
  for(const event of events)last=Math.max(last,event.on+.001,Number.isFinite(event.off)?event.off:start);
  const end=round(Math.min(limit,Math.max(last,pos?.playing&&Number.isFinite(pos.beat)?pos.beat:start,start+.01)));
  const rows=[];
  for(const {pitch,on,off,velocity} of events){
   const from=round(on-start),until=Math.min(end,Math.max(on+.001,Number.isFinite(off)?off:end));
   const length=round(until-start-from);
   if(length>0)rows.push([pitch,from,length,Math.max(1,Math.min(127,Math.round(velocity*127))),0]);
  }
  if(!rows.length)return notice('No MIDI notes recorded.');
  const unsent=reason=>recover(current,rows,reason,notice);
  try{
   const payload=await encodeNotes(rows);
   const live=getLive(),state=live.state(),id=liveId(),key=prefix+id;
   if(!live.canEdit||live.controller!==owner||state['al/t/'+track]?.k!=='m'||state[key]||
      nextBoundary(state,prefix,start)<end-.0001)return unsent('The destination changed during recording');
   const clip={k:'m',l:0,ls:0,le:round(end-start),sm:0,s:start,e:end};
   if(!live.sendOps([[key,clip],[key+'/n',payload]]))return unsent('Live could not accept the take');
   notice('Sent '+rows.length+' MIDI notes to Live.');
  }catch(error){unsent('MIDI take failed. '+error.message);}
 }
 return {toggleMidiRecord,finishMidiRecord};
}
