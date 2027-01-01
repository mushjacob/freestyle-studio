/** Live playing: keys pressed in the browser (screen keys, computer keyboard, a MIDI keyboard) sound on the cloud instrument.
 *
 * Every pressed key is played, once, in the order the keys were pressed:
 * - The open control channel (`mozart-control`) takes a note at once, inside the key event. This is the normal way.
 * - While that channel is away (project just opened, connection replaced, network change) the notes wait in one queue and
 *   the connection is opened right away; they are played when it is there, also those that were let go meanwhile.
 * - If it is not there after WAIT_MS, or cannot be used, the queue goes over HTTP (`execute_pro_action` send_midi), still in order.
 * Nothing about the project's editing state (a save, a reload, another selected pattern, a Stop on its way) holds a note back.
 *
 * Notes are addressed by the instrument's durable lane_id. A note belongs to the engine, not to the connection: its note-off
 * may go over another connection or over HTTP, so no voice is left hanging. Each note logs `piano-audition` (route, times).
 */
import {clientLog} from './client-diagnostics.js';
import {freestyleHost} from './freestyle-host-transport.js';
export const AUDITION_ACK_WAIT_MS=1500,AUDITION_SIGNAL_WINDOW_MS=1500,AUDITION_SIGNAL_THRESHOLD=.001;
/** How long notes wait for the control channel before they go over HTTP (a new connection takes about 0.6 s, an HTTP note about 0.4 s). */
export const WAIT_MS=1200;
/** Notes that waited are played for as long as they were held, at most this long, so that the newer ones are not late. */
export const LATE_NOTE_MS=140;
/** A key pressed and let go this long before it could be played belongs to the past: it is left out. */
export const STALE_MS=2500;
/** Without HTTP notes (an older Freestyle) the queue waits this long for the channel. */
const GIVE_UP_MS=6000,RETRY_MS=3000,HOT_MS=20000,PREVIEW_MS=250,LOOK_MS=15;
/** A note-off that may not have arrived goes again after these waits. */
export const OFF_AGAIN_MS=[400,1500,4000];
const clone=value=>structuredClone(value),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const validId=value=>typeof value==='string'&&value.length>0&&value.length<=64;
const abort=message=>Object.assign(new Error(message),{name:'AbortError',code:'audition_scope_changed'});

export class CloudInstrumentAudition{
 constructor({engine,heldNotes=engine?.heldNotes,setTimeout:later=(fn,ms)=>globalThis.setTimeout(fn,ms),clearTimeout:cancel=id=>globalThis.clearTimeout(id),now=()=>globalThis.performance?.now?.()??Date.now(),connectionTimeoutMs=5000}={}){
  if(!engine?.monitor||!engine.session||!(heldNotes instanceof Map))throw new Error('Instrument audition needs a cloud engine and held-note map.');
  Object.assign(this,{engine,heldNotes,later,cancel,now,connectionTimeoutMs});this.connection=null;this.queue=[];this.pumping=false;this.overHttp=false;this.lastOpen=-Infinity;this.lastNoteAt=-Infinity;
  const m=engine.monitor;if(typeof m.addEventListener!=='function')return;
  m.addEventListener('state',()=>{try{this.keepOpen();}catch(error){this.report(error);}});
  m.addEventListener('control',event=>{try{this.acknowledge(event.detail);}catch{}});
  m.addEventListener('meters',event=>{try{this.meterFrame(event.detail);}catch{}});
 }
 report(error){this.engine.onStatus?.(error.message);}

