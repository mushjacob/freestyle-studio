/** Microphone recording, the way a waveform editor does it.
 *
 * Record (R) records on the selected / focused audio track: at the cursor, or at the end of its audio when the cursor
 * is before that. Record New Track (⇧R) makes a new track and records at the cursor. A take clip appears at once on the record track and grows while recording,
 * drawn from the captured input level; when the take stops it stays in place ("Saving…") until Freestyle's saved
 * clip replaces it. The Recording meter follows the same level.
 *
 * Audio goes microphone -> Freestyle (WebRTC uplink); the engine records and saves the take. The level shown here is
 * the browser's own input-level statistic for that uplink track. Nothing is analysed, mixed or played locally.
 */
import {meterLevelPercent} from './audacity-meter-view.js';
import {onScreen,turnsDone} from './audacity-turns.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const LEVEL_HZ=20;

/** Where Record puts the take: at the cursor, on the chosen audio track never before the end of its audio, or a new track at the cursor. `landing`: takes that were just recorded
 * ({laneId,endSec}) and whose clips are not in the project yet; the next one begins behind them. `own`: the track the last take made for itself while no audio track
 * was chosen; the next one goes on there, also while that track is not in the project yet,
 * Freestyle takes nothing on a muted track (`mutedTracks`: their numbers): one is used only when it was selected, not because it has the focus. */
export function planRecordTarget({tracks=[],focusedTrack=null,selectedTracks=new Set(),cursorSec=0,seconds=value=>value,newTrack=false,landing=[],own=null,mutedTracks=[]}={}){
 const audio=track=>!!track?.laneId&&!(track.clips||[]).some(clip=>clip.patternId)&&!['instrument','pattern','midi'].includes(String(track.channel?.type||''));
 const open=track=>audio(track)&&!track.channel?.mute&&!mutedTracks.includes(track.index),made=own?tracks.find(track=>track.laneId===own):null;if(made&&!open(made))own=null;
 if(newTrack)return {newTrack:true,startSec:Math.max(0,Number(cursorSec)||0)};
 const chosen=tracks.find(track=>selectedTracks.has?.(track.index)&&audio(track))??tracks.find(track=>track.index===focusedTrack&&open(track))??(own?made:null)??null;
 if(!chosen){const coming=own?landing.filter(take=>take.laneId===own):[],startSec=coming.reduce((max,take)=>Math.max(max,take.endSec),Math.max(0,Number(cursorSec)||0));return coming.length?{newTrack:false,laneId:own,trackIndex:null,startSec}:{newTrack:true,startSec};}
 const end=(chosen.clips||[]).reduce((max,clip)=>Math.max(max,seconds(clip.start+clip.length)),Math.max(0,Number(cursorSec)||0));
 return {newTrack:false,laneId:chosen.laneId,trackIndex:chosen.index,startSec:landing.reduce((max,take)=>take.laneId===chosen.laneId?Math.max(max,take.endSec):max,end)};
}
/** One column per pixel from level samples taken every 1/rate s: [x, level] with level the maximum inside the pixel. */
export function levelColumns(levels,{rate=LEVEL_HZ,fromSec=0,toSec,pixelsPerSecond,maxColumns=4096}={}){
 const end=Math.min(toSec??levels.length/rate,levels.length/rate),width=Math.max(0,(end-fromSec)*pixelsPerSecond),count=Math.min(maxColumns,Math.ceil(width)),columns=[];
 for(let x=0;x<count;x++){
  const a=fromSec+x/pixelsPerSecond,b=fromSec+(x+1)/pixelsPerSecond,first=Math.max(0,Math.floor(a*rate)),last=Math.min(levels.length-1,Math.max(first,Math.ceil(b*rate)-1));let level=0;
  for(let index=first;index<=last;index++)if(levels[index]>level)level=levels[index];
  columns.push([x,level]);
 }
 return columns;
}

