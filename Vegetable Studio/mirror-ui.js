/** DAW mirror in Vegetable Studio's UI: the toolbar chip and Follow toggle, project binding, view follow, plug-in
 *  video windows, live-note and record routing. The app passes its own functions in; this module owns no editor
 *  state. Without `host.dawRoom` (tests, older hosts) it does nothing and every hook answers "not mirroring". */
import {installDesktopCall} from './desktop-call.js';
import {desktopDawKind} from './daw-mirror.js';
import {MirrorController,mirrorChipText,mirrorChipTitle,mirrorConsent} from './mirror-controller.js';
import {followPlan,FollowState,flChannelIndex,flChannelName} from './mirror-view-follow.js';
import {createVideoWindow} from './mirror-windows.js';
import {isFlProject} from './fl-channel-ref.js';

export function roomDawFor(project){
 const raw=project?.cloud?.rawProject||project;
 if(raw?.dawView?.daw==='fl')return 'fl';
 try{if(isFlProject((project?.patterns||[]).map(p=>p.cloudRaw||p),raw?.lanes||[]))return 'fl';}catch{}
 return null;
}

/** What a Stop (or a mode change) on the mirror does to the cloud engine. `reading`: a Play is still reading the
 *  clock; `attempt`: the engine is starting; `playing` / `previewing`: it rolls; `dawPlaying`: the mirrored DAW rolls
 *  (or was just told to). Returns `{cancel, stopEngine}`.
 *
 *  Freestyle keeps the cloud engine and the DAW on one transport: the desktop reports the DAW's Play and Stop to the
 *  project, and the engine's own Play and Stop are relayed to the DAW (about half a second later). So:
 *   - a cloud Play that has not started yet is cancelled and the engine stopped, or it would start the DAW after
 *     this Stop;
 *   - an engine that rolls while the DAW does not (it was started before the mirror connected) is stopped before the
 *     DAW takes over the transport;
 *   - an engine that rolls BECAUSE the DAW does is left alone: the mirror's Stop stops the DAW within a frame and the
 *     desktop's report stops the engine. A second Stop through the engine would reach the DAW late and stop a Play
 *     pressed in between. */
export function cloudStopPlan({reading=false,attempt=false,playing=false,previewing=false,dawPlaying=false}={}){
 const pendingPlay=!!(reading||attempt),alone=!!previewing||(!!playing&&!dawPlaying);
 return{cancel:pendingPlay||alone,stopEngine:!!attempt||alone};
}

/** A press on the Playlist grid (not the ruler). It places the page's edit cursor; this says whether it also moves
 *  playback. FL Studio's playhead moves from the ruler only, so while FL is mirrored a press on a clip (the start of
 *  a move, a resize or a selection) never seeks FL; a press on an empty cell still places the song position, as the
 *  cloud engine's stopped cursor does. Without a mirror the cloud rule is unchanged. */
export function playlistPressSeeks({mirrored=false,onClip=false,clockUnknown=false,enginePlaying=false}={}){
 if(mirrored)return !onClip;
 return !clockUnknown&&!enginePlaying;
}