 /* ---- which instrument ---- */
 /** The exact project state, for sounds that depend on it (sample auditions). Live notes only need project and lane. */
 scope(){const e=this.engine,s=e.session,scope={projectId:e.projectId,trackId:s.trackId,loadVersion:e.loadVersion||0,contextVersion:s.contextVersion||0};if(!e.ready||e.loading||s.closed||s.projectId!==scope.projectId||!validId(scope.projectId)||!validId(scope.trackId))throw abort('Load a ready Freestyle project before auditioning its instruments.');return scope;}
 current(scope){try{return same(scope,this.scope());}catch{return false;}}
 binding(channel){const e=this.engine,candidates=(e.project?.channels||[]).filter(c=>c.id===channel?.id);if(candidates.length!==1)throw abort('The selected cloud instrument changed. Select its current channel before auditioning.');const c=candidates[0],raw=c.cloudSource||c.cloudRaw||{},laneId=c.laneId||raw.laneId;if(!validId(laneId)||c.type!=='instrument'&&!c.instrumentType&&raw.kind!=='plugin')throw new Error('Freestyle has not supplied this instrument’s durable lane identity.');const expectedRaw=channel?.cloudSource||channel?.cloudRaw||{},expectedLane=channel?.laneId||expectedRaw.laneId;if(expectedLane&&expectedLane!==laneId||channel?.patternId!=null&&channel.patternId!==c.patternId||channel?.sourceId!=null&&channel.sourceId!==c.sourceId||channel?.instrumentType!=null&&channel.instrumentType!==c.instrumentType)throw abort('The requested instrument source binding changed. Select its current channel.');const lane=e.project?.cloud?.rawProject?.lanes?.find(lane=>lane.id===laneId),slot=lane?.pluginChain?.filter(plugin=>plugin.position===0),instance=slot?.length===1&&typeof slot[0].pluginKey==='string'?slot[0].pluginKey:null;return{id:c.id,laneId,patternSource:!!c.patternSource,patternId:c.patternId??null,sourceId:c.sourceId??raw.id??null,instrumentType:c.instrumentType??raw.instrumentType??null,instance};}
 /** The lane a key plays on. A track shown before Freestyle's next answer lists it keeps the lane it came with. */
 lane(channel){
  try{return this.binding(channel).laneId;}catch(error){
   const own=channel?.laneId||channel?.cloudSource?.laneId||channel?.cloudRaw?.laneId,lanes=this.engine.project?.cloud?.rawProject?.lanes;
   if(error.code==='audition_scope_changed'&&validId(own)&&lanes?.some(lane=>lane.id===own))return own;throw error;
  }
 }
 projectId(){
  const e=this.engine,s=e.session,id=e.projectId,shown=e.project?.cloud?.projectId??null;
  if(!validId(id)||s.closed||s.projectId!==id||shown&&shown!==id||!e.ready&&!e.project)throw abort('Load a ready Freestyle project before auditioning its instruments.');return id;
 }

