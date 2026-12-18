// Record the same note leases used for live audition. Transport and onset
// positions come from the audible Live playhead, not the cloud project clock.
import {liveId,encodeNotes} from './abl-live-edits.js';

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
   deadline:performance.now()+4000,originalTitle:button.title};
  button.classList.add('recording');button.setAttribute('aria-pressed','true');
  button.title='Finish Live MIDI recording (F9)';
  current.unwatch=live.observeNotes((pitch,velocity)=>{
   if(current!==take)return;
   const at=live.positionAt()?.beat;
   if(!Number.isFinite(at)||at>=limit)return;
   const item={pitch,velocity,on:Math.max(start,at)};
   current.events.push(item);
   return ()=>{if(current===take)item.off=live.positionAt()?.beat;};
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
  if(!events.length||!current.rolling)return notice('No MIDI notes recorded.');
  const pos=getLive().positionAt();
  const end=round(Math.min(limit,Math.max(current.end,pos?.playing?pos.beat:start,start+.01)));
  const rows=[];
  for(const {pitch,on,off,velocity} of events){
   const from=round(on-start),until=Math.min(end,Math.max(on+.001,Number.isFinite(off)?off:end));
   const length=round(until-start-from);
   if(length>0)rows.push([pitch,from,length,Math.max(1,Math.min(127,Math.round(velocity*127))),0]);
  }
  if(!rows.length)return notice('No MIDI notes recorded.');
  try{
   const payload=await encodeNotes(rows);
   const live=getLive(),state=live.state(),id=liveId(),key=prefix+id;
   if(!live.canEdit||live.controller!==owner||state['al/t/'+track]?.k!=='m'||state[key]||
      nextBoundary(state,prefix,start)<end-.0001)return notice('Live changed during this take. MIDI was not written.');
   const clip={k:'m',l:0,ls:0,le:round(end-start),sm:0,s:start,e:end};
   if(!live.sendOps([[key,clip],[key+'/n',payload]]))return notice('Live could not accept the MIDI take.');
   notice('Sent '+rows.length+' MIDI notes to Live.');
  }catch(error){notice('MIDI take failed. '+error.message);}
 }
 return {toggleMidiRecord,finishMidiRecord};
}
