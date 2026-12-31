// Microphone takes run through Freestyle's own (Default studio) recorder:
// host.recording, see "Recording" in HOST_CONTRACT.md. This file only gives it
// the shape the view's engine already uses. Same file in every view; without
// the capability (standalone) the view keeps its own recorder.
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

export class HostRecorder extends EventTarget{
 constructor(recording,{on,mode='freestyle'}={}){
  super();Object.assign(this,{api:recording,mode,state:'idle',generation:0,target:null,attempt:null,input:{deviceId:''},studio:null});
  on?.('recording',detail=>this.follow(detail));on?.('recording-take',take=>{if(take)this.finished=take;});
 }
 get recording(){return this.state==='recording';}
 set(state,detail={}){this.state=state;this.dispatchEvent(new CustomEvent('state',{detail:{state,takeId:this.target?.takeId,laneId:this.target?.laneId,...detail}}));}
 setInput(input={}){this.input={...this.input,...input};}
 // Freestyle's own recorder state: its count-in, and a take it ended itself.
 follow(detail){
  if(!this.target)return;
  if(this.state==='connecting'){
   if(detail.laneId&&detail.laneId!==this.target.laneId){this.target.laneId=detail.laneId;this.dispatchEvent(new CustomEvent('lane',{detail:{laneId:detail.laneId}}));}
   if(detail.countInAtMs&&detail.countInAtMs!==this.countInAt){this.countInAt=detail.countInAtMs;this.dispatchEvent(new CustomEvent('state',{detail:{state:'counting-in',countInBeats:detail.countInBeats}}));}
  }else if(this.state==='recording'&&detail.phase!=='recording')this.dispatchEvent(new CustomEvent('host-ended'));
 }
 async start({laneId,startSec,countInBeats}={}){
  this.finished=null;const keyboard=keepKeyboard();
  const generation=++this.generation,takeId=`host-${Date.now()}-${generation}`;this.target={takeId,laneId:laneId||null,startSec};this.countInAt=0;
  // The host call stays inside the click: the microphone needs it.
  const starting=this.api.start({source:this.input.mode==='instrument'?'guitar':'microphone',laneId,startSec,countInBeats,micDeviceId:this.input.deviceId||''});this.set('connecting');
  try{
   const live=await starting;if(generation!==this.generation)throw cancelled();
   Object.assign(this.target,{laneId:live.laneId||laneId||null,startSec:live.startSec,countIn:live.countInBeats?{beats:live.countInBeats}:null});
   this.dispatchEvent(new CustomEvent('timing',{detail:{phase:'start',takeId,songStartSec:live.startSec}}));
   this.set('recording');return{...this.target,mode:this.mode};
  }catch(error){if(generation===this.generation){this.target=null;this.set(error?.name==='AbortError'?'idle':'error',{message:error?.message});}throw error;}
  finally{setTimeout(keyboard,500);}
 }
 async cancel(){this.generation++;this.target=null;const done=this.api.stop();this.set('idle');await done;}
 async stop(){
  const target=this.target;if(!target)throw new Error('No take is being recorded.');
  const keyboard=keepKeyboard();this.set('stopping');
  try{
   const saved=await this.api.stop(),done=saved?.status==='saved';
   const take={...target,clipId:done?saved.trackId:null,laneId:saved?.laneId||target.laneId,startSec:done?saved.startSec:target.startSec,durationSec:saved?.durationSec,projectId:saved?.projectId||null,mode:this.mode,saving:!done};
   this.target=null;this.set('stopped',{clipId:take.clipId,laneId:take.laneId});return take;
  }catch(error){this.target=null;this.set('error',{message:error?.message});throw error;}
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
 const seconds=()=>{const value=Number(engine.session.positionAt?.()?.seconds);return Number.isFinite(value)&&value>=0?value:0;};
 engine.hostRecording=true;engine.prewarmRecording=()=>false;engine.dropRecordingPrewarm=()=>false;
 engine.startRecording=async(options={})=>{
  if(engine.recordingContext||['connecting','recording','stopping'].includes(recorder.state))throw new Error('A microphone take is already being captured or saved.');
  if(options.loopTakes){engine.recorder=own;try{return await ownStart.call(engine,options);}catch(error){engine.recorder=recorder;throw error;}}
  const rolling=!!engine.session.positionAt?.()?.playing,wanted=request(options)||{};
  // Over a rolling song the take punches in where the song is.
  const startSec=rolling?undefined:Number.isFinite(wanted.startSec)?wanted.startSec:seconds();
  const context={known:new Set((engine.session.rawProject?.clips||[]).map(clip=>String(clip.id))),projectId:engine.projectId,contextTrackId:engine.session.trackId,state:'starting',laneId:wanted.laneId||null,bpm:Number(engine.project?.bpm)||120,songStartSec:startSec??seconds()};
  engine.recordingContext=context;
  try{
   const live=await recorder.start({laneId:wanted.laneId,startSec,countInBeats:rolling?0:wanted.countInBeats||0});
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
 /** The take's clip in this view's project. Freestyle may still be saving when Stop returns: it names the clip later
  * ("recording-take"), and a clip on the take's track that was not there before it is the take as well. The project is read
  * until the clip is in it: at once, then less and less often. */
 const land=async(take,context,current)=>{
  const until=Date.now()+TAKE_LANDS_MS;let wait=250;
  for(;;){
   await engine.session.refresh().catch(()=>{});if(!current())return null;
   const done=recorder.finished;if(!take.clipId&&done?.trackId&&(!take.laneId||!done.laneId||done.laneId===take.laneId))Object.assign(take,{clipId:done.trackId,startSec:done.startSec??take.startSec,durationSec:done.durationSec??take.durationSec,saving:false});
   const clip=clipOf(take.clipId)||(take.clipId?null:clips().find(item=>!context.known.has(String(item.id))&&String(item.laneId??item.lane_id??'')===String(take.laneId)))||null;
   if(clip){if(!take.clipId)take.clipId=clip.id;return clip;}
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
  return landing=context.stopPromise=(async()=>{
   try{
    const take=await recorder.stop(),current=()=>engine.projectId===context.projectId;
    engine.lastTake={...take,persisted:true};
    // Freestyle has the take: the next one can start while this view reads it back.
    if(engine.recordingContext===context)engine.recordingContext=null;
    if(take.clipId)try{engine.onTakePlaced?.({...take,saved:true,projectId:context.projectId});}catch{}
    const clip=current()?await land(take,context,current):null;
    return{persisted:true,savePending:take.saving,saving:take.saving,native:true,finalized:take.clipId?{clipId:take.clipId}:null,take,clipId:take.clipId,laneId:take.laneId,canonicalClip:clip,projectId:context.projectId,currentProject:current()};
   }finally{if(engine.recordingContext===context)engine.recordingContext=null;}
  })();
 };
 return true;
}
