// Microphone takes run through Freestyle's own (Default studio) recorder:
// host.recording, see "Recording" in HOST_CONTRACT.md. This file only gives it
// the shape the view's engine already uses. Same file in every view; without
// the capability (standalone) the view keeps its own recorder.
import {MicChoice} from './mic-choice.js';
/** From a stopped song Freestyle opens the microphone during the count-in: only then does the take begin exactly at the
 * playhead. Without one the song starts first, and the take begins when the microphone is ready (up to a second later). */
export const MIN_COUNT_IN_BEATS=1;
/** Freestyle's own count-in, for a view without a count-in setting. With more than one click its recorder also finds them in
 * the microphone's sound and places the take by them. */
export const COUNT_IN_BEATS=4;
/** Freestyle's recorder answers its level 0..1 on a dB scale (0 = -60 dBFS, 1 = -6 dBFS); a waveform is drawn from the
 * linear amplitude. Its 0 is silence; null (nothing heard yet) stays null. */
export function linearLevel(level){
 if(level===null||level===undefined||!Number.isFinite(Number(level)))return null;
 const value=Math.min(1,Number(level));return value>0?10**((value*54-60)/20):0;
}
/** Freestyle's page can take the keyboard when a take starts or ends (it blurs its frames): ⌘Z and Space would then go to that
 * page. The view that had the keyboard gets it back, unless the person went to something else on the page. Returns the end. */
export function keepKeyboard(view=globalThis){
 if(!view.document?.hasFocus?.())return()=>{};
 const back=()=>{let page=null;try{page=view.parent===view?null:view.parent.document;}catch{}const at=page?.activeElement;if(page&&(!at||at===page.body))view.focus();};
 const lost=()=>{view.setTimeout(back,0);};view.addEventListener('blur',lost);
 const end=()=>{view.clearTimeout(timer);view.removeEventListener('blur',lost);},timer=view.setTimeout(end,10000);return end;
}
/** How long a stopped take is looked for in the project before this view gives up showing it as "saving". */
export const TAKE_LANDS_MS=120000;
const cancelled=()=>Object.assign(new Error('Recording was cancelled.'),{name:'AbortError'});

const number=value=>typeof value==='number'&&Number.isFinite(value)?value:null;
const gap=(a,b)=>number(a)===null||number(b)===null?0:Math.abs(a-b);
/** Which saved clip belongs to which take. Freestyle names the clip when Stop returns or, when saving takes longer, later
 * ("recording-take"); a clip that is new on the take's track, at its start, can be it as well. A clip belongs to one take only. */
