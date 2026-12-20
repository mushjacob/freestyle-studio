/** DAW mirror glue for the app: room session (daw-mirror.js), playback (mirror-audio-player.js), playhead, view
 *  follow messages, plug-in windows, live notes and recording, and the Mozart monitor mute while the mirror plays.
 *  Everything is injected so node:test can drive it with fakes; the app only calls the small API at the bottom. */
import {DawMirror} from './daw-mirror.js';
import {MirrorAudioPlayer} from './mirror-audio-player.js';
import {MirrorTrackAudio} from './mirror-track-audio.js';
import {MirrorRecorder} from './mirror-recorder.js';
import {MirrorNotes} from './mirror-notes.js';
import {MirrorWindows,WINDOW_UNAVAILABLE} from './mirror-windows.js';
import {parseRecordingControl,SOURCE_MIX} from './daw-mirror-wire.js';
import {playheadTick} from './mirror-timeline.js';
import {PlayheadSmoother} from './playhead-smoother.js';

/** The desktop member's answer about sharing with this person: 'waiting' (asked, not answered yet), 'declined', or
 *  null. It arrives as `busy` with reason `awaiting-approval` / `declined`. */
export function mirrorConsent(status){
 if(status?.state!=='busy')return null;
 return status.reason==='awaiting-approval'?'waiting':status.reason==='declined'?'declined':null;
}
/** "FL" for an FL Studio member, else the DAW's name. */
const consentDaw=status=>{const daw=status?.streamer?.daw||'FL Studio';return daw==='FL Studio'?'FL':daw;};
/** Section 1 / toolbar chip: what the page is listening to. */
export function mirrorChipText(status){
 const name=status?.streamer?.name||'the host',daw=status?.streamer?.daw||'FL Studio';
 if(status?.state==='connected'&&status.blocked)return `Click to hear ${daw}`;
 if(status?.state==='connected'&&status.hearing===false)return `Connected to ${daw}`;
 if(status?.state==='connected')return `Hearing ${name}'s ${daw}`;
 if(status?.state==='connecting')return `Connecting to ${name}…`;
 const consent=mirrorConsent(status);
 if(consent==='waiting')return `Waiting for ${consentDaw(status)} user to allow`;
 if(consent==='declined')return `${consentDaw(status)} user did not share`;
 return 'Mozart engine';
}
/** The chip's tooltip: why the page is on Mozart, or what it hears. */
export function mirrorChipTitle(status){
 const name=status?.streamer?.name||'the host',daw=status?.streamer?.daw||'FL Studio';
 switch(status?.state){
  case 'connected':
   if(status.blocked)return 'Your browser paused the live audio. Click here to start listening.';
   if(status.hearing===false)return 'Connected. Waiting for the live audio to start.';
   return `You hear ${name}'s ${daw} live (native plug-ins included). The Freestyle engine monitor is muted while it plays.`;
  case 'connecting':return `Asking ${name}'s ${daw} to stream to this page.`;
  case 'busy':
   if(status.reason==='awaiting-approval')return `${name} is being asked in Freestyle Lite whether to share their ${daw} audio and plug-in windows with you. It starts as soon as they allow it; you hear the Freestyle engine meanwhile.`;
   if(status.reason==='declined')return `${name} chose not to share their ${daw} audio and plug-in windows with you. You hear the Freestyle engine.`;
   return `${name}'s ${daw} cannot stream to this page now (${status.reason==='full'?'it already streams to 8 browsers':status.reason==='no-daw'?'its DAW is not connected':status.reason==='disabled'?'streaming is turned off there':'busy'}). Retrying every 10 s; playing the Freestyle engine meanwhile.`;
  case 'fallback':return `No connection to ${name}'s ${daw} yet (${status.reason||'retrying'}). Retrying every 10 s; playing the Freestyle engine meanwhile.`;
  case 'unavailable':return `The project's live room is not reachable (${status.reason||'unavailable'}). Playing the Freestyle engine.`;
  default:return 'No desktop DAW member is online: you hear the Freestyle (Mozart) engine.';
 }
}