 /* ---- the connection ---- */
 open(projectId){const m=this.engine.monitor;return m.projectId===projectId&&m.peer?.connectionState==='connected'&&m.control?.readyState==='open';}
 /** Freestyle may allow listening only on this connection; then notes go over HTTP. */
 refused(){const grant=this.engine.monitor.controlGrant?.();return grant==='read'||grant==='expired';}
 usable(projectId){return this.open(projectId)&&!this.refused();}
 wire(scope){const m=this.engine.monitor;return m.trackId===scope.trackId&&this.open(scope.projectId);}
 /** Opens the connection for the notes that wait. One attempt at a time. */
 reach(){
  const at=this.now();if(this.connection||at-this.lastOpen<RETRY_MS)return;let scope;try{scope=this.scope();}catch{return;}
  this.lastOpen=at;this.connect(scope).then(()=>{this.lastOpen=-Infinity;this.wake?.();},error=>{if(error?.name==='AbortError')this.lastOpen=at-RETRY_MS+300;else{this.overHttp=true;this.failure=error;}this.wake?.();});
 }
 /** Lost while somebody plays: opened again now, not with the next key. */
 keepOpen(){
  const m=this.engine.monitor;if(this.usable(this.engine.projectId)){this.overHttp=false;this.wake?.();return;}
  if(this.now()-this.lastNoteAt<HOT_MS&&['disconnected','failed','closed'].includes(m.peer?.connectionState)&&m.state!=='connecting')this.reach();
 }
 /** Somebody is about to play (keyboard opened, pointer over the keys): connection open, engine ready. */
 warm(){const at=this.now();if(at-(this.warmedAt??-Infinity)<1000)return;this.warmedAt=at;this.quickSound();try{if(!this.usable(this.projectId()))return void this.reach();const m=this.engine.monitor;m.sendControl?.({type:'live_hold',project_id:m.projectId});this.hear();this.holdLive();}catch{}}
 /** Freestyle plays the sound itself: it keeps its receive delay short while somebody plays, if it offers that. */
 quickSound(){try{const host=freestyleHost();if(host?.capabilities?.liveInput===true)host.liveInput?.playing?.();}catch{}}
 waitForControl(scope){const m=this.engine.monitor;if(this.wire(scope))return Promise.resolve();if(!this.current(scope)||m.projectId!==scope.projectId||m.trackId!==scope.trackId||m.peer?.connectionState!=='connected')return Promise.reject(abort('The audio monitor opened in a different project or take context.'));const channel=m.control,generation=m.generation,peer=m.peer;if(channel?.readyState!=='connecting'||!channel.addEventListener)return Promise.reject(new Error('The cloud instrument control channel did not open.'));
  return new Promise((resolve,reject)=>{let timer;const finish=error=>{this.cancel(timer);for(const type of ['open','close','error'])channel.removeEventListener(type,handlers[type]);error?reject(error):resolve();},handlers={open:()=>{if(!this.current(scope)||m.control!==channel||m.peer!==peer||m.generation!==generation||!this.wire(scope))finish(abort('The audio monitor changed before instrument controls opened.'));else finish();},close:()=>finish(new Error('The instrument control channel closed before auditioning.')),error:()=>finish(new Error('The instrument control channel could not open.'))};for(const type of Object.keys(handlers))channel.addEventListener(type,handlers[type]);timer=this.later(()=>finish(new Error('The instrument control channel did not open in time.')),this.connectionTimeoutMs);});
 }
 waitForSharedConnection(scope){const m=this.engine.monitor,generation=m.generation;return new Promise((resolve,reject)=>{let timer,done=false;const finish=error=>{if(done)return;done=true;this.cancel(timer);for(const type of ['state','connected','error'])m.removeEventListener(type,check);error?reject(error):resolve();},check=()=>{if(!this.current(scope)||m.generation!==generation||m.projectId!==scope.projectId||m.trackId!==scope.trackId)return finish(abort('The shared monitor connection changed before auditioning.'));if(m.peer?.connectionState==='connected')return finish();if(['error','disconnected','idle'].includes(m.state))finish(new Error('The shared cloud audio monitor did not connect.'));};for(const type of ['state','connected','error'])m.addEventListener(type,check);timer=this.later(()=>finish(new Error('The shared cloud audio monitor did not connect in time.')),this.connectionTimeoutMs);check();});}
 connect(scope){if(this.wire(scope))return Promise.resolve();if(this.connection&&same(this.connection.scope,scope))return this.connection.promise;const m=this.engine.monitor;let resolve,reject;const attempt={scope:clone(scope),promise:new Promise((yes,no)=>{resolve=yes;reject=no;})};this.connection=attempt;
  const complete=async result=>{if(result===false)throw abort('The cloud audio monitor connection was superseded.');if(!this.current(scope))throw abort('The cloud project changed while instrument monitoring connected.');await this.waitForControl(scope);if(!this.current(scope)||!this.wire(scope))throw abort('The instrument monitor binding changed before auditioning.');};
  try{const existing=m.state==='connecting'&&m.projectId===scope.projectId&&m.trackId===scope.trackId&&typeof m.addEventListener==='function',opening=typeof this.engine.ensureMonitorReady==='function'?this.engine.ensureMonitorReady({retry:true}):existing?this.waitForSharedConnection(scope):m.start(scope.projectId,scope.trackId);Promise.resolve(opening).then(complete).then(resolve,reject).finally(()=>{if(this.connection===attempt)this.connection=null;});}catch(error){if(this.connection===attempt)this.connection=null;reject(error);}return attempt.promise;
 }
 /** The page's sound output is on while somebody plays. After a Stop it opens when the engine has stopped, at the latest after
  * 250 ms: the note itself is never held back for it. */
 hear(){
  const e=this.engine,m=e.monitor,barrier=e.audioPauseBarrier,on=()=>{try{m.restoreAudibility?.();if(m.resume&&(m.state==='blocked'||m.audio?.paused!==false))Promise.resolve(m.resume()).catch(error=>this.report(error));}catch(error){this.report(error);}};
  if(!barrier||barrier.done)return on();if(this.hearing)return;
  this.hearing=true;let timer=null;const go=()=>{if(!this.hearing)return;this.hearing=false;this.cancel(timer);if(e.audioPauseBarrier&&e.audioPauseBarrier!==barrier&&!e.audioPauseBarrier.done)return this.hear();on();};
  timer=this.later(go,250);Promise.resolve(barrier.promise).then(go,go);
 }

