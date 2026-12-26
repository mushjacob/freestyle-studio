// Microphone takes run through Freestyle's own (Default studio) recorder:
// host.recording, see "Recording" in HOST_CONTRACT.md. This file only gives it
// the shape the view's engine already uses. Same file in every view; without
// the capability (standalone) the view keeps its own recorder.
const cancelled=()=>Object.assign(new Error('Recording was cancelled.'),{name:'AbortError'});

export class HostRecorder extends EventTarget{
 constructor(recording,{on,mode='freestyle'}={}){
  super();Object.assign(this,{api:recording,mode,state:'idle',generation:0,target:null,attempt:null,input:{deviceId:''},studio:null});
  on?.('recording',detail=>this.follow(detail));
 }
 get recording(){return this.state==='recording';}
 set(state,detail={}){this.state=state;this.dispatchEvent(new CustomEvent('state',{detail:{state,takeId:this.target?.takeId,laneId:this.target?.laneId,...detail}}));}
 setInput(input={}){this.input={...this.input,...input};}
 // Freestyle's own recorder state: its count-in, and a take it ended itself.
 follow(detail){
  if(!this.target)return;
  if(this.state==='connecting'){
   if(detail.laneId)this.target.laneId=detail.laneId;
   if(detail.countInAtMs&&detail.countInAtMs!==this.countInAt){this.countInAt=detail.countInAtMs;this.dispatchEvent(new CustomEvent('state',{detail:{state:'counting-in',countInBeats:detail.countInBeats}}));}
  }else if(this.state==='recording'&&detail.phase!=='recording')this.dispatchEvent(new CustomEvent('host-ended'));
 }
 async start({laneId,startSec,countInBeats}={}){
  const generation=++this.generation,takeId=`host-${Date.now()}-${generation}`;this.target={takeId,laneId:laneId||null,startSec};this.countInAt=0;
  // The host call stays inside the click: the microphone needs it.
  const starting=this.api.start({source:this.input.mode==='instrument'?'guitar':'microphone',laneId,startSec,countInBeats,micDeviceId:this.input.deviceId||''});this.set('connecting');
  try{
   const live=await starting;if(generation!==this.generation)throw cancelled();
   Object.assign(this.target,{laneId:live.laneId||laneId||null,startSec:live.startSec,countIn:live.countInBeats?{beats:live.countInBeats}:null});
   this.dispatchEvent(new CustomEvent('timing',{detail:{phase:'start',takeId,songStartSec:live.startSec}}));
   this.set('recording');return{...this.target,mode:this.mode};
  }catch(error){if(generation===this.generation){this.target=null;this.set(error?.name==='AbortError'?'idle':'error',{message:error?.message});}throw error;}
 }
 async cancel(){this.generation++;this.target=null;const done=this.api.stop();this.set('idle');await done;}
 async stop(){
  const target=this.target;if(!target)throw new Error('No take is being recorded.');
  this.set('stopping');
  try{
   const saved=await this.api.stop(),done=saved?.status==='saved';
   const take={...target,clipId:done?saved.trackId:null,laneId:saved?.laneId||target.laneId,startSec:done?saved.startSec:target.startSec,durationSec:saved?.durationSec,projectId:saved?.projectId||null,mode:this.mode,saving:!done};
   this.target=null;this.set('stopped',{clipId:take.clipId,laneId:take.laneId});return take;
  }catch(error){this.target=null;this.set('error',{message:error?.message});throw error;}
 }
 inputLevel(){return Promise.resolve(this.api.level());}
 captureSecAtSong(){return null;}
}

/** request(options) → {laneId, startSec, countInBeats}: the view's own record settings. */
export function installHostRecording(engine,{host,mode,request=options=>({laneId:options.laneId}),onHostEnded=()=>{}}={}){
 const api=host?.capabilities?.hostRecording===true?host.recording:null;if(!api)return false;
 // FL loop recording (one take per pass) has no counterpart there: such a take uses the view's own recorder.
 const own=engine.recorder,ownStart=engine.startRecording,ownCancel=engine.cancelRecording,ownStop=engine.stopRecording,looping=()=>engine.recorder===own;
 const recorder=new HostRecorder(api,{on:(name,fn)=>host.on(name,fn),mode});engine.recorder=recorder;
 recorder.addEventListener('state',event=>{if(event.detail.state==='idle')engine.recordingContext=null;});
 recorder.addEventListener('host-ended',()=>{if(engine.recordingContext?.state==='recording')onHostEnded();});
 const seconds=()=>{const value=Number(engine.session.positionAt?.()?.seconds);return Number.isFinite(value)&&value>=0?value:0;};
 engine.hostRecording=true;engine.prewarmRecording=()=>false;engine.dropRecordingPrewarm=()=>false;
 engine.startRecording=async(options={})=>{
  if(engine.recordingContext||['connecting','recording','stopping'].includes(recorder.state))throw new Error('A microphone take is already being captured or saved.');
  if(options.loopTakes){engine.recorder=own;try{return await ownStart.call(engine,options);}catch(error){engine.recorder=recorder;throw error;}}
  const rolling=!!engine.session.positionAt?.()?.playing,wanted=request(options)||{};
  // Over a rolling song the take punches in where the song is.
  const startSec=rolling?undefined:Number.isFinite(wanted.startSec)?wanted.startSec:seconds();
  const context={projectId:engine.projectId,contextTrackId:engine.session.trackId,state:'starting',laneId:wanted.laneId||null,bpm:Number(engine.project?.bpm)||120,songStartSec:startSec??seconds()};
  engine.recordingContext=context;
  try{
   const live=await recorder.start({laneId:wanted.laneId,startSec,countInBeats:rolling?0:wanted.countInBeats||0});
   if(engine.recordingContext!==context)throw cancelled();
   Object.assign(context,{state:'recording',laneId:live.laneId,songStartSec:live.startSec});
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
 const clipOf=id=>(engine.session.rawProject?.clips||[]).find(clip=>String(clip.id)===String(id))||null;
 engine.stopRecording=options=>{
  if(looping())return ownStop.call(engine,options).finally(()=>{engine.recorder=recorder;});
  const context=engine.recordingContext;if(!context)return Promise.reject(new Error('No take is being recorded.'));
  if(context.stopPromise)return context.stopPromise;
  context.state='stopping';
  return context.stopPromise=(async()=>{
   try{
    const take=await recorder.stop(),current=()=>engine.projectId===context.projectId;
    engine.lastTake={...take,persisted:true};
    // Freestyle has the take: the next one can start while this view reads it back.
    if(engine.recordingContext===context)engine.recordingContext=null;
    if(take.clipId)try{engine.onTakePlaced?.({...take,saved:true,projectId:context.projectId});}catch{}
    for(let tries=0;current()&&tries<6;tries++){await engine.session.refresh().catch(()=>{});if(!take.clipId||clipOf(take.clipId))break;await new Promise(done=>setTimeout(done,500));}
    return{persisted:true,savePending:take.saving,saving:take.saving,native:true,finalized:take.clipId?{clipId:take.clipId}:null,take,clipId:take.clipId,laneId:take.laneId,canonicalClip:clipOf(take.clipId),projectId:context.projectId,currentProject:current()};
   }finally{if(engine.recordingContext===context)engine.recordingContext=null;}
  })();
 };
 return true;
}