export class TakeClips{
 constructor(){this.entries=[];}
 /** A take was stopped, its clip is still to come. `known`: the clips that were there before it; `heardSec`: how long it ran. */
 add(take,{known=new Set(),heardSec=null,projectId=null}={}){const entry={take,known,heardSec,projectId,landed:false};this.entries.push(entry);return entry;}
 drop(entry){this.entries=this.entries.filter(item=>item!==entry);}
 /** Freestyle answered this take's Stop with its clip: that counts more than what was taken for another one's. */
 name(entry,id){for(const {take,landed} of this.entries)if(take!==entry.take&&!landed&&String(take.clipId)===String(id))Object.assign(take,{clipId:null,saving:true});entry.take.clipId=id;}
 /** The take `clip` belongs to: the one that has it, else the waiting one it fits best (the oldest of equals), or null.
  * `named`: Freestyle says that it is the clip of a take. */
 give({id,laneId=null,startSec=null,durationSec=null},named=false){
  const owner=this.entries.find(({take})=>take.clipId!=null&&String(take.clipId)===String(id));if(owner)return owner;
  const open=this.entries.filter(({take,known})=>take.clipId==null&&!known.has(String(id))&&(named&&(!take.laneId||!laneId)||String(take.laneId)===String(laneId)));
  let fit=open.filter(({take})=>gap(take.startSec,startSec)<=1);if(!fit.length&&named&&open.length===1)fit=open;
  const best=fit.sort((a,b)=>gap(a.heardSec,durationSec)-gap(b.heardSec,durationSec))[0]||null;if(!best)return null;
  best.take.clipId=id;if(named)Object.assign(best.take,{startSec:number(startSec)??best.take.startSec,durationSec:number(durationSec)??best.take.durationSec,saving:false});return best;
 }
}
export class HostRecorder extends EventTarget{
 constructor(recording,{on,mode='freestyle'}={}){
  super();Object.assign(this,{api:recording,mode,state:'idle',generation:0,target:null,attempt:null,input:{deviceId:''},studio:null,clips:new TakeClips(),early:null});
  on?.('recording',detail=>this.follow(detail));on?.('recording-take',take=>this.finished(take));
 }
 get recording(){return this.state==='recording';}
 /** Freestyle saved a take: this one's, or an earlier one that took longer. */
 finished(take){
  if(take?.trackId==null)return;const clip={id:take.trackId,laneId:take.laneId,startSec:take.startSec,durationSec:take.durationSec};
  // A take that Freestyle ended itself can be saved before this view asks for its end.
  if(!this.clips.give(clip,true)&&this.ended)this.early=clip;
 }
 set(state,detail={}){this.state=state;this.dispatchEvent(new CustomEvent('state',{detail:{state,takeId:this.target?.takeId,laneId:this.target?.laneId,...detail}}));}
 setInput(input={}){this.input={...this.input,...input};}
 // Freestyle's own recorder state: its count-in, and a take it ended itself.
 follow(detail){
  if(!this.target)return;
  if(this.state==='connecting'){
   if(detail.laneId&&detail.laneId!==this.target.laneId){this.target.laneId=detail.laneId;this.dispatchEvent(new CustomEvent('lane',{detail:{laneId:detail.laneId}}));}
   if(detail.countInAtMs&&detail.countInAtMs!==this.countInAt){this.countInAt=detail.countInAtMs;this.dispatchEvent(new CustomEvent('state',{detail:{state:'counting-in',countInBeats:detail.countInBeats}}));}
  }else if(this.state==='recording'&&detail.phase!=='recording'&&(this.ended=true))this.dispatchEvent(new CustomEvent('host-ended'));
 }
 /** `heard()`: the song position now, for a take over a rolling song: it begins when the microphone runs, not at the press. */
 async start({laneId,startSec,countInBeats,heard=null}={}){
  this.early=null;this.ended=false;const keyboard=keepKeyboard();
  const generation=++this.generation,takeId=`host-${Date.now()}-${generation}`;this.target={takeId,laneId:laneId||null,startSec};this.countInAt=0;
  // The host call stays inside the click: the microphone needs it.
  const starting=this.api.start({source:this.input.mode==='instrument'?'guitar':'microphone',laneId,startSec,countInBeats,micDeviceId:this.input.deviceId||''});this.set('connecting');
  try{
   const live=await starting;if(generation!==this.generation)throw cancelled();const from=number(heard?.())??live.startSec;
   Object.assign(this.target,{laneId:live.laneId||laneId||null,startSec:from,countIn:live.countInBeats?{beats:live.countInBeats}:null});
   this.dispatchEvent(new CustomEvent('timing',{detail:{phase:'start',takeId,songStartSec:from}}));
   this.recordingAt=Date.now();this.set('recording');return{...this.target,mode:this.mode};
  }catch(error){if(generation===this.generation){this.target=null;this.set(error?.name==='AbortError'?'idle':'error',{message:error?.message});}throw error;}
  finally{setTimeout(keyboard,500);}
 }
 async cancel(){this.generation++;this.target=null;const done=this.api.stop();this.set('idle');await done;}
 /** `known`, `projectId`: the clips that were in the project before the take, and that project. */
 async stop({known,projectId}={}){
  const target=this.target;if(!target)throw new Error('No take is being recorded.');
  const keyboard=keepKeyboard(),take={...target,clipId:null,durationSec:undefined,projectId:null,mode:this.mode,saving:true};
  const entry=this.last=this.clips.add(take,{known,projectId,heardSec:(Date.now()-this.recordingAt)/1000});if(this.early){this.clips.give(this.early,true);this.early=null;}
  this.set('stopping');
  try{
   const saved=await this.api.stop();
   Object.assign(take,{laneId:saved?.laneId||take.laneId,durationSec:saved?.durationSec??take.durationSec,projectId:saved?.projectId||null});
   if(saved?.status==='saved'){this.clips.name(entry,saved.trackId);Object.assign(take,{startSec:saved.startSec,saving:false});}
   this.target=null;this.set('stopped',{clipId:take.clipId,laneId:take.laneId});return take;
  }catch(error){this.clips.drop(entry);this.target=null;this.set('error',{message:error?.message});throw error;}
  finally{setTimeout(keyboard,500);}
 }
 /** How loud the input is, as the height of its waveform 0..1, null before the first audio. The recorder answers an average;
  * the peaks a stored waveform shows are about three times as high (voice). */
 level(){try{const level=linearLevel(this.api.level());return level===null?null:Math.min(1,level*3);}catch{return null;}}
 inputLevel(){return Promise.resolve(this.level());}
 captureSecAtSong(){return null;}
}