/** How long an unanswered Play counts as playing. The desktop refuses a Play older than 2 s by its own clock. */
export const PLAY_REQUEST_MS=3000;
export class MirrorController{
 constructor({room,monitor=null,hostAudio=null,shown=true,roomDaw=null,createMirror=options=>new DawMirror(options),createPlayer=options=>new MirrorAudioPlayer(options),createTrackAudio=options=>new MirrorTrackAudio(options),createRecorder=options=>new MirrorRecorder(options),
  createNotes=options=>new MirrorNotes(options),openWindow=null,now=()=>performance.now(),
  onChange=()=>{},onPosition=()=>{},onLayout=()=>{},onNoteChannel=()=>{},onRecordStatus=()=>{},onTake=()=>{},onNotice=()=>{},log=()=>{}}={}){
  Object.assign(this,{room,monitor,hostAudio,shown:!!shown,onChange,onPosition,onLayout,onNoteChannel,onRecordStatus,onTake,onNotice,log,now});
  this.mirror=createMirror({room,roomDaw,log});
  this.player=createPlayer({onPlaying:()=>{
   // A browser recording has a timestamped cue. Do not play the live WebRTC mix over it.
   this.track.setOutputMuted(!this.shown||!!this.player.cuePlaying);
   this.refreshMute();
  },log});
  // FL's mix as a WebRTC audio track (desktop 0.4.43): played by a media element; `FA` packets are the fallback.
  this.track=createTrackAudio({getStats:()=>this.mirror.stats?.()??null,now,onPlaying:()=>this.refreshMute(),onBlocked:()=>this.emitChange(),log});
  if(!this.shown){this.player.setOutputMuted?.(true);this.track.setOutputMuted(true);}
  this.recorder=createRecorder({mirror:this.mirror,player:this.player,streamerName:()=>this.mirror.status().streamer?.name||'the host',onStatus:status=>this.onRecordStatus(status),onTake:take=>this.onTake(take),log});
  this.notes=createNotes({send:(bytes,json)=>this.mirror.sendRec(bytes)||this.mirror.sendNotesSignal(json)});
  this.windows=openWindow?new MirrorWindows({openWindow,send:message=>this.mirror.sendMessage(message),isViewer:()=>this.mirror.viewer}):null;
  this.hello=null;this.pos=null;this.playRequest=null;this.pendingSeek=null;this.layout=null;this.noteChannel=null;this.muted=false;this.hostMuted=false;this.smoother=new PlayheadSmoother();this.volume=1;
  const m=this.mirror;
  this.off=[
   m.on('state',()=>this.stateChanged()),
   m.on('message',message=>this.message(message)),
   // While the audio track plays, the mix's `FA` packets are not played too (the recording cue still is).
   m.on('audio',bytes=>{if(this.track.active&&bytes?.[0]===SOURCE_MIX)return;this.player.push(bytes);}),
   m.on('binary',bytes=>{const control=parseRecordingControl(bytes);if(control)this.recorder.receive(control);}),
   m.on('track',track=>{if((track?.kind??track?.track?.kind)==='audio')this.track.offer(track);else this.windows?.track(track);}),
   m.on('closed',()=>this.closed()),
  ];
 }
 start(){return this.mirror.start();}
 status(){return {...this.mirror.status(),hearing:this.connected&&this.hearing,blocked:!!(this.track.active&&this.track.blocked&&!this.hearing),audio:this.track.active?'track':'packets',hello:this.hello,recording:this.recorder.state};}
 /** The desktop member's audio is reaching the speakers: as the track, or as packets (`FA` mix or a take's cue). */
 get hearing(){return !!this.player.playing||!!this.track.playing;}
 get connected(){return this.mirror.connected;}
 get viewer(){return this.mirror.viewer;}
 stateChanged(){
  if(!this.connected||this.viewer)this.interruptBrowserTake?.();
  if(this.connected&&!this.player.ready)this.player.open().then(()=>{this.player.setVolume(this.volume);this.player.resume();this.emitChange();},error=>{this.log('mirror audio could not start',error);this.emitChange();});
  this.refreshMute();this.emitChange();
 }
 emitChange(){try{this.onChange(this.status());}catch(error){this.log('onChange failed',error);}}
 closed(){
  this.interruptBrowserTake?.();
  this.recorder.abort();this.notes.reset();this.player.reset();this.track.reset();this.hello=null;this.pos=null;this.playRequest=null;this.pendingSeek=null;this.layout=null;this.noteChannel=null;this.smoother.reset();
  this.windows?.clear();this.refreshMute();this.emitChange();try{this.onPosition(null);}catch{}
 }
 /** Mozart's monitor (standalone) and the host's engine output (inside Freestyle, `host.audio`) are muted exactly
  *  while the mirror is connected, its audio is playing and this view is on screen. */
 refreshMute(){
  const on=this.connected&&this.hearing&&this.shown;
  this.applyHostMute(on);
  if(on===this.muted)return;this.muted=on;
  try{this.monitor?.setMirrorMuted?.(on);}catch(error){this.log('monitor mute failed',error);}
  this.emitChange();
 }
 /** `host.audio.setMuted` returns the state it applied: a hidden view's `true` is ignored, so ask again once shown. */
 applyHostMute(on){
  const audio=this.hostAudio;if(!audio||on===this.hostMuted)return;
  try{const applied=audio.setMuted(on);this.hostMuted=typeof applied==='boolean'?applied:on;}catch(error){this.log('host audio mute failed',error);}
 }
 /** The host's `audio:muted` event: it restores its audio on its own (view change, project change, room gone). */
 hostAudioChanged(muted){this.hostMuted=!!muted;}
 /** The host switched views. Hidden: silence the mirror, end a take, release held notes (the host restores its own
  *  audio). Shown again: unmute and take the host's engine output back. */
 setShown(shown){
  shown=!!shown;if(shown===this.shown)return;this.shown=shown;
  this.player.setOutputMuted?.(!shown);this.track.setOutputMuted(!shown||!!this.player.cuePlaying);
  if(!shown){this.interruptBrowserTake?.();if(this.recorder.active)this.recorder.stop();this.notes.releaseAll();}
  this.refreshMute();this.emitChange();
 }
 message(m){
  switch(m.t){
   case 'hello':this.hello=m;this.emitChange();return;
   // FL's mix is on the audio m-line `mid`; `sessionMinusWall` is in seconds (mirror-track-audio.js).
   case 'audio':this.track.announce({mid:m.mid??null,sessionMinusWall:Number(m.sessionMinusWall)});this.refreshMute();this.emitChange();return;
   case 'pos':if(Number.isFinite(m.tick)){
    if(this.playRequest?.playing===!!m.playing){
     this.log('mirror playback confirmed',{playing:!!m.playing,ms:Math.round(this.now()-this.playRequest.at)});
     this.playRequest=null;
    }
    if(m.tick===this.pendingSeek)this.pendingSeek=null;this.pos={hostSent:m.hostSent,tick:m.tick,ppq:m.ppq>0?m.ppq:this.hello?.ppq||96,playing:!!m.playing,bpm:m.bpm>0?m.bpm:this.hello?.bpm||120,time:Number(m.time),at:this.now()};try{this.onPosition(this.pos);}catch(error){this.log('onPosition failed',error);}}return;
   case 'layout':this.layout=m;try{this.onLayout(m);}catch(error){this.log('onLayout failed',error);}return;
   case 'windows':this.windows?.update(m.list);return;
   case 'note-channel':this.noteChannel=Number.isSafeInteger(m.channel)?{channel:m.channel,name:typeof m.name==='string'?m.name:null}:null;try{this.onNoteChannel(this.noteChannel);}catch{}return;
   case 'rec':this.recorder.receiveState(m);return;
   case 'error':this.log('mirror error',m.code,m.message);
    // The host cannot show this plug-in's own picture: say so (it never falls back to FL's whole window).
    if(m.code==='transport_failed'||m.code==='transport_unavailable'){
     this.playRequest=null;
     if(this.pendingSeek!=null)this.restoreCursor();
     this.onNotice(m.message||'Playback unavailable',m);
    }
    if(m.code==='logic_mixer_unavailable')this.onNotice(m.message||'Logic mixer unavailable',m);
    if(m.code==='window_unavailable')try{this.onNotice(WINDOW_UNAVAILABLE,m);}catch(error){this.log('onNotice failed',error);}
    return;
   default:return;
  }
 }
 /** Playback stays on the DAW sending this view its audio. A failed send must not start the cloud engine. */
 get canTransport(){return this.shown&&this.connected&&!this.viewer&&this.hello?.caps?.transport===true;}
 // The Playlist is always in song time. FL can otherwise clamp a ruler seek
 // to the last tick of the current pattern before starting playback.
 seekPlaylist(beat){
  if(this.transport('seek',beat,'song'))return true;
  this.restoreCursor();
  return false;
 }
 restoreCursor(){
  this.pendingSeek=null;
  if(this.pos)this.onPosition?.({...this.pos,restoreCursor:true});
 }
 // Invert the latest intent during a rapid second click, even if the desktop
 // has not sent its first position yet. Only native positions drive the clock.
 get requestedPlaying(){
  // Stopped position reports can predate an in-flight Play. Until Live
  // confirms it, rejects it or disconnects, a second toggle means Stop.
  // A Play the desktop never confirmed, refused or expired (it drops one it no longer holds without a word) must
  // not latch: after PLAY_REQUEST_MS the reported position decides again, so the next press is Play, not Stop.
  if(this.playRequest?.playing&&this.now()-this.playRequest.at<PLAY_REQUEST_MS)return true;
  return this.playRequest&&this.now()-this.playRequest.at<1500?false:this.pos?.playing;
 }
 togglePlayback(mode){
  return this.requestedPlaying?this.transport('stop'):this.transport('play',undefined,mode);
 }
 transport(action,beat,mode){
  if(!this.canTransport){
   if(this.connected)this.onNotice(this.viewer?'Only editors can control FL Studio playback':'Use the desktop playback controls while mirroring this version of FL Studio');
   return false;
  }
  if(!['play','stop','seek'].includes(action))return false;
  // An open reliable channel can still queue stale starts during ICE
  // recovery. Keep Stop deliverable, but require a fresh Play after recovery.
  const pc=this.mirror.session?.pc;
  if(action!=='stop'&&[pc?.connectionState,pc?.iceConnectionState].some(state=>['disconnected','failed','closed'].includes(state))){
   this.onNotice('The desktop connection is interrupted. Try again when it reconnects.');
   return false;
  }
  const command={t:'transport',action};
  // Echo the host's monotonic send time plus elapsed browser time.
  // pos.time itself can be frozen for the entire stopped interval.
  if(action==='play'&&Number.isFinite(this.pos?.hostSent)){
   command.hostIntent=this.pos.hostSent+Math.max(0,this.now()-this.pos.at)/1000;
  }
  if(mode!==undefined){
   if(!['song','pattern'].includes(mode)||action==='stop')return false;
   command.mode=mode;
  }
  if(action==='seek'){
   const ppq=this.pos?.ppq||this.hello?.ppq;
   if(!Number.isFinite(beat)||beat<0||!Number.isSafeInteger(ppq)||ppq<=0)return false;
   command.tick=Math.round(beat*ppq);if(command.tick>2147483647)return false;
  }
  if(this.mirror.sendMessage(command)){
   this.log('mirror-send',{action,mode:command.mode??null,hostIntent:Number.isFinite(command.hostIntent)});
   if(action==='seek')this.pendingSeek=command.tick;
   else this.playRequest={playing:action==='play',at:this.now()};
   return true;
  }
  this.onNotice('FL Studio lost the playback connection');return false;
 }
 /** True while `pos` from the streamer drives the playhead. */
 get drivesPlayhead(){return this.connected&&!!this.pos;}
 /** Section 7 playhead as the app's transport snapshot ({beat, seconds, playing, ...}), or null when not mirroring.
  *  `at` is a performance-clock ms timestamp (rAF time). */
 positionAt(at=this.now()){
  const pos=this.pos;if(!this.connected||!pos)return null;
  // Seconds on the streamer's session clock, as `pos.time`: from the track's statistics, or the packets' anchors.
  const audible=this.track.active?this.track.audibleSourceTime():this.player.audibleSourceTime();
  let tick=playheadTick(pos,audible);
  // No audio yet: extrapolate from when `pos` arrived.
  if(pos.playing&&!Number.isFinite(audible))tick=pos.tick+Math.max(0,this.now()-pos.at)/1000*pos.bpm/60*pos.ppq;
  const beat=Math.max(0,tick/pos.ppq);let seconds=beat*60/pos.bpm;
  if(pos.playing)seconds=this.smoother.step(seconds,Number.isFinite(at)?at:this.now(),{key:`mirror:${pos.bpm}:${pos.ppq}`});else this.smoother.reset();
  return {beat:seconds*pos.bpm/60,seconds,playing:pos.playing,bpm:pos.bpm,ppq:pos.ppq,mode:'song',previewing:false,clockAvailable:true,transportKnown:true,clockSource:'mirror',mirror:true};
 }
 /** Section 9: notes go to the desktop member's DAW while connected (never for viewers). */
 get canPlayNotes(){return this.shown&&this.connected&&!this.viewer&&this.hello?.caps?.notes!==false;}
 noteVoice(flChannel,pitch,velocity,name){return this.notes.voice(flChannel,pitch,velocity,name);}
 /** Section 8: Record goes to the desktop member's DAW when it allows browser takes. */
 get canRecord(){return this.shown&&this.connected&&!this.viewer&&!!this.hello?.caps?.record&&this.hello?.recordReady!==false;}
 get recording(){return this.recorder.active;}
 toggleRecord(){
  if(this.recorder.active){this.recorder.stop();return 'stopped';}
  if(!this.canRecord)return 'unavailable';
  this.player.resume();return this.recorder.start()?'requested':'failed';
 }
 /** Clicking a channel whose plug-in lives in FL: ask FL to open its window (section 6 `open`). */
 get canOpenWindows(){return this.shown&&this.connected&&!this.viewer&&!!this.hello?.caps?.video&&!!this.windows;}
 openPlugin(flChannel){if(!this.canOpenWindows||!Number.isSafeInteger(flChannel))return false;return this.windows.open(flChannel);}
 /** A mixer effect's window: FL mixer track (0 = Master) and effect slot, as FL numbers them. */
 openEffect(mixerTrack,slot){if(!this.canOpenWindows||!Number.isSafeInteger(mixerTrack)||!Number.isSafeInteger(slot))return false;return this.windows.open({mixer_track:mixerTrack,slot});}
 setVolume(value){this.volume=Math.max(0,Math.min(1,Number(value)));if(!Number.isFinite(this.volume))this.volume=1;this.player.setVolume(this.volume);this.track.setVolume(this.volume);}
 /** A user gesture: let the mirror's audio start (autoplay policy): the packets' context and the track's element. */
 resume(){
  this.track.prime();
  // The first pointer gesture may precede the SDP answer. Create and resume
  // synchronously in that gesture while the worklet and ICE finish in parallel.
  if(this.shown&&this.mirror.target&&!this.player.context&&!this.player.ready){
   this.player.open().then(()=>this.player.setVolume(this.volume),error=>this.log('mirror audio prime failed',error));
  }
  return this.player.resume();
 }
 stop(){
  this.interruptBrowserTake?.();
  for(const off of this.off.splice(0))try{off();}catch{}
  this.recorder.abort();this.notes.dispose();this.mirror.stop();this.windows?.clear();this.player.close();this.track.close();
  if(this.muted){this.muted=false;try{this.monitor?.setMirrorMuted?.(false);}catch{}}
  this.applyHostMute(false);
 }
}