export function installMirrorUi({host,monitor=null,getProject=()=>null,getProjectId=()=>'',anchor=null,document:doc=globalThis.document,dialog,decorate=null,toast=()=>{},
 isFlRoomLive=()=>false,onFollowChange=()=>{},onPaint=()=>{},cloudPlayPending=()=>false,cancelCloudPlay=()=>false,trace=null,setStatus=()=>{},onPosition=()=>{},applyFollow=()=>{},playlistElement=null,recordButton=null,createController=options=>new MirrorController(options),viewId='vegetable-studio',log=(...args)=>console.warn('[daw-mirror]',...args)}={}){
 const room=host?.dawRoom;
 if(!room||typeof room.join!=='function')return null;
 let controller=null,boundProject='';
 // Inside Freestyle: the host's engine-output mute (capabilities.hostAudioMute) and which view is on screen.
 const hostAudio=host?.capabilities?.hostAudioMute===true&&typeof host?.audio?.setMuted==='function'?host.audio:null;
 let shown=true;try{if(typeof host?.getActiveView==='function')shown=String(host.getActiveView()||'default')===viewId;}catch{}
 const call=installDesktopCall({activeProject:()=>shown&&boundProject,room,doc,anchor,desktop:desktopDawKind,toast});
 const hostOff=[];
 if(typeof host?.on==='function'){
  try{hostOff.push(host.on('view',id=>{shown=String(id||'default')===viewId;controller?.setShown(shown);if(!shown)call?.leave();else call?.refresh();}));}catch{}
  if(hostAudio)try{hostOff.push(host.on('audio:muted',event=>controller?.hostAudioChanged(!!event?.muted)));}catch{}
 }
 const follow=new FollowState({onChange:on=>{paint();onFollowChange(on);}});
 // Toolbar: status chip + Follow toggle (FL-like: on by default, local scrolling turns it off).
 const chip=doc?.createElement?.('span'),followButton=doc?.createElement?.('button');
 if(chip&&anchor?.parentNode){
  chip.className='mirror-chip';chip.setAttribute('role','status');chip.setAttribute('aria-live','polite');
  chip.style.cssText='display:inline-flex;align-items:center;gap:6px;height:22px;padding:0 9px;margin-right:8px;border-radius:11px;font:600 11px/1 inherit;white-space:nowrap;background:rgba(0,0,0,.28);color:#c9d3cf;align-self:center;max-width:220px;overflow:hidden;text-overflow:ellipsis;flex:0 1 auto';
  followButton.type='button';followButton.className='mirror-follow tool-square';followButton.textContent='Follow';followButton.hidden=true;
  followButton.onclick=()=>{follow.toggle();if(follow.enabled&&controller?.layout)applyLayout(controller.layout);};
  anchor.parentNode.insertBefore(chip,anchor);anchor.parentNode.insertBefore(followButton,anchor);
 }
 function paint(){
  const status=controller?.status()||{state:'none'};
  if(chip){
   chip.textContent=mirrorChipText(status);chip.title=mirrorChipTitle(status);chip.dataset.state=status.state;
   const consent=mirrorConsent(status);if(consent)chip.dataset.consent=consent;else delete chip.dataset.consent;
   const blocked=status.state==='connected'&&status.blocked;
   chip.setAttribute('role',blocked?'button':'status');chip.tabIndex=blocked?0:-1;
   chip.style.cursor=blocked?'pointer':'';
   chip.onclick=blocked?()=>controller?.resume():null;
   chip.onkeydown=blocked?event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();controller?.resume();}}:null;
   chip.style.color=blocked?'#f6c44b':status.state==='connected'?'#b5e664':status.state==='connecting'||consent==='waiting'?'#f6c44b':consent==='declined'?'#f08a7a':'#c9d3cf';
  }
  if(followButton){
   followButton.hidden=status.state!=='connected'&&!isFlRoomLive();
   followButton.textContent=follow.enabled?'Following':'Follow';
   followButton.classList.toggle('lit',follow.enabled);followButton.setAttribute('aria-pressed',String(follow.enabled));
   followButton.title=follow.enabled?'Following FL Studio. Selected patterns sync both ways. Scroll or click to stop following.':'Your pattern and view are independent. Click to follow FL Studio again.';
  }
  if(recordButton){
   const owned=recordButton.classList.contains('mirror-recording');
   if(owned||controller?.recording)recordButton.classList.toggle('recording',controller?.recorder?.state==='recording');
   recordButton.classList.toggle('mirror-recording',!!controller?.recording);
  }
  // The banner (session-notice.js) says the same states in full.
  try{onPaint(status);}catch(error){log('paint hook failed',error);}
 }
 function applyLayout(layout){
  if(!follow.enabled||!controller)return;
  const project=getProject();if(!project)return;
  const plan=followPlan(layout,{patterns:project.patterns,channels:project.channels,rawProject:project.cloud?.rawProject||project,ppq:controller.hello?.ppq||controller.pos?.ppq||96});
  if(plan)follow.apply(()=>{try{applyFollow(plan);}catch(error){log('follow failed',error);}});
 }
 function showTake({wav,seconds}){
  let url;
  try{
   if(typeof dialog!=='function')return;
   url=URL.createObjectURL(new Blob([wav],{type:'audio/wav'}));
   const name=`take-${new Date().toISOString().replace(/[:.]/g,'-')}.wav`;
   const d=dialog('Your take',`<p>A dry copy of your ${seconds.toFixed(1)} s take (your microphone only).</p><p><a class="mirror-take-download" download="${name}" href="${url}">Download WAV</a></p>`,{modeless:true});d.classList.add('mirror-take-dialog');
   d.addEventListener('close',()=>URL.revokeObjectURL(url),{once:true});
  }catch(error){if(url)URL.revokeObjectURL(url);log('take download failed',error);}
 }
 function syncProject(){
  const pid=String(getProjectId()||'');
  if(controller&&boundProject===pid)return controller;
  call?.leave();
  if(controller){controller.stop();controller=null;}
  boundProject=pid;if(!pid||!room.available){paint();return null;}
  // `mirror-send` (every Play, Stop and seek) is a diagnostics entry, not a warning: it goes to `trace` (the app's
  // clientLog, as in the other two views), so the console stays quiet while the sync trace is off.
  const controllerLog=(kind,...rest)=>{if(kind==='mirror-send'&&typeof trace==='function'){try{trace(kind,rest[0]);}catch{}return;}log(kind,...rest);};
  controller=createController({room,monitor,hostAudio,shown,roomDaw:roomDawFor(getProject()),log:controllerLog,
   openWindow:typeof dialog==='function'?info=>createVideoWindow(info,{dialog,decorate}):null,
   onChange:()=>paint(),
   onPosition:pos=>{try{onPosition(pos);}catch(error){log('position failed',error);}},
   onLayout:layout=>applyLayout(layout),
   onRecordStatus:({text,problem})=>{setStatus(text);if(problem)toast(text);paint();},
   onNotice:text=>{try{const message=String(text).trim();toast(/[.!?…]$/.test(message)?message:message+'.');}catch(error){log('notice failed',error);}},
   onTake:take=>showTake(take)});
  controller.start().catch(error=>log('mirror start failed',error));
  call?.refresh();paint();return controller;
 }
 // Autoplay policy: the mirror's audio context starts on a user gesture.
 const gesture=event=>{if(event.target===chip&&chip.onclick)return;controller?.resume();};
 // Touch and pen grant transient activation at pointerup.
 const activateTouch=event=>{if(event.pointerType==='touch'||event.pointerType==='pen')gesture(event);};
 doc?.addEventListener?.('pointerup',activateTouch,true);
 doc?.addEventListener?.('pointerdown',gesture,true);doc?.addEventListener?.('keydown',gesture,true);
 monitor?.addEventListener?.('volume',event=>controller?.setVolume(event.detail?.volume));
 // The user's own scroll / zoom in the Playlist turns Follow off.
 if(playlistElement){
  playlistElement.addEventListener('wheel',()=>follow.local(),{passive:true});
  playlistElement.addEventListener('keydown',event=>{if(['PageUp','PageDown','Home','End','ArrowLeft','ArrowRight'].includes(event.key))follow.local();});
  playlistElement.addEventListener('pointerdown',event=>{const el=event.currentTarget;if(el&&(event.offsetY>el.clientHeight||event.offsetX>el.clientWidth))follow.local();});
 }
 // Live FL instruments do not need a separate cloud-engine lane. Their FL channel identifies
 // both held voices and short previews, including a first step on an unused row.
 function noteBinding(channel){
  if(!controller?.canPlayNotes)return null;
  const project=getProject(),patterns=project?.patterns;
  const index=channel?.binding?.kind==='fl-channel'?channel.binding.channel:flChannelIndex(channel,patterns);
  if(Number.isSafeInteger(index)&&index>=0)return {channel:index,name:flChannelName(channel,patterns)};
  // Never send an unmapped FL instrument to somebody else's selected channel.
  if(channel&&roomDawFor(project)==='fl')return null;
  return controller.noteChannel??null;
 }
 /** The FL channel whose window a rack row opens: its `fl-channel` binding (as live notes use), else its saved FL
  *  reference. */
 function pluginChannel(channel){
  if(channel?.binding?.kind==='fl-channel'&&Number.isSafeInteger(channel.binding.channel))return channel.binding.channel;
  return flChannelIndex(channel,getProject()?.patterns);
 }
 syncProject();
 return {
  syncProject,follow,repaint:paint,
  get controller(){return controller;},
  /** The followed view moved because of the app's own navigator / zoom buttons. */
  localNavigation(){follow.local();},
  get drivesPlayhead(){return !!controller?.drivesPlayhead;},
  positionAt(at){return controller?.drivesPlayhead?controller.positionAt(at):null;},
  noteBinding,
  /** A voice lease that plays `pitch` on the desktop member's FL channel, or null (Mozart plays it). */
  noteVoice(channel,pitch,velocity){
   const target=noteBinding(channel);
   return target?controller.noteVoice(target.channel,pitch,velocity,target.name):null;
  },
  /** Clicking an FL channel while mirroring opens its plug-in window in FL (streamed back as video). */
  openPlugin(channel){if(!controller?.canOpenWindows)return false;const index=pluginChannel(channel);return Number.isSafeInteger(index)&&controller.openPlugin(index);},
  /** Opens a mixer effect's window in FL (mixer track 0 = Master; slot as FL numbers it), streamed back as video. */
  openEffect(mixerTrack,slot){return !!controller?.canOpenWindows&&controller.openEffect(mixerTrack,slot);},
  /** Why FL's own window cannot be opened for this FL channel (or, without one, for a mixer effect): a sentence for
   *  the person, or null when it can. Null too when nothing is mirrored, so the page falls back as before. `always`
   *  (the effect menu, which has no fallback) also explains the unmirrored case. It is traced as `mirror-open-refused`. */
  pluginRefusal(channel,{always=false}={}){
   if(!controller?.connected&&!always)return null;
   let refusal=controller?controller.windowRefusal():{code:'not-connected',message:'The plug-in window opens when FL Studio is mirrored in this session.'};
   // A row with no FL channel behind it (a cloud sample or instrument) keeps its own editor.
   if(channel!==undefined&&!Number.isSafeInteger(pluginChannel(channel)))return null;
   if(!refusal)refusal={code:'send-failed',message:'FL Studio lost the connection. Try again when it reconnects.'};
   if(typeof trace==='function')try{trace('mirror-open-refused',{code:refusal.code,caps:controller?.hello?.caps??null});}catch{}
   return refusal.message;
  },
  /** Stop while mirroring. A cloud Play begun before the mirror connected (the page was still on Mozart) may be
   *  starting or rolling: Freestyle relays the engine's transport to the DAW, so letting it finish would start the
   *  DAW after this Stop. It is cancelled first; Stop then goes to the DAW. */
  stopPlayback(){
   if(!controller?.connected)return false;
   // Read before the send: afterwards the DAW counts as stopped. A second Stop soon after the first finds the engine
   // still rolling (it has not heard of the first yet): it follows the DAW then too, and is not stopped through the
   // cloud, which would reach the DAW late and stop a Play pressed in between.
   const dawPlaying=!!controller.requestedPlaying||!!controller.stopJustSent;
   try{cancelCloudPlay('stop',{dawPlaying});}catch(error){log('cloud play cancel failed',error);}
   return controller.transport('stop');
  },
  /** Song/Pattern while mirroring. A rolling DAW is stopped first (over the mirror), then `sendMode()` publishes the
   *  mode: when the DAW reports it stopped, or STOP_REQUEST_MS after the Stop at the latest. A DAW that is not
   *  rolling gets the mode at once. False (and nothing sent) when the Stop cannot be sent or a take is recording. */
  switchMode(sendMode){
   if(!controller?.connected||controller.recording)return false;
   const dawPlaying=!!controller.requestedPlaying;
   try{cancelCloudPlay('mode',{dawPlaying:dawPlaying||!!controller.stopJustSent});}catch(error){log('cloud play cancel failed',error);}
   if(dawPlaying&&!controller.transport('stop'))return false;
   const send=why=>{try{sendMode(why);}catch(error){log('mode send failed',error);}};
   if(typeof controller.afterStop==='function')controller.afterStop(send);else send('stopped');
   return true;
  },
  /** Play/Stop toggle while mirroring. A second press while that earlier cloud Play is still starting cancels it
   *  (as it does without a mirror) and stops the DAW if it already rolls; it never starts a second playback. */
  togglePlayback(mode){
   if(!controller?.connected)return false;
   let pending=false;try{pending=!!cloudPlayPending();}catch{}
   if(pending){
    try{cancelCloudPlay('play-toggle');}catch(error){log('cloud play cancel failed',error);}
    return controller.requestedPlaying?controller.transport('stop'):false;
   }
   return controller.togglePlayback(mode);
  },
  /** Record while mirroring: section 8. True when the mirror handled the press. */
  stopRecording(){
   if(!controller?.recording)return false;
   controller.recorder.stop();paint();return true;
  },
  toggleRecord(){
   if(!controller)return false;
   if(controller.recording){controller.toggleRecord();paint();return true;}
   // A connected mirror owns the recording destination. Never let a missing
   // grant or plug-in fall through to the cloud microphone recorder.
   if(!controller.connected)return false;
   if(!controller.canRecord){
    const name=controller.status().streamer?.name||'The host';
    if(controller.viewer)toast('Only editors can record into FL Studio.');
    else if(!controller.hello?.caps?.record)toast('The host has not enabled recording into FL Studio.');
    else if(controller.hello.recordReady===false)toast(name+"'s FL Studio is not ready to record (add the Freestyle Recording plug-in there).");
    else toast('Show the mirrored project before recording.');
    return true;
   }
   controller.toggleRecord();paint();return true;
  },
  stop(){call?.stop();controller?.stop();controller=null;boundProject='';for(const off of hostOff.splice(0))try{off?.();}catch{}doc?.removeEventListener?.('pointerdown',gesture,true);doc?.removeEventListener?.('pointerup',activateTouch,true);doc?.removeEventListener?.('keydown',gesture,true);chip?.remove();followButton?.remove();},
 };
}