/** So long a press of Record waits for the last take. A microphone that opens much later would surprise. */
export const NEXT_TAKE_MS=15000;
export class AudacityRecordingView{
 constructor(workspace,{createTrack=null,onError=()=>{},onTakeFailed=null,microphoneReady=null,now=()=>performance.now(),raf=callback=>requestAnimationFrame(callback),cancelRaf=id=>cancelAnimationFrame(id),later=(fn,ms)=>setTimeout(fn,ms)}={}){
  Object.assign(this,{later,w:workspace,createTrack,onError,onTakeFailed,microphoneReady,now,raf,cancelRaf});this.take=null;this.timings={};this.listeners=[];
  /** Takes that are being saved while the next one is already wanted: they stay drawn until their clips are there. */
  this.earlier=new Set();/** Record was pressed while a take was being saved: the next one starts as soon as it can. */this.next=null;/** Goes up with every Stop: a press from before it starts nothing any more. */this.stops=0;/** The track the last take made for itself, and the one that had the focus then. */this.own=null;
 }
 get engine(){return this.w.engine;}
 get recorder(){return this.engine.recorder;}
 get active(){return !!this.next||!!this.take&&this.take.phase!=='saving';}
 attach(){
  const recorder=this.recorder;if(!recorder?.addEventListener||this.attached===recorder)return this;this.detach();this.attached=recorder;
  const on=(type,fn)=>{recorder.addEventListener(type,fn);this.listeners.push(()=>recorder.removeEventListener(type,fn));};
  on('level',event=>this.level(event.detail));
  on('state',event=>this.state(event.detail));
  return this;
 }
 detach(){for(const off of this.listeners.splice(0))off();this.attached=null;}
 destroy(){this.detach();this.stopLoop();this.next=null;for(const take of this.earlier)this.erase(take);this.earlier.clear();this.clear();}
 status(text){this.engine.onStatus?.(text);}
 button(){return this.w.header?.querySelector('#au-record');}
 mark(){const button=this.button(),phase=this.next?'arming':this.take?.phase;if(button){button.classList.toggle('active',phase==='arming'||phase==='recording');button.classList.toggle('au-record-arming',phase==='arming');button.setAttribute('aria-pressed',String(phase==='arming'||phase==='recording'));}}
 /** Record button / R / ⇧R. `end`: Stop, which ends a take and never begins one. */
 async toggle({newTrack=false,end=false}={}){
  const take=this.take;if(end)this.stops++;const {stops}=this;
  if(this.next){this.next=null;this.mark();this.status('Recording cancelled.');return null;}
  if(take?.phase==='recording')return this.stop();
  if(take?.phase==='arming')return this.cancel();
  if(end)return null;
  // Freestyle takes one take at a time: the next one starts as soon as it has the last. That one stays drawn beside it.
  const ready=take?.saved?null:this.engine.recordingReady?.();
  if(ready||take?.phase==='saving'&&!take.saved){
   const next=this.next={},{projectId}=this.engine;this.mark();this.status('Recording starts as soon as the last take is saved…');
   let timer;const saved=await Promise.race([Promise.resolve(ready??take.ended).then(()=>true),new Promise(resolve=>{timer=this.later(()=>resolve(false),NEXT_TAKE_MS);})]);clearTimeout(timer);
   if(this.next!==next)return null;this.next=null;this.mark();if(this.engine.projectId!==projectId||take?.failed)return null;
   if(!saved){this.onError(new Error('The last take is still being saved. Press Record again in a moment.'));return null;}
  }
  if(this.take?.phase==='saving'){this.earlier.add(this.take);this.leave();}
  if(this.microphoneReady&&!await this.microphoneReady(()=>this.toggle({newTrack})))return null;if(this.take||this.next||this.stops!==stops)return null;
  return this.start({newTrack});
 }
 /** Whether Stop has something to end here. */
 get ending(){return !!this.next||this.take?.phase==='arming'||this.take?.phase==='recording';}
 /** Where the takes that are not in the project yet end. Freestyle's own answer to Stop is exact; until then the time it was heard. */
 landing(){
  const {lastTake,projectId}=this.engine,last=lastTake?.projectId&&lastTake.projectId!==projectId?null:lastTake;
  return[...this.earlier].filter(take=>!take.seen&&take.projectId===projectId).map(take=>{
   // A take on a new track: Freestyle names that track only in its answer to Stop.
   const own=last?.laneId&&(!take.laneId||String(last.laneId)===String(take.laneId))&&Math.abs((last.startSec??0)-take.startSec)<.5;if(own&&!take.laneId){take.laneId=last.laneId;this.made(take);}
   return{laneId:take.laneId,endSec:own&&Number.isFinite(last.durationSec)?last.startSec+last.durationSec:take.startSec+take.duration};}).filter(take=>take.laneId);
 }
 /** Keeps the track a take made for itself, once its id is known. */
 made(take){if(take.fresh&&take.laneId)this.own={laneId:take.laneId,focus:take.fresh.focus,projectId:take.projectId};}
 async start({newTrack=false}={}){
  const w=this.w,engine=this.engine;if(!engine.ready)throw new Error('Open a Freestyle project before recording.');
  this.attach();const clicked=this.now(),focus=w.tracks.find(track=>track.index===w.focusedTrack)?.laneId??null,landing=this.landing();
  const plan=planRecordTarget({tracks:w.tracks,focusedTrack:w.focusedTrack,selectedTracks:w.selectedTracks,cursorSec:w.selection?.start,seconds:value=>w.seconds(value),newTrack,landing,mutedTracks:onScreen(w,()=>w.getProject?.()?.mutedTracks)||[],own:this.own?.projectId===engine.projectId&&this.own.focus===focus?this.own.laneId:null});
  const take=this.take={phase:'arming',projectId:engine.projectId,laneId:plan.laneId??null,startSec:plan.startSec,levels:[],clicked,duration:0,name:'Recording'};
  this.mark();this.status('Starting the microphone…');this.sync();
  try{
   if(engine.playing)await engine.stop();
   // A track that was only just added: the take starts on it as soon as Freestyle has made it.
   if(String(take.laneId).startsWith('pending-')){
    await turnsDone(w);if(this.take!==take)return null;
    take.laneId=w.savedLane(take.laneId);if(String(take.laneId).startsWith('pending-'))throw new Error('The new track was not added, so there is nothing to record on.');this.sync();
   }
   // Freestyle's own recorder adds the track itself, inside the click the microphone needs.
   if(plan.newTrack&&!engine.hostRecording){
    if(!this.createTrack)throw new Error('Add an audio track before recording.');
    this.status('Adding a track for the recording…');const created=await this.createTrack();if(this.take!==take)return null;
    take.laneId=created?.laneId||created;if(!take.laneId)throw new Error('Freestyle did not confirm the new recording track.');w.render?.();this.sync();
   }
   const result=await engine.startRecording({laneId:take.laneId,startSec:take.startSec});
   if(this.take!==take){if(result)try{this.recorder.cancel();}catch{}return null;}
   if(!result){this.clear();return null;}
   if(!take.laneId&&result.laneId)take.laneId=result.laneId;take.fresh=plan.newTrack?{focus}:null;this.made(take);
   take.phase='recording';take.startedAt=this.now();take.mode=result.mode;take.levels.length=0;this.timings.armMs=Math.round(take.startedAt-clicked);
   take.startedTransport=result.startedTransport===true;
   this.mark();this.status(result.mode==='capture-upload'?'Recording (the take is uploaded when you stop).':'Recording…');this.startLoop();this.sync();
   // Recording from Stop rolls Freestyle's transport from the take's start: the playhead and the other tracks run with it.
   if(take.startedTransport)this.w.tick?.();
   return result;
  }catch(error){if(this.take===take)this.clear();if(error?.name!=='AbortError')throw error;return null;}
 }
 cancel(){const take=this.take;if(!take)return;try{this.recorder.cancel();}catch{}this.clear();this.status('Recording cancelled.');}
 async stop(){
  const take=this.take,engine=this.engine;if(!take||take.phase!=='recording')return null;
  take.duration=(this.now()-take.startedAt)/1000;take.phase='saving';this.stopLoop();this.mark();this.meter(0);this.paint();this.status('Saving the recorded take in Freestyle…');
  const stopped=this.now();
  try{
   const stopping=engine.stopRecording();take.ended=Promise.resolve(stopping).then(()=>{},()=>{take.failed=true;/* its audio is offered first */if(this.next){this.next=null;this.mark();}});const result=await stopping;this.timings.placedMs=Math.round(this.now()-stopped);
   // Placed: the clip is on its track and already plays; Freestyle finishes scanning and storing it in the background.
   const confirming=!!result?.placed&&!result?.persisted&&typeof result?.confirmed?.then==='function';
   this.status(result?.placementPending?'Take uploaded to Freestyle; its timeline placement is waiting for engine sync.':confirming?'Take is on the track. Freestyle is finishing the save…':'Recording saved.');
   take.saved=true;take.clipId=result?.clipId?String(result.clipId):null;if(!take.laneId&&result?.laneId)take.laneId=result.laneId;this.made(take);this.w.render?.();await this.settle(take,result?.clipId);this.timings.saveMs=Math.round(this.now()-stopped);
   if(confirming)this.confirm(result,stopped);
   return result;
  }catch(error){this.onTakeFailed?.(error,engine.lastTake);throw error;}
  finally{if(this.take===take)this.clear();if(this.earlier.delete(take))this.erase(take);this.w.render?.();}
 }
 /** Background confirmation of a placed take: saved:true, or a final refusal (the clip is then removed in Freestyle). */
 confirm(result,stopped=this.now()){
  const engine=this.engine;
  const done=this.confirming=result.confirmed.then(()=>{this.timings.confirmedMs=Math.round(this.now()-stopped);if(!this.take)this.status('Recording saved.');return true;},error=>{
   if(error?.name==='AbortError')return false;
   if(error?.code==='recording_take_pending'){this.status(error.message);return false;}
   // Freestyle refused the take after it was placed: the clip is gone from the project; offer the captured audio.
   this.w.render?.();this.onTakeFailed?.(error,engine.lastTake);this.onError(error);return false;
  }).finally(()=>{if(this.confirming===done)this.confirming=null;});
  return done;
 }
 /** The take stays drawn until the saved clip has its own waveform on screen (bounded), so nothing flashes empty. */
 async settle(take,clipId,{timeoutMs=10000,stepMs=150}={}){
  if(!clipId)return;const started=this.now();
  while((this.take===take||this.earlier.has(take))&&this.now()-started<timeoutMs){
   const element=[...this.w.root.querySelectorAll('.au-clip:not(.au-recording-clip)')].find(node=>node.dataset.clip===String(clipId));
   if(element?.querySelector('.au-source-waveform'))return;
   await new Promise(resolve=>setTimeout(resolve,stepMs));
  }
 }
 clear(){const take=this.take;this.leave();if(take)this.erase(take);}
 /** The take is no longer the current one; what is drawn of it stays. */
 leave(){this.take=null;this.stopLoop();this.mark();this.meter(0);}
 erase(take){take.element?.remove();take.element=null;}
 state(detail){
  if(detail?.state==='stopped'&&this.take?.phase==='saving')this.take.saved=true;
  // The uplink dropped or the engine refused: never leave a phantom take on screen.
  if(detail?.state==='error'&&this.take&&this.take.phase!=='saving'){this.clear();}
 }
 level(detail){
  const level=Number(detail?.level)||0;this.meter(level);const take=this.take;if(!take||take.phase!=='recording'||!detail?.recording)return;
  const index=Math.floor(((this.now()-take.startedAt)/1000)*LEVEL_HZ);
  // One slot per 1/20 s; a late sample fills the gap with the previous value so the take has no holes.
  while(take.levels.length<index)take.levels.push(take.levels.length?take.levels[take.levels.length-1]:level);
  if(index<take.levels.length)take.levels[index]=Math.max(take.levels[index],level);else take.levels.push(level);
 }
 meter(level){const fill=this.w.header?.querySelector('#au-input-meter');if(!fill)return;let percent=0;try{percent=level>0?meterLevelPercent(level,this.w.displayPreferences?.get?.()?.meterRange??60):0;}catch{}fill.style.width=percent+'%';}
 startLoop(){this.stopLoop();const frame=()=>{this.frame=null;const take=this.take;if(!take||take.phase!=='recording')return;take.duration=(this.now()-take.startedAt)/1000;this.follow();this.paint();this.frame=this.raf(frame);};this.frame=this.raf(frame);}
 stopLoop(){if(this.frame!=null){this.cancelRaf(this.frame);this.frame=null;}}
 /** Keep the record head on screen, as the timeline scrolls while recording. */
 follow(){const w=this.w,take=this.take,head=take.startSec+take.duration,width=w.viewWidth(),right=w.leftSec+width/w.scale;if(head>right-12/w.scale||head<w.leftSec)w.setLeftSec(Math.max(0,head-width/w.scale*.75));w.timeToolbar?.updatePosition?.(head);}
 lane(id=this.take?.laneId){const w=this.w,track=(w.tracks||[]).find(item=>item.laneId===id);return track?w.root.querySelector(`.au-lane[data-track="${track.index}"]`):null;}
 /** Called after every workspace render: the take element is re-attached to its lane. */
 sync(){const takes=[...this.earlier,this.take].filter(Boolean);for(const node of this.w.root?.querySelectorAll('.au-recording-clip')||[])if(!takes.some(take=>take.element===node))node.remove();for(const take of takes)this.paint(take);}
 /** The saved clip of this take as it is on screen: the drawn waveform goes where it goes. Undefined when it is gone again. */
 savedClip(id){const w=this.w;return onScreen(w,()=>(w.getProject().audioClips||[]).find(row=>String(row.cloudId||row.id)===id));}
 paint(take=this.take){
  const w=this.w;if(!take||!w.root)return;const clip=take.clipId?this.savedClip(take.clipId):null,lane=clip?this.lane(clip.laneId):this.lane(take.laneId);
  let element=take.element;
  if(clip)take.seen=true;if(!lane||!clip&&take.seen){this.erase(take);return;}
  if(!element||element.parentElement!==lane){element?.remove();element=take.element=lane.ownerDocument.createElement('div');element.className='au-clip au-recording-clip';element.setAttribute('role','status');element.innerHTML='<div class="au-clip-head"><span></span></div><div class="au-clip-body"></div>';lane.append(element);}
  const width=w.viewWidth(),viewEnd=w.leftSec+width/w.scale,start=clip?w.seconds(clip.start):take.startSec,from=clip?w.seconds(clip.offset||0):0,end=start+Math.max(clip?w.seconds(clip.length):take.duration,0),left=Math.max(start,w.leftSec),right=Math.min(end,viewEnd),pixels=Math.max(2,(right-left)*w.scale);
  element.dataset.phase=take.phase;element.hidden=right<left&&take.phase!=='arming';
  element.style.left=w.timeToX(left)+'px';element.style.width=pixels+'px';
  element.querySelector('.au-clip-head span').textContent=take.phase==='arming'?'Starting…':take.phase==='saving'?'Saving take…':'Recording';
  const body=element.querySelector('.au-clip-body'),height=Math.max(8,body.clientHeight||Math.max(8,(lane.clientHeight||150)-22)),middle=height/2,columns=levelColumns(take.levels,{fromSec:from+Math.max(0,left-start),toSec:from+Math.max(0,right-start),pixelsPerSecond:w.scale});
  let path='';for(const [x,level] of columns){const half=Math.max(.5,Math.min(1,level)*middle*.92);path+=`M${x+.5} ${(middle-half).toFixed(1)}V${(middle+half).toFixed(1)}`;}
  body.innerHTML=`<svg class="au-recording-wave" viewBox="0 0 ${Math.max(1,Math.ceil(pixels))} ${height}" width="${Math.max(1,Math.ceil(pixels))}" height="${height}" preserveAspectRatio="none" aria-label="${esc(take.phase==='saving'?'Recorded take being saved':'Recording input level')}"><path d="${path}"/></svg>`;
 }
}