 /* ---- the queue ---- */
 put(event){event.at=this.now();if(!this.queue.length&&!this.pumping&&this.usable(event.note.projectId)&&this.wireSend(event))return;this.queue.push(event);this.pump();}
 /** One event over the control channel, now. False: it could not be sent and stays in the queue. */
 wireSend({on,note}){
  const m=this.engine.monitor;if(on)this.hear();const started=this.now();let payload;
  try{payload=m.sendMidi({laneId:note.laneId,note:note.pitch,velocity:on?note.velocity:0,on,...on?{ack:true}:{}});}catch{return false;}
  this.overHttp=false;if(on){this.sent(note,'control');this.watchSignal(note,started);}this.trackAck(payload,{note,on,started});this.holdLive();return true;
 }
 sent(note,route){note.state='on';note.route=route;note.sentAt=this.now();note.late=note.sentAt-note.pressedAt>30;note.resolve(true);this.armPreview(note);}
 drop(event,error=null){const {note,on}=event;if(!on||note.state!=='waiting')return;note.state='gone';if(this.heldNotes.get(note.key)===note)this.heldNotes.delete(note.key);this.discardOwners(note);error?note.reject(error):note.resolve(false);}
 belongs({on,note}){const e=this.engine;return !e.session.closed&&(e.projectId===note.projectId||!on&&e.monitor.projectId===note.projectId);}
 async pump(){
  if(this.pumping)return;this.pumping=true;
  try{while(this.queue.length){
   const event=this.queue[0],{on,note}=event,age=this.now()-event.at;
   if(!this.belongs(event)||!on&&note.state!=='on'||on&&note.releasedAt&&age>STALE_MS){this.queue.shift();this.drop(event);continue;}
   if(this.usable(note.projectId)){
    // A late note is held as long as the key was, but shortly: the player is already further on.
    const rest=!on&&note.late&&note.route==='control'?note.sentAt+Math.min(LATE_NOTE_MS,note.releasedAt-note.pressedAt)-this.now():0;
    if(rest>0){await this.wait(Math.min(rest,LOOK_MS));continue;}
    if(this.wireSend(event)){this.queue.shift();continue;}
   }
   const http=this.httpAvailable();
   if(http&&(this.overHttp||this.open(note.projectId)||age>=WAIT_MS)){if(!this.open(note.projectId)){this.overHttp=true;this.reach();}await this.httpRun();continue;}
   if(!http&&this.overHttp){for(const waiting of this.queue.splice(0))this.drop(waiting,this.failure);this.overHttp=false;this.lastOpen=-Infinity;continue;}
   if(age>=GIVE_UP_MS){this.queue.shift();this.drop(event,new Error('The cloud instrument did not connect. Check the internet connection and play again.'));continue;}
   this.reach();await this.wait(LOOK_MS);
  }}finally{this.pumping=false;}
 }
 /** Until something about the connection changes, at the latest after `ms`. */
 wait(ms){return new Promise(resolve=>{const done=()=>{this.cancel(timer);if(this.wake===done)this.wake=null;resolve();},timer=this.later(done,ms);this.wake=done;});}
 httpAvailable(){const s=this.engine.session;return s?.rawState?.studioApi===true&&typeof s.call==='function';}
 /** The next events of one kind go together (a chord stays a chord); the ones after them wait for the answer, so the order holds. */
 async httpRun(){
  const first=this.queue[0],seen=new Set(),run=[];for(const event of this.queue){if(event.on!==first.on||event.note.projectId!==first.note.projectId||seen.has(event.note.key))break;seen.add(event.note.key);run.push(event);}
  this.queue.splice(0,run.length);await Promise.all(run.map(event=>this.httpSend(event)));
 }
 async httpSend(event){
  const {on,note}=event,{laneId}=note,started=this.now();if(!this.belongs(event)||!on&&note.state!=='on')return this.drop(event);if(on){this.hear();this.watchSignal(note,started);}
  let ok=false,error=null,result=null;
  try{result=await this.engine.session.call('execute_pro_action',{project_id:note.projectId,track_id:this.engine.session.trackId,action:'send_midi',arguments:{instrument_id:laneId,lane_id:laneId,note:note.pitch,velocity:on?note.velocity:0,action:on?'note_on':'note_off'}});
   const events=result?.response?.events??result?.events??result?.structuredContent?.response?.events;ok=Array.isArray(events)?events.length>0&&events.every(item=>item?.ok!==false):result?.ok!==false;}
  catch(caught){error=caught;}
  this.log({route:'rest',on,laneId,note:note.pitch,velocity:on?note.velocity:0,sentMs:0,ackMs:this.now()-started,acknowledged:ok&&!error,trackId:result?.response?.events?.[0]?.track_id??null,error:error?String(error.message||error).slice(0,160):null});
  if(!on){if(!ok||error)this.quiet(note,event.again);return;}
  if(ok&&!error)return this.sent(note,'rest');
  this.drop(event,error||new Error('Freestyle did not queue the instrument note.'));
  // The answer got lost, not the note: it may sound.
  if(error&&!(error.status>=400&&error.status<500))this.quiet(note);
 }
 /** A voice that may still sound though its key is up: its note-off goes again, over the way that is open by then. */
 quiet(note,again=OFF_AGAIN_MS){
  if(!again.length)return;
  this.later(()=>{
   const event={on:false,note,again:again.slice(1)};if(this.heldNotes.has(note.key)||!this.belongs(event))return;
   note.state='on';this.put(event);// in its turn: a key that is struck meanwhile comes after it
  },again[0]);
 }