/** request(options) → {laneId, startSec, countInBeats}: the view's own record settings. */
export function installHostRecording(engine,{host,mode,request=options=>({laneId:options.laneId}),onHostEnded=()=>{}}={}){
 const api=host?.capabilities?.hostRecording===true?host.recording:null;if(!api)return false;
 // FL loop recording (one take per pass) has no counterpart there: such a take uses the view's own recorder.
 const own=engine.recorder,ownStart=engine.startRecording,ownCancel=engine.cancelRecording,ownStop=engine.stopRecording,looping=()=>engine.recorder===own;
 const recorder=new HostRecorder(api,{on:(name,fn)=>host.on(name,fn),mode});engine.recorder=recorder;
 recorder.addEventListener('state',event=>{if(event.detail.state==='idle')engine.recordingContext=null;});
 // Freestyle names the take's track while it arms: a view draws the growing clip on it from then on. A track it has just
 // made for this take is not in the view's project yet, so the project is read until it is.
 const showLane=async laneId=>{const context=engine.recordingContext;if(!context||!laneId)return;context.laneId=laneId;
  for(let tries=0;tries<12&&engine.recordingContext===context&&!hasLane(laneId);tries++){await engine.session.refresh().catch(()=>{});if(hasLane(laneId))return;await new Promise(done=>setTimeout(done,250));}};
 recorder.addEventListener('lane',event=>{showLane(event.detail.laneId);});
 recorder.addEventListener('host-ended',()=>{if(engine.recordingContext?.state==='recording')onHostEnded();});
 const hasLane=id=>(engine.session.rawProject?.lanes||[]).some(lane=>String(lane.id)===String(id));
 const at=clock=>{const value=Number(clock?.seconds);return Number.isFinite(value)&&value>=0?value:0;},seconds=()=>at(engine.session.positionAt?.()),heard=()=>at((engine.positionAt||engine.session.positionAt)?.call(engine.positionAt?engine:engine.session));
 engine.micChoice=new MicChoice({recording:api,use:({deviceId,label})=>recorder.setInput({deviceId,label})});
 engine.hostRecording=true;engine.prewarmRecording=()=>false;engine.dropRecordingPrewarm=()=>false;
 engine.startRecording=async(options={})=>{
  if(engine.recordingContext||['connecting','recording','stopping'].includes(recorder.state))throw new Error('A microphone take is already being captured or saved.');
  if(options.loopTakes){engine.recorder=own;try{return await ownStart.call(engine,options);}catch(error){engine.recorder=recorder;throw error;}}
  const rolling=!!engine.session.positionAt?.()?.playing,wanted=request(options)||{};
  // Over a rolling song the take punches in where the song is.
  const startSec=rolling?undefined:Number.isFinite(wanted.startSec)?wanted.startSec:seconds();
  const context={known:new Set((engine.session.rawProject?.clips||[]).map(clip=>String(clip.id))),projectId:engine.projectId,contextTrackId:engine.session.trackId,state:'starting',laneId:wanted.laneId||null,bpm:Number(engine.project?.bpm)||120,songStartSec:startSec??seconds()};
  engine.recordingContext=context;recorder.clips.entries=recorder.clips.entries.filter(entry=>entry.projectId===engine.projectId);
  try{
   const live=await recorder.start({laneId:wanted.laneId,startSec,countInBeats:rolling?0:Math.max(MIN_COUNT_IN_BEATS,wanted.countInBeats??COUNT_IN_BEATS),heard:rolling?heard:null});
   if(engine.recordingContext!==context)throw cancelled();
   Object.assign(context,{state:'recording',laneId:live.laneId,songStartSec:live.startSec,takeId:live.takeId});showLane(live.laneId);
   return{...live,started_transport:!rolling,transportStarted:!rolling,startedTransport:!rolling};
  }catch(error){if(engine.recordingContext===context)engine.recordingContext=null;throw error;}
 };
 engine.cancelRecording=async()=>{
  if(looping()){try{return await ownCancel.call(engine);}finally{engine.recorder=recorder;}}
  const context=engine.recordingContext;if(!context)return;
  if(context.state!=='starting')throw new Error('Stop and save the active take before cancelling its context.');
  engine.recordingContext=null;await recorder.cancel();
 };
 // A note take of the view's own: Freestyle prepares the transport as for its own instrument takes (no song loop under it).
 engine.noteTaking=false;
 engine.prepareNoteTake=async()=>{engine.noteTaking=true;await api.beginNotes?.();};
 // A note take over a rolling song prepares nothing, but a hidden view still has to end it.
 engine.markNoteTake=()=>{engine.noteTaking=true;};
 engine.finishNoteTake=()=>{if(engine.noteTaking){engine.noteTaking=false;api.endNotes?.();}};
 const clips=()=>engine.session.rawProject?.clips||[],clipOf=id=>id==null?null:clips().find(clip=>String(clip.id)===String(id))||null;
 /** The take's clip in this view's project (`TakeClips`). Freestyle may still be saving when Stop returns: the project is read until
  * the clip is in it: at once, then less and less often. */
 const land=async(entry,current)=>{
  const {take}=entry,until=Date.now()+TAKE_LANDS_MS;let wait=250;
  for(;;){
   await engine.session.refresh().catch(()=>{});if(!current())return null;
   for(const clip of clips()){if(take.clipId!=null)break;if(!entry.known.has(String(clip.id)))recorder.clips.give({id:clip.id,laneId:clip.laneId??clip.lane_id??null,startSec:number(clip.startMs)===null?null:clip.startMs/1000,durationSec:clip.durationSec});}
   const clip=clipOf(take.clipId);if(clip){entry.landed=true;return clip;}
   if(Date.now()>until)return null;await new Promise(next=>setTimeout(next,wait));wait=Math.min(3000,wait*1.4);
  }
 };
 /** Null when a take can start now. Otherwise Freestyle still saves the last one (under two seconds, it takes one at a time):
  * a promise for the moment the next can start. */
 let landing=null;
 engine.recordingReady=()=>{
  const pause=ms=>new Promise(done=>setTimeout(done,ms)),saving=()=>recorder.state==='stopping'||engine.recordingContext?.state==='stopping'||api.state?.()?.phase==='saving';
  if(!saving())return null;const last=landing,until=Date.now()+15000;
  return(async()=>{while(saving()&&Date.now()<until)await pause(25);/* its clip takes the place of the live one first */await Promise.race([Promise.resolve(last).catch(()=>{}),pause(600)]);})();
 };
 engine.stopRecording=options=>{
  if(looping())return ownStop.call(engine,options).finally(()=>{engine.recorder=recorder;});
  const context=engine.recordingContext;if(!context)return Promise.reject(new Error('No take is being recorded.'));
  if(context.stopPromise)return context.stopPromise;
  context.state='stopping';
  // `ended`: Freestyle has the take. Its clip can take much longer to be in this view's project; the transport does not wait for that.
  const stopping=recorder.stop({known:context.known,projectId:context.projectId});context.ended=stopping.then(()=>{},()=>{});
  return landing=context.stopPromise=(async()=>{
   try{
    const take=await stopping,entry=recorder.last,current=()=>engine.projectId===context.projectId;
    engine.lastTake={...take,persisted:true};
    // Freestyle has the take: the next one can start while this view reads it back.
    if(engine.recordingContext===context)engine.recordingContext=null;
    if(take.clipId)try{engine.onTakePlaced?.({...take,saved:true,projectId:context.projectId});}catch{}
    const clip=current()?await land(entry,current):null;
    return{persisted:true,savePending:take.saving,saving:take.saving,native:true,finalized:take.clipId?{clipId:take.clipId}:null,take,clipId:take.clipId,laneId:take.laneId,canonicalClip:clip,projectId:context.projectId,currentProject:current()};
   }finally{if(engine.recordingContext===context)engine.recordingContext=null;}
  })();
 };
 return true;
}
