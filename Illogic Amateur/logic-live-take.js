// A native MIDI take uses the desktop's song clock and its audible note
// leases. It never starts the microphone recorder or a second instrument.
import {NoteTake,paintTakeNotes} from './logic-note-recorder.js';
import {encodeMidi} from './midi.js';

let active=null;
export function captureLogicVoice(live,track,pitch,velocity,voice){
 const take=active;
 if(!take||take.live!==live||take.track!==track)return voice;
 take.sample();
 if(active!==take||!take.notes.noteOn(pitch,velocity,take.beat))return voice;
 const press=take.notes.held.get(pitch);
 return {...voice,release(){
  voice.release();
  if(active===take&&take.notes.held.get(pitch)===press){
   take.sample();
   take.notes.noteOff(pitch,take.beat);
  }
 }};
}

function recover(take,notes){
 const {start,bpm,notice,name}=take;
 const relative=notes.map(n=>({...n,start:n.start-start}));
 const bars=Math.ceil(relative.reduce((end,n)=>Math.max(end,n.start+n.duration),0)/4);
 const blob=encodeMidi({bpm,channels:[{id:'rec',name,type:'instrument'}],
  patterns:[{id:'take',cloudRaw:{bars},notes:{rec:relative}}]},'pattern');
 const link=document.createElement('a');
 link.href=URL.createObjectURL(blob);link.download='Logic take.mid';link.click();
 setTimeout(()=>URL.revokeObjectURL(link.href),30000);
 notice('Could not place this take safely. Check Downloads for Logic take.mid.');
}

export function stopLogicTake(stopTransport=false){
 const take=active;
 if(!take)return;
 active=null;
 clearInterval(take.timer);
 take.el.remove();
 const button=document.querySelector('#record');
 button.classList.remove('recording');button.setAttribute('aria-pressed','false');
 const {live,track,controller,ppq,notice,start,name}=take;
 const same=live.connected&&controller===live.controller&&controller.notes.sender===take.sender;
 const clock=same&&live.positionAt();
 if(clock?.playing&&clock.beat>take.beat)take.beat=clock.beat;
 if(stopTransport&&same)live.transport('stop');
 const notes=take.notes.finish(take.beat);
 if(!notes.length)return notice('No MIDI notes recorded.');
 const t=Math.round(start*ppq),nt=notes.map(n=>[
  Math.max(0,Math.round(n.start*ppq)-t),Math.max(1,Math.round(n.duration*ppq)),
  n.pitch,Math.max(1,Math.round(n.velocity*127)),1
 ]);
 const l=nt.reduce((end,n)=>Math.max(end,n[0]+n[1]),Math.round(take.beat*ppq)-t);
 const key='lg/rg/'+crypto.randomUUID().replaceAll('-','').slice(0,12);
 const state=same&&live.state();
 if(!state||!live.canEdit||state[key]||state['lg/tk/'+track]?.k!=='instrument'||
    Object.entries(state).some(([k,c])=>k.startsWith('lg/rg/')&&c?.tr===track&&c.t<t+l&&c.t+c.l>t)||
    !live.sendOps([[key,{k:'m',tr:track,t,l,so:0,n:name,nt}]]))return recover(take,notes);
 notice('Sent '+notes.length+' MIDI note'+(notes.length===1?'':'s')+' to Logic Pro.');
}

export function toggleLogicTake(live,track,grid,notice){
 if(active){stopLogicTake(true);return true;}
 const state=live?.state(),info=state?.['lg/tk/'+track];
 if(info?.k!=='instrument')return false;
 const controller=live.controller,clock=live.positionAt(),ppq=state['lg/ppq'];
 if(!live.canEdit||!controller.canPlayNotes||!grid||controller.noteChannel?.channel!==0||controller.noteChannel?.name!==track){
  notice('Select the same playable software instrument in Logic Pro first.');return true;
 }
 if(!Number.isFinite(clock?.beat)||!Number.isSafeInteger(ppq)||ppq<=0){
  notice('Waiting for the Logic Pro playhead.');return true;
 }
 const start=clock.beat,t=Math.round(start*ppq);
 if(Object.entries(state).some(([k,c])=>k.startsWith('lg/rg/')&&c?.tr===track&&c.t<=t&&c.t+c.l>t)){
  notice('Move the playhead to empty space on the instrument track before recording.');return true;
 }
 const sentPlay=!clock.playing;
 if(sentPlay&&!live.transport('play'))return true;
 const button=document.querySelector('#record');
 button.classList.add('recording');button.setAttribute('aria-pressed','true');
 const el=document.createElement('div'),label=document.createElement('strong'),canvas=document.createElement('canvas');
 el.className='logic-live-region';el.dataset.kind='m';
 el.style.cssText='pointer-events:none;background:#ae2939;left:calc(var(--bar) * '+start/4+')';
 canvas.width=640;canvas.height=64;el.append(label,canvas);grid.append(el);
 const take=active={live,controller,sender:controller.notes.sender,track,notice,el,start,beat:start,ppq,bpm:clock.bpm,
  name:info.n||'MIDI take',notes:new NoteTake({startBeat:start}),rolling:clock.playing,sentPlay};
 const waiting=performance.now();
 take.sample=()=>{
  if(active!==take)return;
  const current=live.positionAt();
  // Logic never started within 3 s of the Play this take sent: that Play may still be on its way. Send Stop with
  // the take's end, or Logic starts afterwards and keeps rolling with no take.
  const neverRolled=!current?.playing&&!take.rolling&&take.sentPlay&&performance.now()-waiting>3000;
  if(!live.canEdit||controller!==live.controller||controller.notes.sender!==take.sender||controller.noteChannel?.name!==track||
     (!current?.playing&&(take.rolling||performance.now()-waiting>3000))||
     (current?.playing&&current.beat<take.beat-.125)){
   stopLogicTake(neverRolled);return;
  }
  if(current?.playing){take.rolling=true;take.beat=Math.max(take.beat,current.beat);}
 };
 function draw(){
  take.sample();if(active!==take)return;
  const length=Math.max(.125,take.beat-start);
  el.style.width='max(90px,calc(var(--bar) * '+length/4+'))';
  label.textContent=take.rolling?'MIDI · '+take.notes.count:'Waiting…';
  paintTakeNotes(canvas.getContext('2d'),take.notes.preview(take.beat),{width:640,height:64,startBeat:start,lengthBeats:length,color:'#fff'});
 }
 take.timer=setInterval(draw,40);draw();
 return true;
}