 /* ---- keys ---- */
 key(laneId,pitch){return JSON.stringify([laneId,pitch]);}
 /** The voice of one key. A key that is already down on this instrument is shared, not struck again. */
 voice(channel,pitch,velocity){
  if(!Number.isInteger(pitch)||pitch<0||pitch>127||typeof velocity!=='number'||!Number.isFinite(velocity)||velocity<0||velocity>1)throw new Error('Audition needs a MIDI pitch and velocity between zero and one.');
  const projectId=this.projectId(),laneId=this.lane(channel),key=this.key(laneId,pitch),held=this.heldNotes.get(key);
  if(held&&held.projectId===projectId)return held;if(held)this.release(held);
  const note={key,projectId,laneId,pitch,velocity,owners:new Set(),legacy:null,state:'waiting',route:null,pressedAt:this.now(),releasedAt:0,sentAt:0,late:false};
  note.promise=new Promise((resolve,reject)=>Object.assign(note,{resolve,reject}));note.promise.catch(()=>{});this.heldNotes.set(key,note);this.lastNoteAt=note.pressedAt;this.put({on:true,note});this.quickSound();return note;
 }
 own(note,{preview=false,legacy=false}={}){const owner={cancelled:false,preview,timer:null,ready:note.promise};note.owners.add(owner);if(legacy)note.legacy=owner;this.armPreview(note);return owner;}
 armPreview(note){const owner=note.legacy;if(note.state!=='on'||!owner?.preview||owner.cancelled||owner.timer!=null)return;owner.timer=this.later(()=>{try{this.releaseOwner(note,owner);}catch(error){this.report(error);}},PREVIEW_MS);}
 /** One held key, released on its own: letting go of it never ends a key somebody else holds. `ready`: true when it was sent. */
 acquire(channel,pitch,velocity=.8){const note=this.voice(channel,pitch,velocity),owner=this.own(note);return Object.freeze({ready:owner.ready,release:()=>this.releaseOwner(note,owner)});}
 noteOn(channel,pitch,velocity=.8,{preview=false}={}){try{const note=this.voice(channel,pitch,velocity);if(note.legacy){const owner=note.legacy;if(!preview&&owner.preview){owner.preview=false;this.cancel(owner.timer);owner.timer=null;}return owner.ready;}return this.own(note,{preview,legacy:true}).ready;}catch(error){return Promise.reject(error);}}
 noteOff(channel,pitch){const laneId=channel?.laneId||channel?.cloudSource?.laneId||channel?.cloudRaw?.laneId;if(!validId(laneId))return false;const note=this.heldNotes.get(this.key(laneId,pitch));return note?this.releaseOwner(note,note.legacy):false;}
 releaseOwner(note,owner){if(!owner||owner.cancelled||!note.owners.has(owner))return false;owner.cancelled=true;this.cancel(owner.timer);owner.timer=null;note.owners.delete(owner);if(note.legacy===owner)note.legacy=null;if(!note.owners.size)this.release(note);return true;}
 discardOwners(note){for(const owner of note.owners){owner.cancelled=true;this.cancel(owner.timer);owner.timer=null;}note.owners.clear();note.legacy=null;}
 release(note){if(!note||this.heldNotes.get(note.key)!==note)return false;this.discardOwners(note);this.heldNotes.delete(note.key);note.releasedAt=this.now();this.put({on:false,note});return true;}
 /** Stop, another project, the window left: every key is up, and nothing that still waited is played. */
 releaseNotes(){
  const waiting=this.queue.splice(0),held=[...this.heldNotes.values()];this.heldNotes.clear();const lanes=new Map();
  for(const event of waiting)if(event.on)this.drop(event);const at=this.now(),sounding=new Set([...held,...waiting.filter(event=>!event.on).map(event=>event.note)]);
  for(const note of sounding){this.discardOwners(note);note.releasedAt||=at;if(note.state==='waiting'){note.promise.then(sent=>{if(sent)this.put({on:false,note});},()=>{});continue;}if(note.state!=='on')continue;const lane=lanes.get(note.laneId);if(lane)lane.push(note);else lanes.set(note.laneId,[note]);}
  for(const [laneId,notes]of lanes){
   try{if(this.usable(notes[0].projectId)&&this.engine.monitor.allNotesOff){this.engine.monitor.allNotesOff({laneId});continue;}}catch(error){this.report(error);}
   for(const note of notes)this.put({on:false,note});
  }
 }
 /** The engine stays quick while the keyboard is in use: live_hold every second until 20 s after the last note. */
 holdLive(){this.lastNoteAt=this.now();if(this.holdTimer!=null)return;const tick=()=>{this.holdTimer=null;const m=this.engine.monitor;if(this.now()-this.lastNoteAt>HOT_MS||!m?.projectId||m.control?.readyState!=='open')return;try{m.sendControl?.({type:'live_hold',project_id:m.projectId});}catch{}this.holdTimer=this.diagnosticTimer(tick,1000);};this.holdTimer=this.diagnosticTimer(tick,1000);}

 /* ---- diagnostics: never in the way of a note ---- */
 /** Ack-wait and live_hold timers are separate from the notes' own timing (and never keep a process alive). */
 diagnosticTimer(fn,ms){const id=globalThis.setTimeout(fn,ms);id?.unref?.();return id;}
 log(entry){try{clientLog('piano-audition',entry);}catch{}try{this.onAudition?.(entry);}catch{}}
 /** The engine acknowledges a note-on in engine_clock.midi_acks [{event_id, position_samples}]; a direct echo with the event_id counts,
  * too. No answer within AUDITION_ACK_WAIT_MS logs the note with ackMs null, never a made-up time. */
 trackAck(payload,{note,on,started}){
  const id=payload?.event_id,requested=payload?.ack===true,entry={route:'control',on,laneId:note.laneId,note:note.pitch,velocity:on?note.velocity:0,sentMs:Math.max(0,this.now()-started),waitedMs:on?Math.max(0,Math.round(started-note.pressedAt)):0,eventId:id??null,ackRequested:requested};
  if(!id||!requested){this.log({...entry,ackMs:null,acknowledged:false});return;}
  const seen=this.ackStats?{...this.ackStats}:null;
  (this.pendingAcks??=new Map()).set(id,{entry,started,timer:this.diagnosticTimer(()=>{if(this.pendingAcks.delete(id))this.log({...entry,ackMs:null,acknowledged:false,...this.ackEvidence(seen)});},AUDITION_ACK_WAIT_MS)});
 }
 /** Proof that it sounds: after a note-on, watch the auditioned lane's meter in the
  * engine's mixer_meters frames ([engine_id, lane_id, peak, live]) for AUDITION_SIGNAL_WINDOW_MS
  * and log one `lane-meter-signal` (source audition) with the peak and send → first-signal time. */
 watchSignal(note,started){
  const laneId=note?.laneId;if(!validId(laneId))return;const watches=this.signalWatches??=new Map();const previous=watches.get(laneId);if(previous)this.finishSignal(laneId);
  const watch={laneId,note:note.pitch,started,peak:0,frames:0,firstSignalMs:null,playing:!!this.engine.playing,timer:null};watch.timer=this.diagnosticTimer(()=>this.finishSignal(laneId),AUDITION_SIGNAL_WINDOW_MS);watches.set(laneId,watch);
 }
 meterFrame(frame){
  if(!this.signalWatches?.size||!Array.isArray(frame?.tracks))return;const now=this.now();
  for(const entry of frame.tracks){const laneId=Array.isArray(entry)?entry[1]:entry?.lane_id,peak=Number(Array.isArray(entry)?entry[2]:entry?.peak),watch=laneId?this.signalWatches.get(laneId):null;if(!watch||!Number.isFinite(peak))continue;
   watch.frames++;watch.peak=Math.max(watch.peak,peak);if(watch.firstSignalMs===null&&peak>=AUDITION_SIGNAL_THRESHOLD)watch.firstSignalMs=Math.round(now-watch.started);}
 }
 finishSignal(laneId){
  const watch=this.signalWatches?.get(laneId);if(!watch)return;this.signalWatches.delete(laneId);globalThis.clearTimeout(watch.timer);
  try{clientLog('lane-meter-signal',{source:'audition',laneId,note:watch.note,peak:Math.round(watch.peak*1000)/1000,signal:watch.peak>=AUDITION_SIGNAL_THRESHOLD,firstSignalMs:watch.firstSignalMs,frames:watch.frames,windowMs:AUDITION_SIGNAL_WINDOW_MS,playing:watch.playing,reason:watch.frames?null:'no-meter-frames-for-lane'});}catch{}
  try{this.onSignal?.(watch);}catch{}
 }
 /** What came back on mozart-control while a note waited:
  * engine_clock messages, how many carried midi_acks, and a sample of their keys/ids. */
 countAckTraffic(message){
  if(message?.type!=='engine_clock')return;const stats=this.ackStats??={clocks:0,withAcks:0,acks:0,lastAckKeys:null,lastAckIds:[]};stats.clocks++;
  if(Array.isArray(message.midi_acks)&&message.midi_acks.length){stats.withAcks++;stats.acks+=message.midi_acks.length;stats.lastAckKeys=Object.keys(message.midi_acks[0]||{}).slice(0,8);stats.lastAckIds=message.midi_acks.slice(0,3).map(ack=>String(ack?.event_id??ack?.eventId??ack?.id??'')).filter(Boolean);}
 }
 ackEvidence(before){const now=this.ackStats||{clocks:0,withAcks:0,acks:0,lastAckKeys:null,lastAckIds:[]},base=before||{clocks:0,withAcks:0,acks:0};return{clocksWhileWaiting:now.clocks-base.clocks,clocksWithMidiAcks:now.withAcks-base.withAcks,midiAcksSeen:now.acks-base.acks,lastAckKeys:now.lastAckKeys,lastAckIds:now.lastAckIds};}
 acknowledge(message){
  try{this.countAckTraffic(message);}catch{}
  if(!this.pendingAcks?.size||!message||typeof message!=='object')return false;
  const acks=message.type==='engine_clock'&&Array.isArray(message.midi_acks)?message.midi_acks:message.event_id?[message]:[];let resolved=false;
  for(const ack of acks){const id=ack?.event_id,pending=id?this.pendingAcks.get(id):null;if(!pending)continue;this.pendingAcks.delete(id);globalThis.clearTimeout(pending.timer);resolved=true;
   this.log({...pending.entry,ackMs:this.now()-pending.started,acknowledged:true,ackType:String(message.type||''),...Number.isFinite(ack.position_samples)?{positionSamples:ack.position_samples}:{}});}
  return resolved;
 }
}
