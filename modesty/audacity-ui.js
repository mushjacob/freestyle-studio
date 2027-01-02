import {typedField} from './typed-field.js';
import {openProjectPicker} from './cloud-panel.js';
import {AudacityGeometryHistory} from './audacity-geometry-history.js';
import {BACKING_NOT_EDITABLE} from './backing-lane.js';
import {STUDIO_VIEWS,activeStudioView,embeddedInFreestyle,openFreestyleMozart,openFreestyleShare,hostCan,importFreestyleYouTube,switchStudioView} from './freestyle-host-actions.js';
import {AudacityPencilView} from './audacity-pencil-view.js';
import {AudacityRegionEffects} from './audacity-region-effects-view.js';
import {menuIsOpen,closeMenu} from './audacity-menu.js';
import {groupEffectCatalog} from './audacity-effects-panel.js';
import {AudacityImportHistory} from './audacity-import-history-view.js';
import {AudacityLanePan,panText} from './audacity-lane-pan-view.js';
import {AudacityClipMute} from './audacity-clip-mute.js';
import {AudacityMixView} from './audacity-mix-view.js';
import {pluginChainHistory} from './mixer-tools.js';
import {audacityShortcutKey,audacityShortcutVariant} from './audacity-keyboard.js';
import {AudacityRegionFades} from './audacity-region-fade-view.js';
import {AudacityClipboard} from './audacity-clipboard-view.js';
import {AudacityGroupMoves} from './audacity-group-move-view.js';
import {AudacityCoreEdits} from './audacity-core-edit-view.js';
import {AudacityImportView} from './audacity-import-view.js';
import {channelRows} from './audacity-channel-layout.js';
import {AudacityMultiToolView} from './audacity-multi-tool-view.js';
import {AudacityTrackLayoutView,describeWaveformTrack,NATIVE_FIT_RESERVE} from './audacity-track-layout-view.js';
import {AudacityDisplayPreferences} from './audacity-display-preferences.js';
import {waveformVisualOptions,legacyWaveformMarkup} from './audacity-legacy-waveform-view.js';
import {meterLevelPercent,meterRulerTicks} from './audacity-meter-view.js';
import {AudacityAmplitudeView} from './audacity-amplitude-view.js';
import {AudacityZeroCrossings} from './audacity-zero-crossing-view.js';
import {AudacityRangeEdits} from './audacity-range-view.js';
import {AudacityWaveformView} from './audacity-waveform-view.js';
import {AudacityViewport,NORMAL_ZOOM,rulerLabels,hasViewportClock} from './audacity-viewport-view.js';
import {virtualScrollGeometry,scrollPixelToTime} from './audacity-virtual-timeline.js';
import {AudacityLoopTimeDialog} from './audacity-loop-time-view.js';
import {AudacityLoopRegion} from './audacity-loop-view.js';
import {AudacityPatternSplits} from './audacity-pattern-split-view.js';
import {AudacityPatternClips} from './pattern-rack-clips.js';
import {WaveformRecovery} from './cloud-waveform-recovery.js';
import {AudacityNavigation} from './audacity-navigation-view.js';
import {AudacitySelectionGesture} from './audacity-selection-view.js';
import {AudacityTempoDialog} from './audacity-tempo-view.js';
import {projectTempoHint} from './audacity-tempo.js';
import {AudacityTimeToolbar} from './audacity-time-view.js';
import {AudacityProjectSaveDialog} from './audacity-project-save-view.js';
import {AudacityExportDialog} from './audacity-export-view.js';
import {computeClipGesture} from './audacity-clip-gesture.js';
import {AudacityEnvelopeView} from './audacity-envelope-view.js';
import {patternPreviewSvg} from './pattern-preview.js';
import {bridgeFetch} from './freestyle-host-transport.js';
import {timelineTracks} from './audacity-timeline.js';
import {takeTurn,selectionNow,settleSelection,turnsDone,onScreen,gestureActive,selectionMark,redrawStep,pickCopy} from './audacity-turns.js';
import {ProjectLayers,ShownSteps,changeRange,joinPicture,orderLanes,freeRow} from './project-layers.js';
import {TRACK_GUTTER_PX,DEFAULT_TRACK_HEIGHT_PX,applyTrackLayoutProperties} from './audacity-layout.js';

const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icons={draw:'<path d="m4 17-1 4 4-1L20 7l-3-3Z"/><path d="m14 7 3 3"/>',multi:'<path d="M12 2v20M3.34 7l17.32 10M3.34 17 20.66 7"/>',pause:'<path d="M8 5v14m8-14v14" stroke-width="4"/>',play:'<path d="m7 4 14 8-14 8Z" fill="currentColor" stroke="none"/>',stop:'<path d="M6 6h12v12H6Z" fill="currentColor" stroke="none"/>',start:'<path d="M5 5v14m14-14L7 12l12 7Z"/>',end:'<path d="M19 5v14M5 5l12 7-12 7Z"/>',record:'<circle cx="12" cy="12" r="7" fill="currentColor" stroke="none"/>',loop:'<path d="M5 7h13l-3-3m3 3-3 3M19 17H6l3 3m-3-3 3-3M5 7v6m14 4v-6"/>',select:'<path d="M8 3h8m-4 0v18m-4 0h8"/>',envelope:'<path d="m3 19 7-13 11 5M3 21V3m18 18V3"/><circle cx="10" cy="6" r="2" fill="currentColor"/>',zoomIn:'<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6M7 10h6m-3-3v6"/>',zoomOut:'<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6M7 10h6"/>',zoomToggle:'<circle cx="9" cy="10" r="6"/><path d="m13 14 6 6M7 7v6m-3-3h6m6-4h5m-2-2v4"/>',fit:'<path d="M3 4v16m18-16v16M6 12h12m-9-3-3 3 3 3m6-6 3 3-3 3"/>',trim:'<path d="M5 4v16m14-16v16M8 12h8M2 9v6m20-6v6"/>',undo:'<path d="M4 10h9a7 7 0 1 1-5 12M4 10l5-6m-5 6 6 4"/>',redo:'<path d="M20 10h-9a7 7 0 1 0 5 12m5-12-5-6m5 6-6 4"/>',speaker:'<path d="M3 9h4l5-4v14l-5-4H3Zm13-1q5 4 0 8m3-11q7 7 0 14"/>',mic:'<rect x="9" y="3" width="6" height="12" rx="3"/><path d="M6 10v2a6 6 0 0 0 12 0v-2m-6 8v4m-4 0h8"/>',cloud:'<path d="M6 18a5 5 0 0 1-1-10 7 7 0 0 1 13-1 5 5 0 0 1 0 11Z"/>',zoomTool:'<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',silence:'<path d="M3 9v6m3-9v12m12-12v12m3-9v6M9 12h6"/>'};
function svg(name){return `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[name]||icons.select}</svg>`;}
function button(id,icon,title,cls=''){return `<button type="button" id="au-${id}" class="${cls}" title="${esc(title)}" aria-label="${esc(title)}">${svg(icon)}</button>`;}

/** Does this key belong to the field that has the focus? Text fields and lists take every key. A slider only takes the ones that move it:
 * after a drag of the volume the focus is on it, and Undo, Space or Cut are still meant for the project. */
export function keysGoToField(e){
 const field=e.target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox]');if(!field)return false;
 const kind=field.tagName==='INPUT'?String(field.type||'text').toLowerCase():'';if(kind==='range')return !e.metaKey&&!e.ctrlKey&&!e.altKey&&/^(Arrow|Home$|End$|Page)/.test(String(e.key));
 return !['checkbox','radio','button'].includes(kind)||e.key===' '||e.key==='Enter';
}
export class AudacityWorkspace {
 constructor(options){Object.assign(this,options);this.layers=new ProjectLayers({real:()=>options.getProject(),paint:()=>this.paintLayers()});this.steps=new ShownSteps();this.getProject=()=>this.layers.project();this.edit=fn=>{this.assertOwnedEditsSettled();return options.edit(fn);};this.scale=NORMAL_ZOOM;this.leftSec=0;this.selection={start:0,end:0};this.selectedTracks=new Set();this.selectedClip=null;this.tool='select';this.crossTrackPasteSupported=false;this.clipMuteSupported=false;this.waveformReadBucketLimit=100;this.waveformIndependentOfNative=false;this.snap=false;this.heights=new Map();this.busy=false;this.ownedHistoryPast=new Map();this.ownedHistoryFuture=new Map();}
 mount(){
  document.body.classList.add('audacity-mode');applyTrackLayoutProperties(document.body);
  this.header=document.createElement('header');this.header.className='au-header';
  this.header.innerHTML=`<div class="au-titlebar"><span class="au-app-name">Modesty</span><strong id="au-title">Untitled</strong><span class="au-cloud-state">Freestyle cloud engine</span></div><nav id="au-menus" aria-label="Application menu"></nav><div class="au-toolbar"><div class="au-grip">⠿</div><div class="au-transport">${button('pause','pause','Pause (P)')}${button('play','play','Play (Space)','au-green')}${button('stop','stop','Stop')}${button('start','start','Skip to Start (Home)')}${button('end','end','Skip to End (End)')}${button('record','record','Record (R)','au-red')}${button('loop','loop','Enable Looping (L)')}</div><div class="au-grip">⠿</div><div class="au-tool-grid au-tools-toolbar" role="toolbar" aria-label="Tools">${button('select','select','Selection Tool (F1)','active')}${button('envelope','envelope','Envelope Tool (F2)')}${button('draw','draw','Draw Tool (F3)')}${button('zoom','zoomTool','Zoom Tool (F4)')}${button('multi','multi','Multi-Tool (F6)')}</div><div class="au-grip">⠿</div><div class="au-tool-grid au-edit-toolbar" role="toolbar" aria-label="Edit">${button('zoom-in','zoomIn','Zoom In (⌘1)')}${button('zoom-out','zoomOut','Zoom Out (⌘3)')}${button('fit-selection','fit','Fit selection to width (⌘E)')}${button('fit-project','fit','Fit project to width (⌘F)')}${button('zoom-toggle','zoomToggle','Zoom Toggle (⇧Z)')}${button('trim','trim','Trim audio outside selection (⌘T)')}${button('silence','silence','Silence audio selection (⌘L)')}${button('undo','undo','Undo (⌘Z)')}${button('redo','redo','Redo (⌘⇧Z)')}</div><div class="au-grip">⠿</div><button id="au-audio-setup" class="au-wide">${svg('speaker')}<span>Audio Setup ▾</span></button><div class="au-meters"><div>${svg('mic')}<span>L<br>R</span><div class="au-meter-scale"><span class="au-meter-labels" aria-hidden="true"></span><div id="au-input-meter" class="au-meter-fill"></div></div><input class="au-meter-level" type="range" min="0" max="1" value="1" disabled aria-label="Recording Level" title="Input gain needs a cloud recording control"></div><div>${svg('speaker')}<span>L<br>R</span><div class="au-meter-scale"><span class="au-meter-labels" aria-hidden="true"></span><div id="au-output-meter" class="au-meter-fill"></div></div><input id="au-playback-level" class="au-meter-level" type="range" min="0" max="1.5" step=".01" value="1" aria-label="Playback Level" title="Cloud master level"></div></div></div>`;
  document.body.prepend(this.header);
  this.root=document.createElement('section');this.root.id='audacity-workspace';this.root.setAttribute('aria-label','Audio tracks');
  this.root.innerHTML='<div id="au-scroll" tabindex="0" aria-label="Scrollable audio timeline"><div id="au-scroll-content"><div id="au-timeline"><div id="au-ruler"></div><div id="au-tracks"></div><div id="au-edit-cursor" aria-hidden="true"></div><div id="au-cursor" aria-hidden="true"><span>▼</span></div></div></div></div>';
  document.querySelector('#desktop').prepend(this.root);
  this.bottom=document.createElement('section');this.bottom.className='au-bottom';this.bottom.innerHTML=`<div class="au-musical"><label>Tempo<input id="au-tempo" type="number" min="30" max="300" step="1" value="120"></label><label>Time Signature<span class="au-signature" title="Time signature editing needs an engine API">4 / 4</span></label></div><div class="au-snap"><label><input id="au-snap" type="checkbox"> Snap</label><select id="au-snap-grid" aria-label="Snap interval"><option value="0.5">1/8</option><option value="0.25">1/16</option><option value="1">1/4</option><option value="4">Bar</option></select></div><output id="au-position" class="au-position">00 h 00 m 00.000 s</output><div class="au-selection"><span>Selection</span><label>Start <input id="au-selection-start" aria-label="Selection start in seconds" type="number" min="0" step=".001" value="0"></label><label>End <input id="au-selection-end" aria-label="Selection end in seconds" type="number" min="0" step=".001" value="0"></label></div><div class="au-bottom-info"><span id="au-selection-duration">0.000 s selected</span><span id="au-engine-info">48 kHz · Cloud audio</span></div>`;
  document.querySelector('.status-bar').before(this.bottom);
  this.scroll=this.root.querySelector('#au-scroll');this.timeline=this.root.querySelector('#au-timeline');this.timeToolbar=new AudacityTimeToolbar(this).mount();
  const handlers={play:()=>this.play(),pause:()=>this.togglePause(),stop:()=>this.stop(),'start':()=>this.moveCursor(0),'end':()=>this.moveCursor(this.duration()),record:()=>this.record(),loop:()=>this.loopRegion.toggle(),select:()=>this.setTool('select'),envelope:()=>this.setTool('envelope'),draw:()=>this.setTool('draw'),multi:()=>this.setTool('multi'),zoom:()=>this.setTool('zoom'),silence:()=>this.silence(),'zoom-in':()=>this.viewport.command('in'),'zoom-out':()=>this.viewport.command('out'),'zoom-toggle':()=>this.viewport.toggle(),'fit-selection':()=>this.fit(true),'fit-project':()=>this.fit(false),trim:()=>this.trim(),undo:()=>this.history('undo'),redo:()=>this.history('redo'),'audio-setup':()=>this.audioSetup()};
  for(const [id,fn] of Object.entries(handlers))document.querySelector('#au-'+id).onclick=()=>this.run(fn);
  document.querySelector('#au-draw').disabled=true;document.querySelector('#au-draw').setAttribute('aria-disabled','true');
  (this.mixView??=new AudacityMixView(this)).bindMaster(document.querySelector('#au-playback-level'));
  this.tempoField=typedField(document.querySelector('#au-tempo'),{saved:()=>this.getProject().bpm});
  document.querySelector('#au-tempo').onchange=e=>{const bpm=Number(e.target.value);if(Number.isFinite(bpm)&&bpm>=30&&bpm<=300)this.edit(()=>this.getProject().bpm=bpm);else this.render();};
  document.querySelector('#au-snap').onchange=e=>this.snap=e.target.checked;
  this.scroll.addEventListener('wheel',e=>{if(this.trackLayout?.active||this.multiToolView?.active||this.groupMoves?.active||this.pencil?.active){e.preventDefault();return;}const unit=e.deltaMode===1?16:e.deltaMode===2?this.scroll.clientWidth:1;if(e.ctrlKey||e.metaKey||e.altKey){e.preventDefault();this.zoom(Math.exp(-e.deltaY*unit*.004),e.clientX-this.scroll.getBoundingClientRect().left);}else if(e.shiftKey||e.deltaX){e.preventDefault();this.setLeftSec(this.wheelLeftSec(this.leftSec+(e.shiftKey?(Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY):e.deltaX)*unit/this.scale));if(!e.shiftKey)this.scroll.scrollTop+=e.deltaY*unit;}},{passive:false});
  this.scroll.addEventListener('scroll',()=>{if(this.scrollGeometry&&Math.abs(this.scroll.scrollLeft-this.scrollRailPx)>.01){this.leftSec=scrollPixelToTime(this.scroll.scrollLeft,this.scrollGeometry);this.updateScrollGeometry();this.scheduleWindow();}this.viewport?.follow(this.engine.positionAt?.());this.paintCursors();if(!this.groupMoves?.active)this.waveformView?.sync();});
  if(typeof window.ResizeObserver==='function'){this.viewportResize=new window.ResizeObserver(()=>{this.updateScrollGeometry();this.viewport?.follow(this.engine.positionAt?.());this.scheduleWindow();});this.viewportResize.observe(this.scroll);}
  this.scroll.addEventListener('pointerdown',e=>{
   if(e.button!==1||this.trackLayout?.active||this.multiToolView?.active||this.groupMoves?.active)return;e.preventDefault();this.panGesture?.cancel();const x=e.clientX,y=e.clientY,left=this.leftSec,top=this.scroll.scrollTop,scale=this.scale,doc=this.root.ownerDocument;
   const move=ev=>{if(ev.pointerId!==e.pointerId)return;this.setLeftSec(left+(x-ev.clientX)/scale);this.scroll.scrollTop=top+y-ev.clientY;};
   const finish=ev=>{if(ev&&ev.pointerId!==e.pointerId)return;doc.removeEventListener('pointermove',move,true);doc.removeEventListener('pointerup',finish,true);doc.removeEventListener('pointercancel',finish,true);this.scroll.removeEventListener('lostpointercapture',finish);this.panGesture=null;try{if(this.scroll.hasPointerCapture?.(e.pointerId))this.scroll.releasePointerCapture(e.pointerId);}catch{}};
   this.panGesture={cancel:()=>finish()};doc.addEventListener('pointermove',move,true);doc.addEventListener('pointerup',finish,true);doc.addEventListener('pointercancel',finish,true);this.scroll.addEventListener('lostpointercapture',finish);try{this.scroll.setPointerCapture(e.pointerId);}catch{}
  });
  this.timeline.addEventListener('pointerdown',e=>{if(e.button!==0||!['au-timeline','au-tracks'].includes(e.target.id))return;const at=this.quantize(this.xToTime(e.clientX-this.timeline.getBoundingClientRect().left-TRACK_GUTTER_PX));this.selection={start:at,end:at};this.selectedClip=null;this.paintSelection();this.seek(at);});
  this.root.addEventListener('pointerdown',e=>{if(this.trackLayout?.active||this.multiToolView?.active||this.groupMoves?.active||this.pencil?.active){e.preventDefault();e.stopImmediatePropagation();}},true);
  document.addEventListener('keydown',e=>this.keyboard(e),true);
  this.engine.monitor.addEventListener('meters',()=>this.tick());this.engine.monitor.addEventListener('state',()=>this.tick());
  this.displayPreferences=new AudacityDisplayPreferences(this,{onChange:(next,previous)=>this.displayPreferencesChanged(next,previous)});this.envelopeView=new AudacityEnvelopeView(this);this.regionFades=new AudacityRegionFades(this);this.lanePan=new AudacityLanePan(this);this.clipMute=new AudacityClipMute(this);this.mixView??=new AudacityMixView(this);this.pluginHistory={past:pluginChainHistory.past,future:pluginChainHistory.future,uncertain:()=>false,unverified:()=>false,history:direction=>pluginChainHistory.history(direction,this.historyScope())};pluginChainHistory.addEventListener('recorded',event=>{if(event.detail.projectId===this.historyScope())this.recordOwnedHistory('plugins',event.detail.projectId);});this.waveformView=new AudacityWaveformView(this,{onMetadata:clip=>{this.envelopeView?.adoptWaveformMetadata(clip);this.amplitudeView?.metadataChanged(clip);const row=this.root.querySelector(`.au-track[data-track="${clip.track}"]`);if(row){this.syncChannelDividers(row);const format=row.querySelector('.au-track-format'),track=this.tracks.find(t=>String(t.index)===row.dataset.track);if(format&&track)format.innerHTML=this.trackFormatHtml(track);if(track&&Math.round(Number.parseFloat(row.style.height))!==this.trackHeight(track))this.scheduleLayoutRender();}}});this.amplitudeView=new AudacityAmplitudeView(this);this.pencil=new AudacityPencilView(this);this.regionEffects=new AudacityRegionEffects(this);this.trackLayout=new AudacityTrackLayoutView(this,{describeTrack:track=>describeWaveformTrack(this,track),getFitHeight:()=>this.trackFitHeight(),isBusy:()=>!!(this.multiToolView?.active||this.groupMoves?.active),onPreview:row=>this.previewTrackLayout(row)});this.multiToolView=new AudacityMultiToolView(this,{beginEnvelope:(event,clip)=>{const graph=this.envelopeView.element(clip)?.querySelector('.au-envelope');if(graph)this.envelopeView.beginGesture(event,graph,clip);}});this.groupMoves=new AudacityGroupMoves(this);this.clipboard=new AudacityClipboard(this);this.geometryHistory=new AudacityGeometryHistory(this);this.engine.geometryHistory=this.geometryHistory;this.rangeEdits=new AudacityRangeEdits(this);this.coreEdits=new AudacityCoreEdits(this);this.importHistory=new AudacityImportHistory(this);this.importView=new AudacityImportView(this).mount();this.importAudio=()=>this.importView.open();this.zeroCrossingView=new AudacityZeroCrossings(this);this.exportDialog=new AudacityExportDialog(this);this.projectSaveDialog=new AudacityProjectSaveDialog(this);this.tempoDialog=new AudacityTempoDialog(this);this.navigation=new AudacityNavigation(this);this.viewport=new AudacityViewport(this);this.loopRegion=new AudacityLoopRegion(this);this.loopTimeDialog=new AudacityLoopTimeDialog(this,this.loopRegion);this.patternSplits=new AudacityPatternSplits(this);this.patternClips=new AudacityPatternClips(this).mount();this.waveformRecovery=new WaveformRecovery(this).attach();this.save=()=>this.projectSaveDialog.save();this.buildMenus();window.addEventListener('blur',()=>{this.panGesture?.cancel();this.selectionGesture?.cancel();this.envelopeView.cancel();this.pencil?.cancel();this.clipGesture?.cancel();this.multiToolView?.cancel();this.groupMoves?.cancel();this.trackLayout?.cancel();});return this;
 }
 get tracks(){return timelineTracks(this.getProject());}
 duration(){return onScreen(this,()=>this.lastEnd());}
 lastEnd(){const p=this.getProject();return Math.max(0,...[...p.clips,...(p.audioClips||[])].map(c=>(c.start+c.length)*60/p.bpm));}
 beat(seconds){return seconds*this.getProject().bpm/60;}
 seconds(beats){return beats*60/this.getProject().bpm;}
 quantize(seconds){if(!this.snap)return Math.max(0,seconds);const grid=Number(document.querySelector('#au-snap-grid').value);return Math.max(0,Math.round(this.beat(seconds)/grid)*grid*60/this.getProject().bpm);}
 /** Sound Library row dropped on the tracks → registered as a pattern sample and placed on the timeline at
  * startSec (on laneId when the drop landed on an audio track): registerPatternSample, then
  * placePatternSampleOnTimeline, the same Studio API operations the other views use. */
 async placeLibrarySound(item,{startSec=0,laneId=null}={}){
  if(!this.engine.ready){if(this.engine.loading)throw new Error('Connecting the Freestyle engine… Edits unlock when the live session is ready.');return this.connect();}
  const handle=item?.register,ids=['track_id','audio_file_id','preset_pack_item_id','sound_pack_item_id','catalog_sound_id'];
  if(!item?.id||item.materializable===false||item.canAdd===false||!handle||typeof handle!=='object'||Array.isArray(handle)||Object.keys(handle).filter(key=>ids.includes(key)).length!==1)throw new Error('This library sound cannot be added to a project.');
  const projectId=this.getProject().cloud?.projectId||this.engine.projectId||this.getProject().id,name=String(item.name||'Sample').trim().slice(0,60)||'Sample',uid=()=>globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return takeTurn(this,name,async()=>{
   await this.engine.flush();this.engine.onStatus?.(`Adding ${name} to the sample pool…`);
   const unwrap=result=>{const data=result?.structuredContent??result;return data?.response??data?.data??data;};
   const registered=unwrap(await this.engine.session.call('register_pattern_sample',{project_id:projectId,...handle,...!handle.name?{name}:{},idempotency_key:uid()}));
   const audioFileId=registered?.audioFileId||registered?.sample?.audioFileId||registered?.audio_file_id||registered?.sample?.audio_file_id;
   if(!audioFileId)throw new Error('Freestyle registered the sound without returning its audioFileId.');
   if((this.getProject().cloud?.projectId||this.engine.projectId||this.getProject().id)!==projectId)throw new Error('The cloud project changed before the sound was placed.');
   return await this.placeRegisteredSound(projectId,{audioFileId,name},{startSec,laneId:this.savedLane(laneId)});
  },{show:this.newSound(name,{startSec,laneId,durationSec:item.durationSec??item.duration})});
 }
 /** The clip of a new sound before Freestyle has made it; its length is a guess when the library does not say it. */
 newSound(name,{startSec=0,laneId=null,durationSec}={}){
  return project=>{
   const lanes=project.cloud?.timelineLaneIds||[],lane=laneId||'pending-lane-'+(this.newLanes=(this.newLanes||0)+1),track=lanes.includes(lane)?lanes.indexOf(lane):freeRow(lanes);
   if(!lanes.includes(lane)&&project.cloud){const rows=[...lanes];rows[track]=lane;project.cloud.timelineLaneIds=rows;project.channels.push({id:lane,laneId:lane,type:'audio',name});}
   project.audioClips.push({id:'pending-sound-'+(this.newSounds=(this.newSounds||0)+1),pending:true,name,track,laneId:lane,start:this.beat(Math.max(0,Number(startSec)||0)),length:this.beat(Number(durationSec)>0?Number(durationSec):2),offset:0,cloudRaw:{name}});
  };
 }
 /** An empty track before Freestyle has made it. */
 newLane(name){return project=>{const lanes=project.cloud?.timelineLaneIds||[],lane='pending-lane-'+(this.newLanes=(this.newLanes||0)+1);if(!project.cloud)return;const rows=[...lanes];rows[freeRow(rows)]=lane;project.cloud.timelineLaneIds=rows;project.channels.push({id:lane,laneId:lane,type:'audio',name});};}
 /** Selects the track that was added last, as Audacity does. */
 showNewestTrack(){onScreen(this,()=>{const track=this.tracks.find(row=>row.laneId==='pending-lane-'+this.newLanes)||this.tracks.reduce((last,row)=>!last||row.index>last.index?row:last,null);if(!track)return;this.selectedTracks=new Set([track.index]);this.focusedTrack=track.index;this.selectedClip=null;this.paintSelection();});}
 /** The lane Freestyle made for one that was shown before. */
 savedLane(id){return typeof id==='string'&&id.startsWith('pending-')?this.layers.lane(id):id;}
 /** A sound that is in the project's sample pool: its clip at startSec, on laneId or on a new track. */
 async placeRegisteredSound(projectId,{audioFileId,name},{startSec=0,laneId=null}={}){
   this.engine.onStatus?.(`Placing ${name} on the timeline…`);const uid=()=>globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`,unwrap=result=>{const data=result?.structuredContent??result;return data?.response??data?.data??data;};
   const request={audio_file_id:audioFileId,startMs:Math.max(0,Math.round((Number(startSec)||0)*1000)),name,...laneId?{laneId}:{}};
   let raw;for(let attempt=0;;attempt++)try{raw=await this.engine.session.call('place_pattern_sample_on_timeline',{project_id:projectId,...request,idempotency_key:uid()});break;}
   // Something else was saved in between: nothing was placed, so it is placed again on the project as it is now.
   catch(error){if(attempt>=3||Number(error?.status)!==412||error.operationUncertain===true)throw error;await this.engine.refresh();}
   const placed=unwrap(raw);
   // Undo: hand the server's Undo receipt to the pattern-clips history (the same sample-place entry the rack records).
   if(!this.patternClips?.controller?.recordSamplePlace?.(projectId,request,placed))this.engine.onStatus?.(`${name} placed; Freestyle returned no Undo receipt for it.`);
   await this.engine.refresh();this.engine.onStatus?.(`${name} placed on the timeline.`);return placed;
 }
 /** + in the sound library: at the cursor, on the first audio track without a clip, else on a new track. */
 async addRegisteredSound({projectId,source,retry=false}){
  const startSec=this.selection.start;
  // A try before this one can have placed the clip without a confirmation.
  if(retry){await this.engine.refresh();if((this.getProject().audioClips||[]).some(clip=>(clip.audioFileId??clip.cloudRaw?.audioFileId)===source.audioFileId))return;}
  return takeTurn(this,String(source.name||'Sample'),()=>{
  const free=this.tracks.find(track=>typeof track.laneId==='string'&&track.laneId&&track.channel?.type==='audio'&&!track.channel.patternSource&&!track.clips.length);
  return this.placeRegisteredSound(projectId,{audioFileId:source.audioFileId,name:String(source.name||'Sample').trim().slice(0,60)||'Sample'},{startSec,laneId:free?.laneId||null});
  });
 }
 async run(fn){try{return await onScreen(this,fn);}catch(e){if(e.name!=='AbortError')this.onError(e);}}
 async action(name,args,options={}){
  if(!this.engine.ready){if(this.engine.loading)throw new Error('Connecting the Freestyle engine… Edits unlock when the live session is ready.');return this.connect();}
  return takeTurn(this,name.replaceAll('_',' '),async()=>{
   args={...args,...args.track_id?{track_id:this.savedLane(args.track_id)}:{}};await this.engine.flush();this.engine.onStatus('Sending '+name.replaceAll('_',' ')+' to Freestyle…');
   await this.engine.session.action(name,args,options);this.verifyTrackAction(name,args);this.engine.onStatus('Saved in Freestyle.');
  },{show:this.trackPicture(name,args),alone:name!=='remove_track'});
 }
 /** What a track command does to the picture. */
 trackPicture(name,{track_id:id,label}){
  const lane=project=>(project.cloud?.timelineLaneIds||[]).indexOf(id),mine=channel=>(channel.laneId||channel.cloudTrackId||channel.id)===id;
  if(name==='rename_track')return project=>{for(const channel of project.channels)if(mine(channel))channel.name=label;if(lane(project)>=0)project.trackNames={...project.trackNames,[lane(project)]:label};};
  if(name==='remove_track')return project=>{const at=lane(project);if(at>=0)project.cloud.timelineLaneIds[at]=null;project.channels=project.channels.filter(channel=>!mine(channel));project.clips=project.clips.filter(clip=>clip.laneId!==id);project.audioClips=project.audioClips.filter(clip=>clip.laneId!==id);};
  return null;
 }
 /** An edit of clips on the timeline: `change(project)` shows at once and is saved in its turn. */
 change(label,change,{select=null,from=null}={}){
  if(!this.engine.ready)return Promise.resolve(this.edit(()=>change(this.getProject())));
  return takeTurn(this,label,async()=>{if(this.edit(()=>change(this.getProject()))===false)return false;await this.engine.flush?.();await this.patternClips?.controller?.recorded?.();return true;},{show:change,select,from,step:'geometry',or:'patternClips'});
 }
 /** The clip of `project` that one on screen stands for. */
 clipIn(project,shown){const clip=this.layers.find(shown,project);if(!clip)throw new Error('This clip was changed or removed meanwhile, so the edit was not made.');return clip;}
 async cloudTool(name,args,shown=null){
  if(!this.engine.ready)return this.connect();
  return takeTurn(this,'Clip appearance',async()=>{
   if(shown)args={...args,clip_id:(({cloudId,id})=>cloudId||id)(this.clipIn(this.getProject(),shown))};
   await this.engine.flush();await this.engine.session.call(name,{...args,project_id:this.historyScope()});await this.engine.refresh();
   const actual=(this.getProject().audioClips||[]).find(c=>(c.cloudId||c.id)===args.clip_id);
   if(name==='set_clip_appearance'){
    if(!actual)throw new Error('The clip is no longer present in the refreshed cloud project.');
    if(args.color!==undefined&&this.clipColor(actual)?.toLowerCase()!==args.color.toLowerCase())throw new Error('Freestyle accepted the color change, but its refreshed clip metadata does not match.');
    if(args.name!==undefined&&this.clipName(actual)!==args.name)throw new Error('Freestyle accepted the name change, but its refreshed clip metadata does not match.');
   }
   this.engine.onStatus('Cloud clip appearance updated');
  },{alone:true,show:shown&&(project=>{const clip=this.clipIn(project,shown);clip.cloudRaw={...clip.cloudRaw,...args.name!==undefined?{nameOverride:args.name}:{},...args.color!==undefined?{colorOverride:args.color}:{},...args.clear_name?{nameOverride:undefined}:{},...args.clear_color?{colorOverride:undefined}:{}};})});
 }
 clipName(clip){const raw=clip.cloudRaw||{};return raw.nameOverride??(Number(raw.identityVersion)>=2?raw.trackName:undefined)??clip.name??raw.name??this.getProject().patterns.find(p=>p.id===clip.patternId)?.name??'Audio';}
 clipColor(clip){const color=clip.cloudRaw?.colorOverride;return typeof color==='string'&&/^#[0-9a-f]{6}$/i.test(color)?color:null;}
 renameClip(clip){if(clip.cloudRaw?.isBacking===true)return this.onError(new Error(BACKING_NOT_EDITABLE));if(clip.patternId)return this.textDialog('Rename Clip','Name',this.clipName(clip),name=>this.run(()=>this.change('Rename clip',project=>{this.clipIn(project,clip).name=name;})));this.textDialog('Rename Clip','Name',this.clipName(clip),name=>this.run(()=>this.cloudTool('set_clip_appearance',{clip_id:clip.cloudId||clip.id,name},clip)));}
 clipAppearance(clip){if(clip.patternId)return this.renameClip(clip);const color=this.clipColor(clip)||'#a8bce4',d=this.dialog('Clip appearance',`<form><label>Clip name</label><input name="name" maxlength="255" value="${esc(this.clipName(clip))}"><label>Clip color</label><input name="color" type="color" value="${/^#[0-9a-f]{6}$/i.test(color)?color:'#a8bce4'}"><button type="submit" class="primary">Apply</button><button type="button" data-clear>Use original name and color</button></form>`);d.querySelector('form').onsubmit=e=>{e.preventDefault();const name=d.querySelector('[name=name]').value,color=d.querySelector('[name=color]').value;d.close();this.run(()=>this.cloudTool('set_clip_appearance',{clip_id:clip.cloudId||clip.id,name,color},clip));};d.querySelector('[data-clear]').onclick=()=>{d.close();this.run(()=>this.cloudTool('set_clip_appearance',{clip_id:clip.cloudId||clip.id,clear_name:true,clear_color:true},clip));};}
 trackSolo(track){return !!track?.channel?.solo||!!(track?.clips.length&&track.clips.every(c=>c.cloudRaw?.soloed||c.cloudRaw?.solo));}
 verifyTrackAction(name,args){const tracks=this.tracks,t=tracks.find(t=>t.laneId===args.track_id),c=t?.channel;if(name==='set_track_muted'&&t){const actual=!!c?.mute||(this.getProject().mutedTracks||[]).includes(t.index);if(actual!==args.muted)throw new Error('Freestyle acknowledged the mute command, but its refreshed track state does not match.');}if(name==='set_track_soloed'&&t&&this.trackSolo(t)!==args.soloed)throw new Error('Freestyle acknowledged Solo, but its refreshed track state does not match.');}
 seek(seconds){this.engine.seek(this.beat(seconds));this.tick();}
 moveCursor(seconds,{extend=false}={}){const at=Math.max(0,Number(seconds)||0);this.selection=extend?{start:Math.min(at,this.selection.start),end:Math.max(at,this.selection.end)}:{start:at,end:at};this.paintSelection();const x=this.timeToX(at),width=this.viewWidth();if(x<0)this.setLeftSec(at);else if(width>0&&x>width)this.setLeftSec(Math.max(0,at-width/this.scale/2));this.seek(this.selection.start);}
 showExport(){return this.exportDialog.open();}
 waveformOptions(clip){return waveformVisualOptions(this,clip);}
 channelLayoutForClip(clip){return this.trackLayout?.layoutForClip(clip)??null;}
 showPreferences(section='tracks'){if(this.amplitudeView?.active||this.amplitudeView?.blocked())throw new Error('Finish the current edit or gesture before opening Preferences.');return this.displayPreferences.open(section);}
 toggleDisplayPreference(key){if(!['showClipping','advancedVerticalZoom'].includes(key))throw new Error('Choose a display option.');if(this.amplitudeView?.active||this.amplitudeView?.blocked())throw new Error('Finish the current edit or gesture before changing display options.');const current=this.displayPreferences.get();return this.displayPreferences.set({[key]:!current[key]});}
 displayPreferencesChanged(next,previous){this.amplitudeView?.preferencesChanged(next,previous);this.refreshMeterDisplay();}
 refreshMeterDisplay(){
  const range=this.displayPreferences?.get?.()?.defaultDbRange??60;
  for(const scale of this.header?.querySelectorAll('.au-meter-scale')||[]){
   const labels=scale.querySelector('.au-meter-labels');if(!labels)continue;const width=scale.clientWidth||scale.getBoundingClientRect().width||255,key=range+':'+width;if(labels.dataset.renderKey===key)continue;labels.dataset.renderKey=key;labels.replaceChildren();
   const ticks=meterRulerTicks(width,range).ticks,entries=[];
   for(const tick of ticks){const mark=scale.ownerDocument.createElement('span');mark.className='au-meter-tick';mark.style.left=tick.x+'px';const text=scale.ownerDocument.createElement('span');text.textContent=tick.label;text.style.transform=tick.x===0?'none':tick.x>=Math.floor(width)-1?'translateX(-100%)':'translateX(-50%)';mark.append(text);labels.append(mark);entries.push({tick,mark,text});}
   const placed=[];
   for(const entry of entries.sort((a,b)=>b.tick.priority-a.tick.priority||a.tick.x-b.tick.x)){
    const textWidth=entry.text.getBoundingClientRect().width||entry.tick.label.length*4.5,left=entry.tick.x===0?0:entry.tick.x>=Math.floor(width)-1?width-textWidth:entry.tick.x-textWidth/2;
    if(placed.some(box=>left<box.right+3&&left+textWidth>box.left-3))entry.text.remove();else placed.push({left,right:left+textWidth});
   }
  }
  const output=this.header?.querySelector('#au-output-meter');if(output){const value=this.engine.getLevel?.('master')??0;output.style.width=meterLevelPercent(Math.max(0,value),range)+'%';}
 }
 historyScope(){const p=this.getProject();return p.cloud?.projectId||p.id;}
 cloudContext(){const e=this.engine;return JSON.stringify([this.historyScope(),e.projectId,e.ready,e.loading,e.session?.projectId,e.session?.trackId,e.loadVersion||0,e.session?.contextVersion||0]);}
 ownedView(kind){const views={geometry:this.geometryHistory,range:this.rangeEdits,move:this.groupMoves,pattern:this.patternSplits,envelope:this.envelopeView,clipboard:this.clipboard,import:this.importHistory,pencil:this.pencil,region:this.regionEffects,clipMute:this.clipMute,mix:this.mixView,plugins:this.pluginHistory,automation:this.automationStore,patternClips:this.patternClips};if(!Object.hasOwn(views,kind))throw new Error('Unknown owned cloud edit history.');return views[kind];}
 ownedViews(){return [this.geometryHistory,this.rangeEdits,this.patternSplits,this.groupMoves,this.envelopeView,this.clipboard,this.lanePan,this.clipMute,this.mixView,this.pluginHistory,this.importHistory,this.pencil,this.regionEffects,...(this.automationStore?[this.automationStore]:[]),this.patternClips];}
 assertOwnedEditsSettled({except}={}){this.engine.session?.assertNoInProgressWrites?.();if(this.pencil?.active)throw new Error('Finish or cancel the sample drawing before another edit or playback.');const id=this.historyScope();if(this.ownedViews().filter(view=>!except||view!==this.ownedView(except)).some(view=>view?.uncertain?.(id)||view?.unverified?.(id)))throw new Error('Verify or recover the pending cloud edit before making another edit.');}
 ownedHistoryReconciled(kind,record){const direction=record?.direction,id=record?.entry?.context?.projectId;if(!['undo','redo'].includes(direction)||!id)throw new Error('A reconciled history action needs its direction and captured project.');this.reconciledHistoryRecords??=new WeakSet();if(this.reconciledHistoryRecords.has(record))return;const from=this.ownedStack(direction==='undo'?this.ownedHistoryPast:this.ownedHistoryFuture,id),to=this.ownedStack(direction==='undo'?this.ownedHistoryFuture:this.ownedHistoryPast,id);if(from.at(-1)!==kind)throw new Error('The reconciled cloud action no longer matches chronological history. Keep its receipt for inspection.');from.pop();to.push(kind);this.reconciledHistoryRecords.add(record);}
 envelopeHistoryReconciled(record){return this.ownedHistoryReconciled('envelope',record);}
 clipboardHistoryReconciled(record){return this.ownedHistoryReconciled('clipboard',record);}
 recordOwnedHistory(kind,id=this.historyScope()){this.steps.record(this.step&&(this.step.kind===kind||this.step.or===kind)?this.step:null);this.ownedStack(this.ownedHistoryPast,id).push(kind);this.ownedStack(this.ownedHistoryFuture,id).length=0;for(const view of this.ownedViews()){const future=view?.future?.get(id);if(future)future.length=0;}}
 registerEnvelopeHistory(entry){if(!entry?.context?.projectId)throw new Error('A verified envelope history entry needs its captured project.');this.envelopeHistoryRegistered??=new WeakSet();if(this.envelopeHistoryRegistered.has(entry))return;this.envelopeHistoryRegistered.add(entry);this.recordOwnedHistory('envelope',entry.context.projectId);}
 ownedStack(map,id=this.historyScope()){if(!map.has(id))map.set(id,[]);return map.get(id);}
 async zeroCrossings(){if(this.waveformSupported!==true||this.capabilityContext&&this.capabilityContext!==this.cloudContext())throw new Error('Refresh the connected Freestyle waveform tools before selecting at zero crossings.');const result=await this.zeroCrossingView.adjust();this.engine.onStatus?.(result.changed?'Selection adjusted at zero crossings.':'Selection unchanged.');return result;}
 async reconcileRange(){return takeTurn(this,'Verify last audio edit',()=>this.reconcileTurn(),{settled:false,alone:true});}
 async reconcileTurn(){if(this.engine.session?.hasInProgressWrite?.()){const record=await this.engine.session.verifyInProgressWrite();this.engine.onStatus?.(record.refreshError?'Original cloud write completed; live state refresh still needs verification: '+record.refreshError:'Original cloud write verified with its retained request and key.');return record;}if(this.geometryHistory?.uncertain()||this.geometryHistory?.unverified())return this.geometryHistory.reconcile();if(this.pencil?.uncertain()||this.pencil?.unverified())return this.pencil.reconcile();if(this.regionEffects?.uncertain()||this.regionEffects?.unverified())return this.regionEffects.reconcile();if(this.importHistory?.uncertain()||this.importHistory?.unverified())return this.importHistory.reconcile();if(this.lanePan?.uncertain()||this.lanePan?.unverified())return this.lanePan.reconcile();if(this.clipMute?.uncertain())return this.clipMute.reconcile();if(this.clipboard?.uncertain?.()||this.clipboard?.unverified?.()){const result=await this.clipboard.reconcile();if(['applied-unverified','uncertain'].includes(result?.status))throw new Error(result.error||'The clipboard edit is still uncertain or unverified. Its receipts are retained; no command was retried.');return result;}if(this.envelopeView?.unverified?.()||this.envelopeView?.uncertain?.())return this.envelopeView.reconcile();if(this.groupMoves?.unverified()||this.groupMoves?.uncertain())return this.groupMoves.reconcile();if(!this.rangeEdits.unverified()&&!this.rangeEdits.uncertain()){this.engine.onStatus?.('No audio edit is waiting for verification.');return null;}const result=await this.rangeEdits.reconcile();if(result.record.status==='applied-unverified')throw new Error(result.record.refreshError||'The audio edit still needs a matching canonical checkpoint.');this.engine.onStatus?.('The saved audio edit is verified.');return result;}
 /** A part that takes no turn of its own: its new step is found when it is done. */
 async ownedEdit(kind,action){const id=this.historyScope(),view=this.ownedView(kind),before=view.past.get(id)?.length||0;try{return await action();}finally{if((view.past.get(id)?.length||0)>before)this.recordOwnedHistory(kind,id);}}
 clipboardEdit(operation){if(!['cut','copy','paste'].includes(operation))throw new Error('Choose Cut, Copy or Paste.');if(this.patternClips?.handlesClipboard(operation))return this.patternClips.clipboardEdit(operation);if(operation!=='paste')this.lastClipboardKind='audio';if(!this.clipboard)throw new Error('The audio clipboard controller is unavailable. Reload the workspace.');return this.clipboard[operation]();}
 rangeReady(){if(!this.rangeSupported||this.capabilityContext&&this.capabilityContext!==this.cloudContext())throw new Error('Refresh the connected Freestyle tools before editing an audio range.');}
 rangeEdit(operation,options={}){this.rangeReady();return this.rangeEdits.edit(operation,options);}
 async refreshCloudCapabilities({force=false}={}){
  const scope=this.historyScope(),readable=typeof this.engine.canonicalReadable==='function'?this.engine.canonicalReadable(scope):this.engine.ready&&!this.engine.loading&&this.engine.projectId===scope,key=readable?scope:'',context=this.cloudContext(),load=JSON.stringify([key,this.engine.loadVersion||0,this.engine.session?.contextVersion||0,this.engine.session?.trackId]);if(!key){this.capabilityGeneration=(this.capabilityGeneration||0)+1;this.waveformSupported=false;this.rangeSupported=false;this.regionEffectsSupported=false;this.crossTrackPasteSupported=false;this.clipMuteSupported=false;this.waveformReadBucketLimit=100;this.waveformIndependentOfNative=false;this.pencil?.setCapabilities(null);this.updateDrawTool();this.capabilityProject=null;this.capabilityContext=null;this.capabilityRequest=null;this.capabilityFailed=false;return;}
  if(!force&&this.capabilityProject===key&&this.capabilityContext===context)return this.capabilityFailed?null:this.capabilityRequest;
  // Connecting → ready in the same load keeps the capabilities (and waveform reads) adopted at first paint.
  if(!force&&this.capabilityProject===key&&this.capabilityLoad===load&&this.capabilityData&&!this.capabilityFailed){this.capabilityContext=context;return this.capabilityRequest;}
  const generation=this.capabilityGeneration=(this.capabilityGeneration||0)+1,current=()=>generation===this.capabilityGeneration&&context===this.cloudContext();
  this.capabilityProject=key;this.capabilityContext=context;this.capabilityLoad=load;this.capabilityData=null;this.capabilityFailed=false;this.waveformSupported=false;this.rangeSupported=false;this.regionEffectsSupported=false;this.crossTrackPasteSupported=false;this.clipMuteSupported=false;this.waveformReadBucketLimit=100;this.waveformIndependentOfNative=false;this.pencil?.setCapabilities(null);this.updateDrawTool();
  this.capabilityRequest=(async()=>{const response=await bridgeFetch('modesty-bridge:/tools?refresh=1');if(!current())return;if(!response.ok)throw new Error('Could not refresh Freestyle tool contracts.');const data=await response.json();if(!current())return;
   if(data.connected!==true||data.source!=='live'||!Array.isArray(data.tools))throw new Error('Connect Freestyle to discover its authoritative tool contracts.');
   const names=new Set(data.tools.map(t=>t.name));this.crossTrackPasteSupported=data.transport==='studio-api-v1'&&data.features?.crossTrackPaste===true;this.clipMuteSupported=data.transport==='studio-api-v1'&&data.tools.some(tool=>tool.name==='setClipMuted'&&tool.operationId==='setClipMuted');this.waveformReadBucketLimit=data.transport==='studio-api-v1'&&Number.isSafeInteger(data.features?.waveformMaxBuckets)?Math.max(100,Math.min(8192,data.features.waveformMaxBuckets)):100;this.waveformSupported=names.has('get_clip_waveform');this.waveformIndependentOfNative=data.transport==='studio-api-v1'&&data.features?.waveformIndependentOfNative===true&&data.tools.some(tool=>tool.name==='get_clip_waveform'&&tool.operationId==='getClipWaveform'&&tool.schemaSource==='studio-openapi'&&tool.transport==='studio-api-v1'&&tool.annotations?.readOnlyHint===true);this.rangeSupported=names.has('edit_time_range')&&names.has('apply_clip_batch');this.regionEffectsSupported=['list_region_effects','preview_region_effect','apply_effect_to_region','get_region_effect_job'].every(name=>names.has(name));this.regionEffects?.prefetch?.();this.pencil?.setCapabilities(data);this.updateDrawTool();this.envelopeView?.adoptAutomationCapabilities?.(data);this.capabilityData=data;this.waveformView?.reload();this.renderWindow();return data;
  })();try{return await this.capabilityRequest;}catch(error){if(!current())return;this.capabilityFailed=true;throw error;}
 }
 async history(direction){
  if(!['undo','redo'].includes(direction))throw new Error('Choose Undo or Redo.');
  if(this.clipGesture||this.selectionGesture?.active||this.loopRegion?.active||this.viewport?.pinDrag||this.groupMoves?.active||this.pencil?.active)throw new Error('Finish the current gesture first.');
  // It shows at once and is saved after the edits before it. When the edit it is for was refused, there is nothing to take back: an older
  // one stays as it is.
  const step=this.steps.take(direction);pickCopy(this,step,direction);const shown=this.layers.lay(step?.[direction]),listed=step?.chain?.[direction]?.(),mark=selectionMark(this);mark.set(step?.selection?.[direction]);
  return takeTurn(this,direction==='undo'?'Undo':'Redo',async()=>{if(step?.recorded===false)return false;const before=step?this.layers.asItIs():null,result=await this.historyTurn(direction);redrawStep(this,step,direction,before);return result;},{settled:false}).then(result=>{shown();listed?.();return result;},error=>{pickCopy(this,step,direction==='undo'?'redo':'undo');shown();listed?.();mark.back();this.steps.giveBack(direction,step);throw error;});
 }
 async historyTurn(direction){
  const context=this.cloudContext();this.envelopeView?.cancel();if(this.envelopeView)await this.envelopeView.controller.saveQueue;
  await this.engine.flush();if(context!==this.cloudContext())throw new Error('The cloud context changed while pending clip edits were saved.');const id=this.historyScope();if(this.ownedViews().some(view=>view?.uncertain?.(id)||view?.unverified?.(id)))throw new Error('A cloud edit receipt is uncertain or unverified. Inspect canonical state before applying history.');
  const from=this.ownedStack(direction==='undo'?this.ownedHistoryPast:this.ownedHistoryFuture),to=this.ownedStack(direction==='undo'?this.ownedHistoryFuture:this.ownedHistoryPast),owner=from.at(-1);
  if(owner){const view=this.ownedView(owner);if(!await view.history(direction))throw new Error('The latest cloud edit has no verified history receipt.');from.pop();to.push(owner);return;}
  for(const view of [this.geometryHistory,this.pencil,this.regionEffects,this.importHistory,this.clipboard,this.envelopeView,this.groupMoves,this.rangeEdits,this.patternSplits])if(await view?.history?.(direction))return;await this[direction]();if(this.envelopeView)await this.envelopeView.reload();
 }
 // A pending Pause is an intent, not an acknowledged transport state. Keep its
 // scope until completion so a delayed response cannot revive an old project.
 currentPauseIntent(){const intent=this.pauseIntent;if(!intent)return null;if(intent.context!==this.cloudContext()||(Number.isFinite(intent.playVersion)&&intent.playVersion!==this.engine.playVersion)){this.cancelPauseIntent();this.paused=false;return null;}return intent;}
 cancelPauseIntent(){if(this.pauseIntent){this.pauseIntent.cancelled=true;this.pauseIntent.resume=false;this.pauseIntent=null;}}
 async play({fromStartOnly=false,once=false}={}){const pending=this.currentPauseIntent();if(pending){if(pending.phase==='pausing')pending.resume=true;this.tick();return {queued:true};}if(this.engine.playing||this.engine.playAttempt)return this.stop();if(this.groupMoves?.active)throw new Error('Finish the current gesture first.');if(this.playWish){/* pressed again: taken back */this.playWish=null;this.engine.onStatus?.('');this.tick();return;}if(this.editQueue?.busy||this.playWaits){this.engine.onStatus?.('Playing as soon as the last edit is saved…');const wish=this.playWish={},context=this.historyScope();this.tick();await(this.playWaits??=turnsDone(this).finally(()=>{this.playWaits=null;}));if(this.playWish!==wish||context!==this.historyScope())return;this.playWish=null;if(this.engine.playing||this.engine.playAttempt)return;}this.assertOwnedEditsSettled();let options=this.paused?{}:{startSeconds:this.selection.start,...!fromStartOnly&&this.selection.end>this.selection.start?{endSeconds:this.selection.end}:{}};if(once&&!this.paused&&this.selection.end===this.selection.start){const loop=this.loopRegion?.bounds();if(loop?.enabled){if(!Number.isFinite(loop.start)||!Number.isFinite(loop.end)||loop.start<0||loop.end<=loop.start)throw new Error('Wait for the cloud loop bounds before playing the loop once.');options={startSeconds:loop.start,endSeconds:loop.end};}}await this.engine.play(this.getProject(),'song',options);this.paused=false;this.tick();}
 async togglePause(){
  const pending=this.currentPauseIntent();if(pending?.phase==='pausing'){pending.resume=!pending.resume;this.tick();return {queued:pending.resume};}
  if(pending){this.cancelPauseIntent();this.paused=false;}
  if(this.engine.playing||this.engine.playAttempt){
   const intent={context:this.cloudContext(),phase:'pausing',resume:false};this.pauseIntent=intent;
   try{
    const pause=this.engine.pause();intent.playVersion=this.engine.playVersion;this.tick();await pause;
    if(this.currentPauseIntent()!==intent)return;
    this.paused=true;
    if(intent.resume){
     this.assertOwnedEditsSettled();intent.phase='resuming';this.tick();
     intent.playVersion=undefined;const resume=this.engine.play(this.getProject(),'song');intent.playVersion=this.engine.playVersion;await resume;
     if(this.currentPauseIntent()!==intent)return;this.paused=false;
    }
    this.pauseIntent=null;this.tick();
   }catch(error){if(this.currentPauseIntent()!==intent)return;this.cancelPauseIntent();this.tick();throw error;}
  }else if(this.paused){
   const context=this.cloudContext();this.assertOwnedEditsSettled();const resume=this.engine.play(this.getProject(),'song'),version=this.engine.playVersion;await resume;
   if(context!==this.cloudContext()||version!==this.engine.playVersion)return;this.paused=false;this.tick();
  }else this.tick();
 }
 /** Another Studio view is shown: nothing that waits here may start there, neither Play nor Record. */
 async suspend(){this.playWish=null;const pending=this.currentPauseIntent();if(pending)pending.resume=false;await this.recordingView?.toggle({end:true});}
 async stop(){this.playWish=null;this.cancelPauseIntent();const context=this.cloudContext();if(this.recordingView?.ending){await this.record({end:true});if(context!==this.cloudContext())return;this.paused=false;this.tick();return;}if(this.engine.recorder?.recording)await this.record();await this.engine.stop();if(context!==this.cloudContext())return;this.paused=false;this.tick();}
 updateDrawTool(){const button=this.header?.querySelector('#au-draw');if(button){const enabled=this.pencil?.available()===true;button.disabled=!enabled;button.setAttribute('aria-disabled',String(!enabled));button.title=enabled?'Draw Tool (F3)':'Draw Tool (F3) — connect cloud sample editing';}if(this.tool==='draw'&&this.pencil?.available()!==true)this.setTool('select');}
 setTool(tool){if(tool==='draw'&&this.pencil?.available()!==true)throw new Error('The Draw Tool needs the live cloud sample-edit tools. Refresh cloud editing capabilities.');if(!['select','envelope','draw','zoom','multi'].includes(tool))throw new Error('Choose an available editing tool.');this.selectionGesture?.cancel();this.clipGesture?.cancel();this.pencil?.cancel();this.multiToolView?.cancel();this.groupMoves?.cancel();this.trackLayout?.cancel();if(this.envelopeView?.active)this.envelopeView.cancel();this.tool=tool;for(const id of ['select','envelope','draw','zoom','multi']){const button=document.querySelector('#au-'+id);button?.classList.toggle('active',id===tool);button?.setAttribute('aria-pressed',String(id===tool));}this.root.dataset.tool=tool;for(const lane of this.root.querySelectorAll('.au-lane')){delete lane.dataset.multiAction;delete lane.dataset.pencilReady;delete lane.dataset.pencilHint;lane.style.removeProperty('cursor');}this.envelopeView?.sync();}
 finishDeferredRender(){if(this.deferredRender){this.deferredRender=false;this.windowCaptureDirty=false;this.render();}else if(this.windowCaptureDirty){this.windowCaptureDirty=false;this.scheduleWindow();}}
 /** Something was laid over the picture or taken away: new clips show the waveform of the clip they come from. */
 paintLayers(){
  if(!this.root)return;for(const clip of this.layers.coming)if(clip.waveSource)this.waveformView?.aliasSource?.(clip.id,clip.waveSource);
  if(this.selectedClip)this.selectedClip=this.layers.known(this.selectedClip);this.render();
 }
 render(){this.mixView?.adoptLocal();return onScreen(this,()=>this.paintAll());}
 paintAll(){
  if(this.pencil?.deferRender())return;
  if(this.groupMoves?.deferRender())return;
  if(this.mixView?.deferRender())return;
  if(this.trackLayout?.deferRender())return;
  if(this.multiToolView?.active)this.multiToolView.cancel();
  if(this.amplitudeView?.deferRender())return;
  if(this.envelopeView?.active||this.clipGesture){const activeProject=this.getProject().cloud?.projectId||this.getProject().id;if(activeProject===this.loadedProjectId){this.deferredRender=true;return;}this.envelopeView?.cancel();this.clipGesture?.cancel();}
  if(this.loopRegion?.active){if(this.loopRegion.valid(this.loopRegion.active.context)){this.loopRegion.deferredRender=true;return;}this.loopRegion.cancel();}
  if(this.selectionGesture?.deferRender())return;
  const p=this.getProject(),tracks=this.tracks;const projectId=p.cloud?.projectId||p.id;this.viewport?.adoptProject(projectId);this.mixView?.ensure();if(!tracks.some(t=>t.index===this.focusedTrack))this.focusedTrack=tracks.find(t=>this.selectedTracks.has(t.index))?.index??tracks[0]?.index;if(this.selectedClip){const c=this.layers.standIn(this.selectedClip,p);if(c)this.selectedClip=c.id;if(c?!this.selectedTracks.has(c.track):!this.layers.coming.some(row=>row.id===this.selectedClip))this.selectedClip=null;}document.querySelector('#au-title').textContent=p.title;this.tempoField.show(p.bpm);document.querySelector('#au-tempo').title=projectTempoHint(p.bpmSource,p.bpm);document.querySelector('#au-tempo').dataset.bpmSource=p.bpmSource||'';document.querySelector('#au-playback-level').value=p.master??1;
  const width=this.viewWidth();this.updateScrollGeometry();
  document.querySelector('#au-ruler').innerHTML='<div class="au-ruler-gutter"><button id="au-timeline-options" title="Timeline options">⚙</button></div><div class="au-ruler-time"><div class="au-ruler-labels" aria-hidden="true"></div></div>';
  this.renderRulerLabels();
  document.querySelector('#au-timeline-options').onclick=()=>this.menuAt(document.querySelector('#au-timeline-options'),[...this.loopRegion.menuItems(),null,...this.viewport.menuItems(),null,['Fit project to width','⌘F',()=>this.fit(false)],['Fit selection to width','⌘E',()=>this.fit(true)],['Scroll to selection','',()=>this.setLeftSec(this.selection.start)]]);
  this.loopRegion?.mount();
  const container=document.querySelector('#au-tracks');container.innerHTML=tracks.map(track=>this.trackHtml(track,width)).join('')||`<div class="au-empty"><strong>No audio tracks</strong><p>${this.engine.ready?'Import audio or add a cloud track to begin.':'Connect a Freestyle project to begin.'}</p><button id="au-empty-action">${this.engine.ready?'Import Audio…':'Connect Freestyle…'}</button></div>`;
  container.querySelector('#au-empty-action')?.addEventListener('click',()=>this.engine.ready?this.importAudio():this.connect());
  for(const row of container.querySelectorAll('.au-track'))this.bindTrack(row,tracks.find(t=>String(t.index)===row.dataset.track));
  this.viewport?.restoreScrollPosition();this.paintSelection();this.tick();this.envelopeView?.sync();this.waveformView?.sync();this.amplitudeView?.sync();this.syncChannelDividers();this.effectsPanel?.sync();this.recordingView?.sync();
 }
 renderRulerLabels(){
  const ruler=this.root?.querySelector('.au-ruler-time'),labels=ruler?.querySelector('.au-ruler-labels');if(!labels)return;
  const result=rulerLabels({scale:this.scale,leftSec:this.leftSec,scrollLeft:0,width:Math.max(1,this.viewWidth())});
  labels.innerHTML=result.labels.map(label=>`<span class="au-ruler-tick" style="left:${label.x}px;--au-tick-x:${label.x}px" data-seconds="${label.seconds}">${label.text}</span>`).join('');
  const minorPx=result.minor*this.scale,phase=((this.leftSec%result.minor)+result.minor)%result.minor;ruler.style.backgroundSize=minorPx+'px 7px';ruler.style.backgroundPositionX=(-phase*this.scale)+'px';
 }
 viewWidth(){return Math.max(1,(this.scroll.clientWidth||1000+TRACK_GUTTER_PX)-TRACK_GUTTER_PX);}
 timeToX(seconds){return (seconds-this.leftSec)*this.scale;}
 xToTime(x){return this.leftSec+x/this.scale;}
 updateScrollGeometry(){
  if(!this.scroll)return;const width=this.viewWidth();this.scrollGeometry=virtualScrollGeometry({duration:this.scrollEndSec(width),leftSec:this.leftSec,scale:this.scale,width});
  this.timeline.style.width=(TRACK_GUTTER_PX+width)+'px';const content=this.root.querySelector('#au-scroll-content');if(content)content.style.width=(TRACK_GUTTER_PX+this.scrollGeometry.contentWidth)+'px';this.timeline.style.minHeight=this.scroll.clientHeight+'px';
  this.scroll.scrollLeft=this.scrollGeometry.scrollLeft;this.scrollRailPx=this.scroll.scrollLeft;
  for(const lane of this.root.querySelectorAll('.au-lane'))lane.style.width=width+'px';
 }
 /** Audacity FixScrollbars: horizontal range = max(tracks end, selection end) + half a screen. */
 scrollEndSec(width=this.viewWidth()){const visible=width/this.scale,last=Math.max(this.duration(),Number(this.selection?.end)||0);return Math.max(visible,last+visible/2);}
 /** User wheel scrolling stops at the Audacity limit; never jumps back when playback-follow already went further. */
 wheelLeftSec(next){const width=this.viewWidth(),max=Math.max(0,this.scrollEndSec(width)-width/this.scale);return Math.max(0,next>this.leftSec?Math.min(next,Math.max(max,this.leftSec)):next);}
 setLeftSec(seconds,{render=true}={}){if(!Number.isFinite(seconds))return;this.leftSec=Math.max(0,seconds);this.updateScrollGeometry();if(render)this.scheduleWindow();this.paintCursors();}
 ensureTimelineWidth(){this.updateScrollGeometry();}
 scheduleWindow(){if(this.windowFrame!=null)return;this.windowFrame=requestAnimationFrame(()=>{this.windowFrame=null;this.renderWindow();});}
 renderWindow(){return onScreen(this,()=>this.paintWindow());}
 paintWindow(){
  this.renderRulerLabels();if(this.groupMoves?.active){this.paintGroupMovePreview();this.paintSelection();this.paintCursors();return;}this.paintGroupMovePreview();const tracks=this.tracks;
  for(const row of this.root.querySelectorAll('.au-track')){
   const track=tracks.find(t=>String(t.index)===row.dataset.track);if(!track)continue;const lane=row.querySelector('.au-lane'),wanted=new Map(track.clips.map(c=>[String(c.id),c]));
   for(const el of lane.querySelectorAll('.au-clip')){
    const clip=wanted.get(el.dataset.clip);wanted.delete(el.dataset.clip);if(this.clipGesture?.element===el)continue;
    const capturedGraph=this.envelopeView?.active?.graph,captured=!!capturedGraph&&el.contains(capturedGraph),html=clip&&this.clipHtml(clip,this.trackHeight(track));
    if(captured)this.windowCaptureDirty=true;
    if(!html){if(captured)el.style.visibility='hidden';else el.remove();continue;}
    const template=document.createElement('template');template.innerHTML=html;const fresh=template.content.firstElementChild;
    el.style.cssText=fresh.style.cssText;Object.assign(el.dataset,fresh.dataset);
    const body=el.querySelector('.au-clip-body'),freshBody=fresh.querySelector('.au-clip-body');
    if(captured){for(const child of [...body.childNodes])if(child!==capturedGraph)child.remove();body.insertAdjacentHTML('afterbegin',freshBody.innerHTML);}
    else body.innerHTML=freshBody.innerHTML;
    el.querySelector('.au-trim-left').hidden=fresh.querySelector('.au-trim-left').hidden;el.querySelector('.au-trim-right').hidden=fresh.querySelector('.au-trim-right').hidden;
   }
   for(const clip of wanted.values()){const html=this.clipHtml(clip,this.trackHeight(track));if(!html)continue;const template=document.createElement('template');template.innerHTML=html;const el=template.content.firstElementChild;lane.append(el);this.bindClip(el,clip,track);}
  }
  this.clipGesture?.repaint();this.paintSelection();this.loopRegion?.render();this.envelopeView?.sync();this.waveformView?.sync();this.amplitudeView?.sync();this.syncChannelDividers();this.recordingView?.sync();
 }
 paintGroupMovePreview(){
  for(const ghost of this.root.querySelectorAll('.au-group-move-preview'))ghost.remove();for(const el of this.root.querySelectorAll('[data-group-moving]')){delete el.dataset.groupMoving;el.style.opacity='';}
  const active=this.groupMoves?.active;if(!active?.plan)return;const clips=this.getProject().audioClips||[],width=this.viewWidth(),right=this.leftSec+width/this.scale;
  for(const after of active.plan.after){const clip=clips.find(item=>(item.cloudId||item.id)===after.id);if(!clip)continue;const el=[...this.root.querySelectorAll('.au-clip')].find(item=>item.dataset.clip===String(clip.id)),lane=el?.closest('.au-lane')??this.root.querySelector(`.au-lane[data-track="${clip.track}"]`);if(!lane)continue;if(el){el.dataset.groupMoving='true';el.style.opacity='.35';}
   const start=after.start_ms/1000,end=start+this.seconds(clip.length),left=Math.max(start,this.leftSec),endVisible=Math.min(end,right);if(endVisible<=left)continue;
   const ghost=lane.ownerDocument.createElement('div');ghost.className='au-group-move-preview';ghost.dataset.groupClip=String(clip.id);ghost.setAttribute('aria-hidden','true');ghost.textContent=this.clipName(clip);Object.assign(ghost.style,{position:'absolute',left:this.timeToX(left)+'px',width:Math.min(width,(endVisible-left)*this.scale)+'px',top:'2px',bottom:'3px',boxSizing:'border-box',overflow:'hidden',border:'1px dashed #dce9ff',background:'rgba(168,188,228,.25)',color:'#eaf0ff',padding:'3px',pointerEvents:'none',zIndex:'20'});if(el){
    const cached=el.cloneNode(true),offset=(Number(el.dataset.windowStartSec)-this.seconds(clip.start)-(left-start))*this.scale;ghost.textContent='';ghost.style.padding='0';ghost.inert=true;cached.removeAttribute('tabindex');cached.removeAttribute('data-clip');cached.removeAttribute('data-group-moving');cached.setAttribute('aria-hidden','true');Object.assign(cached.style,{left:offset+'px',width:el.style.width,top:'0',bottom:'0',opacity:'.8',pointerEvents:'none'});for(const control of cached.querySelectorAll('button,input,select,textarea,[tabindex]')){control.tabIndex=-1;if('disabled'in control)control.disabled=true;}
    const prefix='au-group-preview-'+(this.groupPreviewSequence=(this.groupPreviewSequence||0)+1)+'-',ids=new Map();for(const node of cached.querySelectorAll('[id]')){const old=node.id;node.id=prefix+old;ids.set(old,node.id);}for(const node of cached.querySelectorAll('*'))for(const attribute of [...node.attributes]){let value=attribute.value;for(const [old,next]of ids){value=value.split('url(#'+old+')').join('url(#'+next+')');if(value==='#'+old)value='#'+next;}if(value!==attribute.value)node.setAttribute(attribute.name,value);}ghost.append(cached);
   }lane.append(ghost);
  }
 }
 clipHtml(clip,height){
  const p=this.getProject(),start=this.seconds(clip.start),end=this.seconds(clip.start+clip.length),windowStart=Math.max(start,this.leftSec),windowEnd=Math.min(end,this.leftSec+this.viewWidth()/this.scale);
  if(windowEnd<=windowStart)return '';const w=Math.max(3,(windowEnd-windowStart)*this.scale),customColor=this.clipColor(clip),ink=customColor?((parseInt(customColor.slice(1,3),16)*.299+parseInt(customColor.slice(3,5),16)*.587+parseInt(customColor.slice(5,7),16)*.114)>140?'#111':'#fff'):'#252e4a',pattern=clip.patternId&&p.patterns.find(x=>x.id===clip.patternId),range={startSec:windowStart-start,endSec:windowEnd-start},legacy=pattern?'':legacyWaveformMarkup(this,clip,w,height-42,this.envelopeView?.controller.get(clip,{diagnostics:false})?.envelope,{...range,...this.waveformOptions(clip)});
  return `<div tabindex="0" role="group" aria-label="${esc(this.clipName(clip))}${this.clipMute?.muted(clip)?' (muted)':''}" class="au-clip ${clip.patternId?'au-midi-clip':''} ${clip.id===this.selectedClip?'au-selected-clip':''}${this.clipMute?.classes(clip)??''}" data-clip="${esc(clip.id)}" data-window-start-sec="${windowStart}" data-window-end-sec="${windowEnd}" style="left:${this.timeToX(windowStart)}px;width:${w}px${customColor?';--au-custom-clip-color:'+customColor+';--au-custom-clip-ink:'+ink:''}"><div class="au-clip-head" title="Drag to move clip"><span>${esc(this.clipName(clip))}</span><button title="Clip actions" data-clip-menu="${esc(clip.id)}">⋯</button></div><div class="au-clip-body">${(pattern?null:this.waveformView?.html(clip,{width:w,height:height-42,startSec:range.startSec,endSec:range.endSec}))??(pattern?patternPreviewSvg(pattern,{clip,bpm:p.bpm,width:w,height:height-42,color:'#285a77',windowStartSec:range.startSec,windowEndSec:range.endSec}):legacy||'<span class="au-waveform-unavailable">Cloud waveform unavailable</span>')}</div><div class="au-trim-left" title="Trim clip start"${windowStart>start?' hidden':''}></div><div class="au-trim-right" title="Trim clip end"${windowEnd<end?' hidden':''}></div></div>`;
 }
 trackHtml(track,width){
  const c=track.channel,soloed=this.trackSolo(track),muted=!!c?.mute||(this.getProject().mutedTracks||[]).includes(track.index),height=this.trackHeight(track),selected=this.selectedTracks.has(track.index),p=this.getProject();
  return `<article class="au-track ${this.trackLayout?.minimized(track)?'au-minimized-track':''} ${selected?'au-selected-track':''}" data-track="${track.index}" data-project-id="${esc(p.cloud?.projectId||p.id)}" style="height:${height}px"><aside class="au-track-panel"><div class="au-track-title"><button data-action="remove" title="Remove track">×</button><strong title="${esc(track.name)}">${esc(track.name)}</strong><button data-action="collapse" title="${this.trackLayout?.minimized(track)?'Expand track':'Collapse track'}" aria-expanded="${!this.trackLayout?.minimized(track)}">${this.trackLayout?.minimized(track)?'⌄':'⌃'}</button><button data-action="menu" title="Track menu">⋯</button></div><div class="au-track-ms"><button data-action="mute" aria-pressed="${muted}" class="${muted?'active':''}">Mute</button><button data-action="solo" aria-pressed="${soloed}" class="${soloed?'active':''}">Solo</button></div><button class="au-track-effects" data-action="effects">Effects</button><div class="au-gain-label"><span>−</span><span>+</span></div><input data-action="gain" type="range" min="0" max="1.5" step=".01" value="${c?.volume??1}" aria-label="${esc(track.name)} gain" title="${((c?.volume??1)>0?20*Math.log10(c?.volume??1):-Infinity).toFixed(1)} dB"><div class="au-gain-label"><span>L</span><span>R</span></div><input data-action="pan" type="range" min="-1" max="1" step=".01" value="${c?.pan??0}"${track.laneId?'':' disabled'} aria-label="${esc(track.name)} pan" aria-valuetext="${esc(panText(c?.pan??0))}" title="${esc(panText(c?.pan??0))}; double-click to center"><div class="au-track-format">${this.trackFormatHtml(track)}</div></aside><div class="au-amplitude" aria-label="Waveform amplitude"></div><div class="au-lane" data-track="${track.index}" style="width:${width}px"><div class="au-zero"></div>${track.clips.map(clip=>this.clipHtml(clip,height)).join('')}<div class="au-time-selection"></div></div><div class="au-track-resize" title="Drag to resize track"></div></article>`;
 }

 bindTrack(row,track){
  const c=track.channel,lane=row.querySelector('.au-lane');
  row.querySelector('.au-track-panel').onpointerdown=e=>{this.selectionGesture??=new AudacitySelectionGesture(this);this.selectionGesture.panel(e,track);};
  row.querySelector('[data-action=menu]').onclick=e=>this.trackMenu(e,track);row.querySelector('[data-action=remove]').onclick=()=>this.removeTrack(track);
  row.querySelector('[data-action=collapse]').onclick=()=>this.run(()=>this.trackLayout?.toggle(track));
  // Gain, pan, Mute and Solo: revision-guarded, live-synced mix writes (audacity-mix-view.js).
  row.querySelector('[data-action=effects]').onclick=()=>this.effects(c,track);
  (this.mixView??=new AudacityMixView(this)).bindTrack(row,track);
  row.querySelector('.au-track-title strong').ondblclick=()=>this.renameTrack(track);
  /* The mouse points at what is on screen, also while an earlier edit is still being saved. */lane.onpointerdown=e=>onScreen(this,()=>this.timelinePointerDown(e,lane,track));lane.addEventListener('pointermove',e=>onScreen(this,()=>{this.selectionGesture??=new AudacitySelectionGesture(this);this.selectionGesture.hover(e,lane,track);if(this.tool==='multi')this.multiToolView?.hover(e,lane,track);}));lane.addEventListener('pointerleave',()=>{if(!this.selectionGesture?.active)delete lane.dataset.selectionEdge;if(!this.multiToolView?.active){delete lane.dataset.multiAction;delete lane.dataset.pencilReady;delete lane.dataset.pencilHint;lane.style.removeProperty('cursor');}});lane.oncontextmenu=e=>{if(this.tool==='zoom'){e.preventDefault();return;}if(this.tool!=='multi')return;if(onScreen(this,()=>this.multiToolView?.contextMenu(e,lane,track)))return;e.preventDefault();this.trackMenu(e,track);};
  lane.ondblclick=e=>{this.selectionGesture??=new AudacitySelectionGesture(this);return onScreen(this,()=>this.selectionGesture.doubleClick(e,lane,track));};
  for(const el of lane.querySelectorAll('.au-clip'))this.bindClip(el,track.clips.find(c=>c.id===el.dataset.clip),track);
  row.querySelector('.au-track-resize').onpointerdown=e=>this.trackLayout?.beginResize(e,row,track);
 }
 bindClip(el,clip,track){
   el.onpointerdown=e=>{if(e.target.closest('button')||this.tool==='zoom')return;if(this.tool==='multi'&&e.target.closest('.au-trim-left,.au-trim-right')&&this.multiToolView?.isCommandDown(e)){if(onScreen(this,()=>this.multiToolView.pointerDown(e,el.closest('.au-lane'),track)))return;}if(e.target.closest('.au-clip-head,.au-trim-left,.au-trim-right'))return this.dragClip(e,el,clip);if(this.tool==='envelope'){e.stopPropagation();this.selectedClip=clip.id;this.selectedTracks=new Set([clip.track]);this.paintSelection();this.envelopeView?.load(clip);return;}};
   // A drag by the title bar captures the pointer, so the double-click arrives on the clip, not on the title: decide by position.
   el.ondblclick=e=>{const bar=el.querySelector('.au-clip-head')?.getBoundingClientRect?.();if(bar&&bar.height>0&&e.clientY>=bar.top&&e.clientY<=bar.bottom&&e.clientX>=bar.left&&e.clientX<=bar.right&&!e.target.closest?.('button')){e.stopPropagation();return this.renameClip(clip);}this.selectionGesture??=new AudacitySelectionGesture(this);return onScreen(this,()=>this.selectionGesture.doubleClick(e,el.closest('.au-lane'),track));};
   el.querySelector('.au-clip-head>span').ondblclick=e=>{e.stopPropagation();this.renameClip(clip);};
   el.oncontextmenu=e=>{if(this.tool==='zoom'){e.preventDefault();return;}if(onScreen(this,()=>this.multiToolView?.contextMenu(e,el.closest('.au-lane'),track)))return;e.preventDefault();e.stopPropagation();this.clipMenu(e,clip);};el.querySelector('[data-clip-menu]').onclick=e=>{e.stopPropagation();this.clipMenu(e,clip);};
 }
 timelinePointerDown(e,lane,track){if(this.trackLayout?.active||this.groupMoves?.active)return;if(this.tool==='zoom')return this.zoomToolDown(e,lane);if(this.tool==='multi'&&this.multiToolView?.pointerDown(e,lane,track))return;return this.selectRange(e,lane,track);}
 selectRange(e,lane,track){if(this.trackLayout?.active||this.multiToolView?.active||this.groupMoves?.active)return;this.selectionGesture??=new AudacitySelectionGesture(this);return this.selectionGesture.begin(e,lane,track);}
 /** Late waveform metadata (first read, retry or reload) can reveal a track's
  * real channel count; an untouched default then grows to 150px per channel.
  * One coalesced render applies it, after any active gesture via render()'s guards. */
 scheduleLayoutRender(){if(this.layoutRenderFrame!=null)return;this.layoutRenderFrame=requestAnimationFrame(()=>{this.layoutRenderFrame=null;if(this.root?.isConnected!==false)this.render();});}
 /** Like Audacity's track-area cursors, edit and play lines end at the last
  * track's bottom edge instead of running through the empty canvas below. */
 cursorExtent(){
  const rows=this.root?.querySelectorAll('.au-track'),last=rows?.[rows.length-1];if(!last||!this.timeline)return 0;
  const bottom=last.getBoundingClientRect().bottom-this.timeline.getBoundingClientRect().top;
  return Math.max(0,Math.round(Number.isFinite(bottom)?bottom:0));
 }
 /** Audacity TrackInfo status text: channel layout, rate and sample format. */
 trackFormatHtml(track){
  const info=(this.trackLayout?.describeTrack??(item=>describeWaveformTrack(this,item)))(track),count=info?.kind==='audio'?info.channelCount:null,metadata=(track.clips||[]).map(clip=>this.waveformView?.metadata?.(clip)).find(tile=>Number.isFinite(tile?.sampleRate)&&tile.sampleRate>0);
  const layout=count===1?'Mono':count===2?'Stereo':count>2?count+' channels':'Audio',rate=Math.round(metadata?.sampleRate||this.engine.sampleRate||48000);
  return `${layout}, ${rate}Hz<br>32-bit float`;
 }
 trackHeight(track){return this.trackLayout?.height(track)??this.heights.get(track.laneId)??DEFAULT_TRACK_HEIGHT_PX;}
 paintTrackLayout(row){const track=this.tracks.find(track=>String(track.index)===row.dataset.track);if(!track)return;const minimized=this.trackLayout?.minimized(track)??false;row.classList.toggle('au-minimized-track',minimized);const button=row.querySelector('[data-action=collapse]');if(button){button.title=minimized?'Expand track':'Collapse track';button.textContent=minimized?'⌄':'⌃';button.setAttribute('aria-expanded',String(!minimized));}this.syncChannelDividers(row);}
 previewTrackLayout(row){this.paintTrackLayout(row);this.trackPreviewRows??=new Map();this.trackPreviewRows.set(row,this.trackLayout?.scope());if(this.trackPreviewFrame!=null)return;this.trackPreviewFrame=requestAnimationFrame(()=>{this.trackPreviewFrame=null;const rows=[...this.trackPreviewRows];this.trackPreviewRows.clear();const tracks=this.tracks,project=this.getProject(),id=project.cloud?.projectId||project.id;for(const [currentRow,scope]of rows){if(!currentRow.isConnected||currentRow.dataset.projectId!==String(id)||scope!==this.trackLayout?.scope())continue;const track=tracks.find(track=>String(track.index)===currentRow.dataset.track);if(!track)continue;this.amplitudeView?.renderTrack(currentRow);const visible=new Set([...currentRow.querySelectorAll('.au-clip')].map(clip=>clip.dataset.clip));for(const clip of track.clips)if(visible.has(String(clip.id)))this.envelopeView?.paint(clip);}});}
 syncChannelDividers(onlyRow){
  if(!this.trackLayout)return;
  const tracks=this.tracks;
  for(const row of onlyRow?[onlyRow]:this.root.querySelectorAll('.au-track')){
   const track=tracks.find(track=>String(track.index)===row.dataset.track);if(!track)continue;
   const active=this.trackLayout.active;if(active?.row===row&&!this.trackLayout.valid(active)){this.trackLayout.cancel();continue;}
   const layout=this.channelLayoutForClip(track),count=layout?.expandedHeights.length??0,lane=row.querySelector('.au-lane'),body=lane?.querySelector('.au-clip-body'),bodyRect=body?.getBoundingClientRect(),rowRect=row.getBoundingClientRect(),laneRect=lane?.getBoundingClientRect(),geometry=this.amplitudeView?.geometry?.(row);
   const height=bodyRect?.height>0?bodyRect.height:geometry?.height??0,top=bodyRect?.height>0?bodyRect.top-rowRect.top:(laneRect?.top??rowRect.top)-rowRect.top+(geometry?.laneTop??26),rows=count>1?channelRows(height,count,layout):[],wanted=new Set(rows.slice(0,-1).filter(part=>part.height>0&&rows[part.index+1]?.height>0).map(part=>part.index));
   for(const divider of row.querySelectorAll('.au-channel-divider'))if(!wanted.has(Number(divider.dataset.channelBoundary)))divider.remove();
   for(const boundary of wanted){
    let divider=[...row.querySelectorAll('.au-channel-divider')].find(divider=>Number(divider.dataset.channelBoundary)===boundary);
    if(!divider){divider=row.ownerDocument.createElement('div');divider.className='au-channel-divider';divider.dataset.channelBoundary=String(boundary);divider.setAttribute('role','separator');divider.setAttribute('aria-orientation','horizontal');divider.setAttribute('aria-label',`Resize channels ${boundary+1} and ${boundary+2}`);divider.title='Drag to resize audio channels';divider.onpointerdown=event=>{const project=this.getProject();if(row.dataset.projectId!==String(project.cloud?.projectId||project.id))return;this.trackLayout.beginChannelResize(event,row,track,boundary);};divider.oncontextmenu=event=>{event.preventDefault();event.stopPropagation();this.trackMenu(event,track);};row.append(divider);}
    divider.style.top=(top+rows[boundary].bottom)+'px';
   }
  }
 }
 trackFitHeight(){const ruler=this.root.querySelector('#au-ruler')?.getBoundingClientRect().height??31;let margins=0;for(const row of this.root.querySelectorAll('.au-track')){const style=row.ownerDocument.defaultView.getComputedStyle(row);margins+=(parseFloat(style.marginTop)||0)+(parseFloat(style.marginBottom)||0);}return Math.max(0,this.scroll.clientHeight-ruler-margins+NATIVE_FIT_RESERVE);}
 paintSelection(){return onScreen(this,()=>this.paintSelected());}
 paintSelected(){
  if(!this.root)return;
  for(const row of this.root.querySelectorAll('.au-track')){const selected=this.selectedTracks.has(Number(row.dataset.track));row.classList.toggle('au-selected-track',selected);row.classList.toggle('au-focused-track',Number(row.dataset.track)===this.focusedTrack);const overlay=row.querySelector('.au-time-selection');overlay.style.display=selected&&this.selection.end>this.selection.start?'block':'none';const a=Math.max(0,Math.min(this.viewWidth(),this.timeToX(this.selection.start))),b=Math.max(0,Math.min(this.viewWidth(),this.timeToX(this.selection.end)));overlay.style.left=Math.round(a)+'px';overlay.style.width=Math.max(0,Math.round(b)-Math.round(a))+'px';}
  // The time ruler shades the selected span (clipped to the visible width), as the reference editor does.
  {const ruler=this.root.querySelector('.au-ruler-time');if(ruler){const has=this.selection.end>this.selection.start,a=has?Math.max(0,Math.min(this.viewWidth(),this.timeToX(this.selection.start))):0,b=has?Math.max(0,Math.min(this.viewWidth(),this.timeToX(this.selection.end))):0;ruler.style.setProperty('--au-ruler-sel-x',Math.round(a)+'px');ruler.style.setProperty('--au-ruler-sel-w',Math.max(0,Math.round(b)-Math.round(a))+'px');}}
  this.timeToolbar?.render();this.paintCursors();
  document.querySelector('#au-selection-duration').textContent=(this.selection.end-this.selection.start).toFixed(3)+' s selected';
  for(const clip of this.root.querySelectorAll('.au-clip'))clip.classList.toggle('au-selected-clip',clip.dataset.clip===this.selectedClip);
 }
 dragClip(e,el,clip,{mode:overrideMode}={}){
  if(e.button!==0||this.clipGesture||this.envelopeView?.active||this.trackLayout?.active||this.multiToolView?.active||this.groupMoves?.active)return;
  // The beat is not an editable clip through Studio API (no move/trim/split).
  if(clip?.cloudRaw?.isBacking===true){e.preventDefault();e.stopPropagation();this.onError(new Error(BACKING_NOT_EDITABLE));return;}
  e.preventDefault();e.stopPropagation();
  const mode=overrideMode??(e.target.closest('.au-trim-left')?'trim-start':e.target.closest('.au-trim-right')?'trim-end':'move');
  const p=this.getProject(),projectId=p.cloud?.projectId||p.id,rows=[...this.root.querySelectorAll('.au-track')],tracks=this.tracks;
  const base={id:clip.id,cloudId:clip.cloudId,patternId:clip.patternId,laneId:clip.laneId,track:clip.track,cloudTrackIndex:clip.cloudTrackIndex,start:clip.start,length:clip.length,offset:clip.offset,offsetKnown:clip.offsetKnown,sourceLength:clip.sourceLength,cloudRaw:structuredClone(clip.cloudRaw||{})};
  const initialBpm=p.bpm,near=(a,b)=>Math.abs(Number(a||0)-Number(b||0))<.02;
  /** The move or trim, on the picture and on the saved project: what the hand did not touch stays as it is there. */
  const change=project=>{
   if((project.cloud?.projectId||project.id)!==projectId)throw new Error('The project changed during the clip drag.');if(project.bpm!==initialBpm)throw new Error('The project tempo changed during the clip drag. Start the drag again.');
   const actual=this.clipIn(project,clip);if(!near(actual.start,base.start)||!near(actual.length,base.length)||!near(actual.offset,base.offset)||(actual.laneId??null)!==(this.savedLane(base.laneId)??null))throw new Error('This clip was changed by somebody else meanwhile. Start the drag again.');
   const end=actual.start+actual.length,moved=next.start-actual.start;
   if(mode==='move'){
    actual.start=next.start;
    if(next.laneId!==base.laneId||next.track!==base.track){const lanes=(project.cloud||={}).timelineLaneIds||=[],laneId=this.savedLane(next.laneId);let at=lanes.indexOf(laneId);if(at<0){at=next.track;lanes[at]=laneId;}Object.assign(actual,{track:at,laneId});}
   }else if(mode==='trim-start'){actual.start=next.start;actual.length=end-next.start;if(actual.patternId)actual.cloudRaw={...actual.cloudRaw,offsetMs:next.cloudRaw.offsetMs};else actual.offset=(actual.offset||0)+moved;}
   else actual.length=next.start+next.length-actual.start;
   if(mode!=='move'&&actual.patternId&&Number(actual.cloudRaw?.windowMs)>0)actual.cloudRaw={...actual.cloudRaw,windowMs:this.seconds(next.length)*1000};
  };
  const options={bpm:p.bpm,pixelsPerSecond:this.scale,mode,snapSeconds:this.snap?Number(document.querySelector('#au-snap-grid').value)*60/p.bpm:0};
  let next;try{next=computeClipGesture(base,options);}catch(error){this.onError(error);return;}
  this.scroll.focus?.({preventScroll:true});
  this.selectedClip=clip.id;this.selectedTracks=new Set([clip.track]);this.focusedTrack=clip.track;this.paintSelection();
  const origin=el.getBoundingClientRect(),startX=e.clientX,startY=e.clientY,startLeftSec=this.leftSec,pointer=e.pointerId;let target=tracks.find(t=>t.index===clip.track),latest=e,frame=null,ghost=null,finished=false;
  const clearTargets=()=>rows.forEach(row=>row.classList.remove('au-drop-lane'));
  const paint=event=>{
   if(mode==='move'&&event.clientY!==startY){const row=rows.find(row=>{const r=row.getBoundingClientRect();return event.clientY>=r.top&&event.clientY<r.bottom;});if(row){const found=tracks.find(t=>String(t.index)===row.dataset.track);if(found?.laneId)target=found;}}
   next=computeClipGesture(base,{...options,deltaX:event.clientX-startX+(this.leftSec-startLeftSec)*this.scale,...(mode==='move'&&target?{targetTrack:target.index,targetLaneId:target.laneId}:{})});
   const a=Math.max(this.leftSec,this.seconds(next.start)),b=Math.min(this.leftSec+this.viewWidth()/this.scale,this.seconds(next.start+next.length));el.style.left=this.timeToX(a)+'px';el.style.width=Math.max(3,(b-a)*this.scale)+'px';clearTargets();
   if(mode==='move'&&target?.index!==clip.track){
    rows.find(row=>Number(row.dataset.track)===target.index)?.classList.add('au-drop-lane');
    if(!ghost){ghost=el.cloneNode(true);ghost.classList.add('au-drag-ghost');ghost.removeAttribute('tabindex');ghost.setAttribute('aria-hidden','true');document.body.append(ghost);}
    Object.assign(ghost.style,{position:'fixed',left:origin.left+this.seconds(next.start-base.start)*this.scale+'px',top:origin.top+event.clientY-startY+'px',bottom:'auto',width:el.style.width,height:origin.height+'px',pointerEvents:'none',zIndex:'4500',opacity:'.8'});el.style.opacity='.25';
   }else{ghost?.remove();ghost=null;el.style.opacity='';}
  };
  const finish=(cancel,event)=>{
   if(finished)return;finished=true;if(frame!==null)cancelAnimationFrame(frame);frame=null;
   try{if(!cancel&&latest)paint(event||latest);}catch(error){cancel=true;this.onError(error);}
   el.onpointermove=null;el.onpointerup=null;el.onpointercancel=null;el.onlostpointercapture=null;try{if(el.hasPointerCapture?.(pointer))el.releasePointerCapture(pointer);}catch{}ghost?.remove();clearTargets();el.style.opacity='';this.clipGesture=null;this.engine.interacting=false;
   if(cancel){this.deferredRender=false;this.render();return;}
   if(next.start===base.start&&next.length===base.length&&next.track===base.track&&next.laneId===base.laneId&&Number(next.cloudRaw?.offsetMs??next.offset??0)===Number(base.cloudRaw?.offsetMs??base.offset??0)){this.finishDeferredRender();this.renderWindow();return;}
   this.deferredRender=false;
   if(!base.patternId&&(next.track!==base.track||next.laneId!==base.laneId)&&this.crossTrackPasteSupported!==true){this.render();this.onError(new Error('Cross-track audio moves require the dedicated Studio move route.'));return;}
   this.selectedTracks=new Set([next.track]);this.focusedTrack=next.track;this.run(()=>this.change(mode==='move'?'Move clip':'Trim clip',change)).then(()=>this.render());
  };
  this.clipGesture={element:el,cancel:()=>finish(true),repaint:()=>latest&&paint(latest)};this.engine.interacting=true;try{el.setPointerCapture(pointer);}catch{}
  el.onpointermove=event=>{if(event.pointerId!==pointer)return;latest=event;if(frame===null)frame=requestAnimationFrame(()=>{frame=null;try{paint(latest);}catch(error){this.onError(error);finish(true);}});};
  el.onpointerup=event=>{if(event.pointerId===pointer)finish(false,event);};el.onpointercancel=()=>finish(true);el.onlostpointercapture=()=>finish(true);
 }

 zoom(factor,anchor=TRACK_GUTTER_PX){return this.viewport.zoom(factor,anchor);}
 fit(selection){return this.viewport.command(selection?'fit-selection':'fit-project');}
 selected(){return onScreen(this,()=>this.layers.standIn(this.selectedClip,this.getProject()))??undefined;}
 async split(){if(this.rangeSupported&&!(this.selected()?.patternId&&this.selectedTracks.size===1&&this.selectedTracks.has(this.selected().track)))return this.rangeEdit('split');this.coreEdits??=new AudacityCoreEdits(this);return this.coreEdits.split();}
 trim(){if(this.rangeSupported&&!(this.selected()?.patternId&&this.selectedTracks.size===1&&this.selectedTracks.has(this.selected().track)))return this.rangeEdit('trim-to-selection');this.coreEdits??=new AudacityCoreEdits(this);return this.coreEdits.trim();}
 deleteClip(){const clip=this.selected();if(!clip)return;this.selectedClip=null;return this.change('Delete clip',project=>{const gone=this.clipIn(project,clip);if(clip.patternId)project.clips=project.clips.filter(c=>c!==gone);else project.audioClips=project.audioClips.filter(c=>c!==gone);});}
 deleteSelection({ripple=true}={}){if(this.selection.end<=this.selection.start)return;if(this.rangeSupported&&!(this.selected()?.patternId&&this.selectedTracks.size===1&&this.selectedTracks.has(this.selected().track)))return this.rangeEdit('delete',{ripple});if(this.selectedTracks.size>1)throw new Error('Deleting a selection across multiple tracks needs the cloud range-edit transaction.');const clip=this.selected();if(!clip)return;const a=this.seconds(clip.start),b=this.seconds(clip.start+clip.length);if(this.selection.end>this.selection.start&&(Math.abs(this.selection.start-a)>.001||Math.abs(this.selection.end-b)>.001))throw new Error('Deleting a time range requires the cloud range-edit API. Use Delete clip for the entire selected clip.');return this.deleteClip();}
 async duplicate(){const clip=this.selected();if(!clip)throw new Error('Select a clip first.');if(this.selectedTracks.size>1)throw new Error('Duplicating multiple tracks needs a cloud range-edit transaction.');if(this.selection.end>this.selection.start&&(Math.abs(this.selection.start-this.seconds(clip.start))>.001||Math.abs(this.selection.end-this.seconds(clip.start+clip.length))>.001))throw new Error('Duplicating part of a clip needs a cloud range-edit transaction. Select the whole clip.');const id=clip.patternId?crypto.randomUUID():'pending-copy-'+(this.newCopies=(this.newCopies||0)+1),range=this.selection.end>this.selection.start?structuredClone(this.selection):null,select=range?{start:this.seconds(clip.start+clip.length),end:this.seconds(clip.start+2*clip.length)}:null;
  const copy=project=>{const from=this.clipIn(project,clip),rows=clip.patternId?project.clips:project.audioClips;rows.push({...structuredClone(from),id,cloudId:clip.patternId?undefined:null,...clip.patternId?{}:{pending:true,waveSource:from.waveSource||from.cloudId||from.id},start:from.start+from.length});};
  if(clip.patternId)return this.change('Duplicate',copy,{select,from:clip.id});
  return takeTurn(this,'Duplicate',async()=>{await this.engine.flush();const now=this.clipIn(this.getProject(),clip);if(!await this.rangeEdits?.duplicate?.(now,range&&{before:range,after:select}))await this.engine.session.duplicateAudioClip(now);},{show:copy,select,from:clip.id,step:'range'});}
 fade(direction){return this.regionFades.fade(direction);}
 menuAt(el,items,options){const r=el.getBoundingClientRect();return this.menu({clientX:r.left,clientY:r.bottom},items,options);}
 trackMenu(e,t){
  // The native audio-track dropdown: Name, Move Track …, view type, stereo operations, Format, Rate. Entries with no
  // Freestyle operation are listed disabled; the last group is Modesty's own.
  const order=this.tracks.map(item=>item.laneId).filter(Boolean),at=order.indexOf(t.laneId),off=label=>[label,'',()=>{},true],sub=(label,list)=>[label,'',()=>this.menu(e,list),false,list],rate=this.engine.sampleRate||48000;
  this.menu(e,[['Name…','',()=>this.renameTrack(t)],null,['Move Track Up','',()=>this.moveTrack(t,'up'),at<=0],['Move Track Down','',()=>this.moveTrack(t,'down'),at<0||at>=order.length-1],['Move Track to Top','',()=>this.moveTrack(t,'top'),at<=0],['Move Track to Bottom','',()=>this.moveTrack(t,'bottom'),at<0||at>=order.length-1],null,off('Multi-view'),['Waveform','✓',()=>{}],off('Spectrogram'),sub('Wave Color',[off('Instrument 1'),off('Instrument 2'),off('Instrument 3'),off('Instrument 4')]),null,off('Make Stereo Track'),off('Swap Stereo Channels'),off('Split Stereo Track'),off('Split Stereo to Mono'),null,sub('Format',[off('16-bit PCM'),off('24-bit PCM'),['32-bit float','✓',()=>{},true]]),sub('Rate',[[`${rate} Hz`,'✓',()=>{},true],off('Other…')]),null,['Effects…','',()=>this.effects(t.channel,t)],[this.trackLayout?.minimized(t)?'Expand track':'Collapse track','',()=>this.trackLayout?.setMinimized(t,!this.trackLayout?.minimized(t))],['Remove track…','⇧C',()=>this.removeTrack(t)]]);
 }
 renameTrack(t){this.textDialog('Track name','Name',t.name,name=>this.run(()=>this.action('rename_track',{track_id:t.laneId,label:name})));}
 removeTrack(t){const d=this.dialog('Remove track',`<p>Remove ${esc(t.name)} and its clips from the cloud project?</p><button id="au-confirm-remove">Remove track</button><button id="au-cancel-remove">Cancel</button>`);d.querySelector('#au-cancel-remove').onclick=()=>d.close();d.querySelector('#au-confirm-remove').onclick=()=>{d.close();this.run(()=>this.action('remove_track',{track_id:t.laneId},{confirmedDestructive:true}));};}
 clipMenu(e,c){
  this.focusedTrack=c.track;this.selectedClip=c.id;this.paintSelection();
  const selectClip=()=>{this.selectedTracks=new Set([c.track]);this.selection={start:this.seconds(c.start),end:this.seconds(c.start+c.length)};this.paintSelection();},cursorInside=this.selection.start>=this.seconds(c.start)&&this.selection.end<=this.seconds(c.start+c.length)&&this.selectedTracks.has(c.track),whole=fn=>()=>{if(!cursorInside||!(this.selection.end>this.selection.start))selectClip();return fn();};
  // Native clip menu first (Cut, Copy, Paste / Split Clip, Join Clips / Rename Clip), then Modesty's clip commands.
  this.menu(e,[['Cut','⌘X',whole(()=>this.clipboardEdit('cut'))],['Copy','⌘C',whole(()=>this.clipboardEdit('copy'))],['Paste','⌘V',()=>this.clipboardEdit('paste')],null,['Split Clip','⌘I',()=>this.split()],['Join Clips','⌘J',whole(()=>this.join())],null,['Rename Clip…','⌘F2',()=>this.renameClip(c)],...c.patternId?[]:[[this.clipMute?.muted(c)?'Unmute clip':'Mute clip','',()=>this.clipMute.toggle(c),!this.clipMute?.available(c)]],null,['Select clip','',selectClip],['Trim to selection','⌘T',()=>this.trim()],['Duplicate','⌘D',()=>this.duplicate()],['Clip appearance…','',()=>this.clipAppearance(c)],['Envelope tool','F2',()=>this.setTool('envelope')],['Change Tempo (whole clip)…','',()=>this.tempoDialog.open(),!!c.patternId],['Properties…','',()=>this.properties(c)],null,['Delete clip','',()=>this.deleteClip()]]);
 }
 audioSetup(){const state=this.engine.monitor.state;const d=this.dialog('Audio Setup',`<p>Playback: Freestyle cloud audio · ${esc(state)}<br>Sample rate: ${this.engine.sampleRate||48000} Hz</p><p>Recording uses your browser microphone and sends the take to Freestyle.</p>${this.engine.micChoice&&this.microphone?`<p>Recording device: <button id="au-recording-device">${esc(this.microphone.label()||'Choose…')}</button></p>`:''}<button id="au-connect-monitor">Connect live playback</button><button id="au-render-preview">Listen to cloud-rendered preview</button>`);const device=d.querySelector('#au-recording-device');if(device)device.onclick=()=>{const doc=d.ownerDocument;d.close?.();this.run(()=>this.microphone.open(doc.querySelector('#au-record')));};d.querySelector('#au-connect-monitor').onclick=()=>this.run(()=>this.engine.startMonitor());d.querySelector('#au-render-preview').onclick=()=>this.run(()=>this.engine.listenPreview());}
 buildMenus(){
  const selected=()=>this.selected();
  // Menus follow the native menu bar entry by entry: same menus, order, entry names, separators, submenus and shortcuts
  // (sub (▸) opens the submenu). An entry Freestyle has no operation for is listed disabled, with the reason as its
  // tooltip, instead of being silently dropped. Modesty's own entries are one trailing group at the end of a menu.
  const NA='Freestyle has no operation for this yet.',NO_LABELS='Modesty has no label tracks.',NO_SPECTRAL='Modesty has no spectral view.',NO_TOOLBARS='The toolbars are always shown.',NO_GENERATOR='Freestyle has no audio generator for this yet.',NO_EFFECT='The Freestyle effect catalog has no equivalent yet.',NO_ANALYSIS='Freestyle has no analysis tool for this yet.',NO_MACROS='Modesty has no macros or scripting.',NO_PLUGIN_MANAGER='Freestyle manages the plug-in catalog; there is nothing to install or scan here.',NO_FORMAT='Freestyle renders the mix in its own format. Use Export Audio….',NO_SCRUB='Freestyle has no scrubbing transport yet.',NO_ALIGN='Freestyle has no track alignment operation yet.';
  const sub=(label,list)=>[label,'',()=>this.menuAt(this.menuAnchor??document.querySelector('#au-menus'),typeof list==='function'?list():list),false,list],off=(label,shortcut='',reason=NA)=>[label,shortcut,()=>{},true,null,reason];
  const offAll=(reason,...labels)=>labels.map(label=>label===null?null:off(label,'',reason)),check=on=>on?'✓':'',hasRange=()=>this.selection.end>this.selection.start;
  // Built-in effect names are served by the Freestyle region-effect catalog where it has the same processor.
  const norm=text=>String(text).toLowerCase().replace(/[^a-z]/g,''),ALIAS={changepitch:['pitchshift','pitch'],highpassfilter:['highpass'],lowpassfilter:['lowpass']};
  const regionItems=()=>{
   const list=this.regionEffects?.menuItems?.()??[],used=new Set();
   const take=name=>{const keys=[norm(name),...(ALIAS[norm(name)]||[])],item=list.find(row=>keys.includes(norm(row[0])));if(item)used.add(item);return item;};
   const fx=name=>{const item=take(name);return item?[name,'',item[2],item[3],null,item[3]?'Select audio inside one clip on one track first.':'']:off(name,'',NO_EFFECT);};
   return {take,fx,rest:()=>list.filter(item=>!used.has(item))};
  };
  const newProject=()=>this.textDialog('New cloud project','Title','Untitled',title=>this.run(()=>this.engine.create(title)));
  const selectNone=()=>{this.selectedTracks.clear();this.selectedClip=null;this.selection.end=this.selection.start;this.paintSelection();};
  const selectClip=()=>{const c=selected();if(c){this.selectedTracks=new Set([c.track]);this.selection={start:this.seconds(c.start),end:this.seconds(c.start+c.length)};this.paintSelection();}};
  const exportSelection=()=>{const d=this.showExport(),choice=d?.querySelector?.('[name=export-range][value=selection]');if(choice&&!choice.disabled)choice.checked=true;return d;};
  const items={
   File:()=>[
    ['New','⌘N',newProject],['Open…','⌘O',()=>openProjectPicker()],off('Open Recent','','Open… lists your Freestyle projects.'),['Close','⌘W',()=>openProjectPicker()],null,
    sub('Save Project',[['Save Project','⌘S',()=>this.save()],['Save Project As…','',()=>this.projectSaveDialog.open('duplicate')],['Backup Project…','',()=>this.projectSaveDialog.open('snapshot')]]),null,
    sub('Export',()=>[...offAll(NO_FORMAT,'Export as MP3','Export as WAV','Export as OGG'),['Export Audio…','⌘⇧E',()=>this.showExport()],['Export Selected Audio…','',exportSelection,!hasRange(),null,hasRange()?'':'Select a time range first.'],off('Export Labels…','',NO_LABELS),off('Export Multiple…','⌘⇧L'),['Export MIDI…','',()=>this.exportMidi(),!this.exportMidi]]),
    sub('Import',[['Audio…','⌘⇧I',()=>this.importAudio()],...(hostCan('importYouTube')?[['YouTube Backing Track…','',()=>importFreestyleYouTube()]]:[]),off('Labels…','',NO_LABELS),['MIDI…','',()=>this.importMidi()],off('Raw Data…')]),null,
    off('Page Setup…','','Modesty has nothing to print.'),off('Print…','','Modesty has nothing to print.'),
    ...(embeddedInFreestyle()?[null,['Share project…','',()=>openFreestyleShare()]]:[])],
   Edit:()=>[['Undo','⌘Z',()=>this.history('undo')],['Redo','⌘⇧Z',()=>this.history('redo')],null,['Cut','⌘X',()=>this.clipboardEdit('cut')],['Delete','⌘K',()=>this.deleteSelection()],['Copy','⌘C',()=>this.clipboardEdit('copy')],['Paste','⌘V',()=>this.clipboardEdit('paste')],['Duplicate','⌘D',()=>this.duplicate()],null,
    sub('Remove Special',[['Split Cut','⌘⌥X',()=>this.splitCut()],['Split Delete','⌘⌥K',()=>this.deleteSelection({ripple:false})],null,['Silence Audio','⌘L',()=>this.silence()],['Trim Audio','⌘T',()=>this.trim()]]),null,
    sub('Audio Clips',[['Split','⌘I',()=>this.split()],off('Split New'),null,['Join','',()=>this.join()],off('Detach at Silences')]),
    sub('Labels',[off('Edit Labels…','',NO_LABELS),null,off('Add Label at Selection','⌘B',NO_LABELS),off('Add Label at Playback Position','⌘.',NO_LABELS),off('Paste Text to New Label','',NO_LABELS),null,off('Type to Create a Label (on/off)','',NO_LABELS)]),
    sub('Labeled Audio',offAll(NO_LABELS,'Cut','Delete',null,'Split Cut','Split Delete',null,'Silence Audio','Copy',null,'Split','Join','Detach at Silences')),
    off('Metadata','','Freestyle projects carry no export tags yet.'),
    ['Rename Clip…','⌘F2',()=>{const clip=selected();if(clip)this.renameClip(clip);else this.engine.onStatus?.('Select a clip to rename.');}],
    null,['Delete clip','',()=>this.deleteClip()],['Preferences…','⌘,',()=>this.showPreferences()]],
   Select:()=>[['All','⌘A',()=>this.selectAll()],['None','',selectNone],sub('Tracks',[['In All Tracks','⌘⇧K',()=>this.selectInAllTracks()],off('In All Sync-Locked Tracks','⌘⇧Y','Modesty has no sync-locked tracks.')]),
    sub('Region',[['Left at Playback Position','[',()=>this.selectAtPlayback('start')],['Right at Playback Position',']',()=>this.selectAtPlayback('end')],['Track Start to Cursor','⇧J',()=>this.navigation.select('extend-track-start')],['Cursor to Track End','⇧K',()=>this.navigation.select('extend-track-end')],['Track Start to End','',()=>this.selectTrackExtent()],null,['Store Selection','',()=>{this.storedSelection={...this.selection};}],['Retrieve Selection','',()=>{if(this.storedSelection){this.selection={...this.storedSelection};this.paintSelection();}},!this.storedSelection,null,this.storedSelection?'':'Store a selection first.']]),
    sub('Spectral',[off('Toggle Spectral Selection','Q',NO_SPECTRAL),off('Next Higher Peak Frequency','',NO_SPECTRAL),off('Next Lower Peak Frequency','',NO_SPECTRAL)]),
    sub('Audio Clips',[['Previous Clip Boundary to Cursor','',()=>this.navigation.clip('extend-boundary','left')],['Cursor to Next Clip Boundary','',()=>this.navigation.clip('extend-boundary','right')],['Previous Clip','⌥,',()=>this.navigation.clip('clip','left')],['Next Clip','⌥.',()=>this.navigation.clip('clip','right')]]),null,['Cursor to Stored Cursor Position','',()=>{if(Number.isFinite(this.storedCursor))this.moveCursor(this.storedCursor);},!Number.isFinite(this.storedCursor),null,Number.isFinite(this.storedCursor)?'':'Store a cursor position first.'],['Store Cursor Position','',()=>{this.storedCursor=this.selection.start;}],null,['At Zero Crossings','Z',()=>this.zeroCrossings(),this.waveformSupported!==true||!this.selectedTracks.size,null,this.waveformSupported!==true?'Needs the Freestyle waveform tools.':'Select a track first.'],
    null,['Select Clip','',selectClip,!selected(),null,selected()?'':'Click a clip first.']],
   View:()=>[sub('Zoom',()=>[['Zoom In','⌘1',()=>this.viewport.command('in')],['Zoom Normal','⌘2',()=>this.viewport.reset()],['Zoom Out','⌘3',()=>this.viewport.command('out')],['Zoom to Selection','⌘E',()=>this.fit(true)],['Zoom Toggle','⇧Z',()=>this.viewport.toggle()],null,['Advanced Vertical Zooming',this.displayPreferences?.get().advancedVerticalZoom?'✓':'',()=>this.toggleDisplayPreference('advancedVerticalZoom')]]),sub('Track Size',[['Fit to Width','⌘F',()=>this.fit(false)],['Fit to Height','⌘⇧F',()=>this.trackLayout?.fitToHeight()],['Collapse All Tracks','⌘⇧C',()=>this.trackLayout?.collapseAll()],['Expand Collapsed Tracks','⌘⇧X',()=>this.trackLayout?.expandAll()]]),
    sub('Skip to',[['Selection Start','',()=>this.setLeftSec(Math.max(0,this.selection.start-this.viewWidth()/this.scale/2))],['Selection End','',()=>this.setLeftSec(Math.max(0,this.selection.end-this.viewWidth()/this.scale/2))]]),null,
    ['History','',()=>this.showHistory(),!this.showHistory],off('Karaoke','',NO_LABELS),['Mixer','',()=>this.showWindow('mixer',false)],null,
    sub('Toolbars',offAll(NO_TOOLBARS,'Reset Toolbars',null,'Transport Toolbar','Tools Toolbar','Recording Meter Toolbar','Playback Meter Toolbar','Edit Toolbar','Play-at-Speed Toolbar','Scrub Toolbar','Device Toolbar','Selection Toolbar','Time Toolbar','Spectral Selection Toolbar','Share Audio Toolbar','Audio Setup Toolbar')),null,
    off('Extra Menus (on/off)','','Modesty has no extra menus.'),off('Track Name (on/off)','','Track names are always shown in the track panel.'),['Show Clipping (on/off)',this.displayPreferences?.get().showClipping?'✓':'',()=>this.toggleDisplayPreference('showClipping')],[document.fullscreenElement?'Exit Full Screen':'Enter Full Screen','fn F',()=>this.toggleFullScreen()],
    null,['Realtime Effects',this.effectsPanel?.visible?'✓':'',()=>this.effectsPanel?.visible?this.effectsPanel.hide():this.effects(null,this.tracks.find(t=>t.index===this.focusedTrack)||this.tracks[0])],['Zoom Toggle presets…','',()=>this.viewport.presetDialog()],['Cloud sound library','',()=>{document.body.classList.toggle('au-show-library');document.dispatchEvent(new Event('modesty-library-visibility'));}],...(embeddedInFreestyle()?STUDIO_VIEWS.map(([id,label])=>[`${label} view`,activeStudioView()===id?'✓':'',()=>switchStudioView(id)]):[])],
   Transport:()=>[sub('Playing',[['Play/Stop','Space',()=>this.play()],['Play/Stop and Set Cursor','X',()=>this.playStopSetCursor()],['Play Once/Stop','⇧Space',()=>this.play({once:true})],['Pause','P',()=>this.togglePause()]]),
    sub('Recording',[['Record','R',()=>this.record()],['Record New Track','⇧R',()=>this.record({newTrack:true})],off('Timer Record…','⇧T'),off('Punch and Roll Record','⇧D'),['Pause','P',()=>this.togglePause()]]),
    sub('Scrubbing',offAll(NO_SCRUB,'Scrub','Seek','Scrub Ruler')),
    sub('Cursor to',[['Selection Start','',()=>this.navigation.select('selection-start')],['Selection End','',()=>this.navigation.select('selection-end')],['Track Start','J',()=>this.navigation.select('track-start')],['Track End','K',()=>this.navigation.select('track-end')],['Previous Clip Boundary','',()=>this.navigation.clip('boundary','left')],['Next Clip Boundary','',()=>this.navigation.clip('boundary','right')],['Project Start','Home',()=>this.moveCursor(0)],['Project End','End',()=>this.moveCursor(this.duration())]]),null,
    sub('Looping',[['Loop On/Off','L',()=>this.loopRegion.toggle()],['Clear Loop','⌥⇧L',()=>this.loopRegion.clear()],['Set Loop to Selection','⇧L',()=>this.loopRegion.selection()],['Set Loop In','',()=>this.loopTimeDialog.open('start')],['Set Loop Out','',()=>this.loopTimeDialog.open('end')]]),null,
    off('Rescan Audio Devices','','The browser chooses the audio devices.'),
    sub('Transport Options',()=>[off('Sound Activation Level…'),off('Sound Activated Recording (on/off)'),null,['Pinned Play/Record Head (on/off)',check(this.viewport?.continuousScrolling),()=>this.viewport.set('continuousScrolling',!this.viewport.continuousScrolling)],off('Overdub (on/off)','','Recording does not play the other tracks yet.'),off('Software Playthrough (on/off)','','Freestyle has no input monitoring yet.')]),
    null,['Play from selection start','',()=>this.play({fromStartOnly:true})],['Stop','',()=>this.stop()]],
   Tracks:()=>[
    sub('Add New',[['Mono Track','',()=>this.addAudioTrack('mono')],['Stereo Track','',()=>this.addAudioTrack('stereo')],off('Label Track','',NO_LABELS),off('Time Track','','Freestyle has no time-warp track.')]),null,
    sub('Mix',[off('Mix Stereo Down to Mono'),off('Mix and Render'),off('Mix and Render to New Track')]),off('Resample…'),null,
    ['Remove Tracks','',()=>this.removeSelectedTracks(),!this.selectedTracks.size,null,this.selectedTracks.size?'':'Select a track first.'],null,
    sub('Mute/Unmute',[['Mute All Tracks','⌘U',()=>this.muteTracks(true,false)],['Unmute All Tracks','⌘⇧U',()=>this.muteTracks(false,false)],['Mute Tracks','⌘⌥U',()=>this.muteTracks(true,true)],['Unmute Tracks','⌘⌥⇧U',()=>this.muteTracks(false,true)]]),
    sub('Pan',[['Left','',()=>this.panTracks(-1)],['Right','',()=>this.panTracks(1)],['Center','',()=>this.panTracks(0)]]),null,
    sub('Align Tracks',[...offAll(NO_ALIGN,'Align End to End','Align Together',null,'Start to Zero','Start to Cursor/Selection Start','Start to Selection End','End to Cursor/Selection Start','End to Selection End',null),off('Move Selection with Tracks (on/off)','',NO_ALIGN)]),
    sub('Sort Tracks',[['By Start Time','',()=>this.sortTracks('start')],['By Name','',()=>this.sortTracks('name')]]),null,
    off('Sync-Lock Tracks (on/off)','','Modesty has no sync-locked tracks.'),],
   Generate:()=>{const silence=regionItems().take('Silence');return [
    off('Plugin Manager','',NO_PLUGIN_MANAGER),null,
    ...offAll(NO_GENERATOR,'Chirp…','DTMF Tones…','Noise…','Pluck…','Rhythm Track…','Risset Drum…'),silence?['Silence…','',silence[2],silence[3],null,silence[3]?'Select audio inside one clip on one track first.':'']:off('Silence…','',NO_GENERATOR),off('Tone…','',NO_GENERATOR),
    null,['Draw Tool','F3',()=>this.setTool('draw'),!this.pencil?.available(),null,'Needs the live Freestyle sample-edit tools.']];},
   Effect:()=>{
    const r=regionItems(),region=this.regionEffects,last=region?.last,fx=(...names)=>names.map(name=>r.fx(name)),plugins=this.pluginCatalog();r.take('Silence');// Generate > Silence… hosts it
    return [
     off('Plugin Manager','',NO_PLUGIN_MANAGER),null,
     ['Add Realtime Effects','E',()=>this.addRealtimeEffects()],null,
     ['Repeat Last Effect','⌘R',()=>region.repeatLast(),!last||!region.hasAudioSelection(),null,last?'Select audio inside one clip on one track first.':'Apply an effect first.'],null,
     sub('Volume and Compression',fx('Amplify…','Auto Duck…','Compressor…','Limiter…','Loudness Normalization…','Normalize…')),
     sub('Fading',[...fx('Adjustable Fade…','Crossfade Clips','Crossfade Tracks…'),['Fade In','',()=>this.fade('in')],['Fade Out','',()=>this.fade('out')],...fx('Studio Fade Out')]),
     sub('Pitch and Tempo',[...fx('Change Pitch…','Change Speed…'),['Change Tempo…','',()=>this.tempoDialog.open()],...fx('Paulstretch…','Reverse','Sliding Stretch…')]),
     sub('EQ and Filters',fx('Bass and Treble…','Filter Curve EQ…','Graphic EQ…','High-Pass Filter…','Low-Pass Filter…','Notch Filter…')),
     sub('Noise Removal and Repair',fx('Click Removal…','Clip Fix…','Noise Gate…','Noise Reduction…','Repair')),
     sub('Delay and Reverb',fx('Delay…','Echo…','Reverb…')),
     sub('Distortion and Modulation',fx('Distortion…','Phaser…','Tremolo…','Vocoder…','Wahwah…')),
     sub('Special',fx('Invert','Repeat…','Truncate Silence…','Vocal Reduction and Isolation…')),
     sub('Spectral Tools',offAll(NO_SPECTRAL,'Spectral Delete','Spectral Edit Multi Tool','Spectral Edit Parametric EQ…','Spectral Edit Shelves…')),null,
     // The plug-in list is the Freestyle catalog (the native menu lists the plug-ins installed on the computer): picking one adds it to the focused track's realtime effects.
     // Two groups, as the native menu groups by vendor: Freestyle's built-in effects, and the hosted plug-ins by category.
     ...(plugins?(()=>{const groups=groupEffectCatalog(plugins),entry=item=>[item.name,'',()=>this.addRealtimeEffect(item),!!item.hostGated,null,item.hostGated?'Not installed on the current audio host.':''],builtIn=groups.find(group=>group.name==='Built-in'),hosted=groups.filter(group=>group!==builtIn);return [...(builtIn?[sub('Freestyle built-in',builtIn.items.map(entry))]:[]),...(hosted.length?[sub('Freestyle plug-ins',hosted.map(group=>sub(group.name,group.items.map(entry))))]:[])];})():[off('Freestyle plug-ins','',this.pluginCatalogError||(this.engine?.ready?'Reading the Freestyle effect catalog… Open this menu again in a moment.':'Open a Freestyle project to list its plug-ins.'))]),
     null,...r.rest().map(item=>[item[0],item[1],item[2],item[3],null,item[3]?'Select audio inside one clip on one track first.':'']),['Volume envelope…','F2',()=>this.setTool('envelope')]];},
   Analyze:()=>[off('Plugin Manager','',NO_PLUGIN_MANAGER),null,...offAll(NO_ANALYSIS,'Contrast…','Plot Spectrum…','Beat Finder…','Find Clipping…','Label Sounds…','Measure RMS')],
   Tools:()=>[
    off('Plugin Manager','',NO_PLUGIN_MANAGER),null,
    off('Macro Manager','',NO_MACROS),sub('Apply Macro',[off('Palette…','',NO_MACROS),null,off('Fade Ends','',NO_MACROS),off('MP3 Conversion','',NO_MACROS)]),null,
    off('Reset Configuration','','Reset the display settings in Preferences….'),off('Screenshot…','','Use the browser or system screenshot.'),off('Run Benchmark…'),null,
    ...offAll(NO_MACROS,'EQ XML to TXT Converter…','Nyquist Plugin Installer…','Nyquist Prompt…'),off('Regular Interval Labels…','',NO_LABELS),off('Sample Data Export…'),off('Sample Data Import…'),
    null,...(embeddedInFreestyle()?[['Mozart AI…','',()=>openFreestyleMozart()]]:[]),['Refresh cloud editing capabilities','',()=>this.refreshCloudCapabilities({force:true})],['Verify last audio edit','',()=>this.reconcileRange(),!(this.engine.session?.hasInProgressWrite?.()||this.geometryHistory?.uncertain()||this.geometryHistory?.unverified()||this.pencil?.uncertain()||this.pencil?.unverified()||this.regionEffects?.uncertain()||this.regionEffects?.unverified()||this.importHistory?.uncertain()||this.importHistory?.unverified()||this.rangeEdits?.unverified()||this.rangeEdits?.uncertain()||this.groupMoves?.unverified()||this.groupMoves?.uncertain()||this.envelopeView?.unverified?.()||this.envelopeView?.uncertain?.()||this.clipboard?.uncertain?.()||this.clipboard?.unverified?.()||this.lanePan?.uncertain()||this.lanePan?.unverified()||this.clipMute?.uncertain()),null,'No audio edit is waiting to be verified.'],['Audio Setup…','',()=>this.audioSetup()],['Cloud-rendered preview','',()=>this.engine.listenPreview()]],
   Help:()=>[
    ['Quick Help…','',()=>this.help()],['Manual…','',()=>window.open('https://freestyle.audio/docs/quickstart.html','_blank')],null,
    sub('Diagnostics',[['Audio Device Info…','',()=>this.audioSetup()],off('MIDI Device Info…','','Modesty uses no MIDI devices.'),off('Show Log…'),off('Generate Support Data…')]),
    off('Check for Updates…','','The web app is always the current version.'),
    null,['Connection and interaction diagnostics','',()=>this.diagnostics?.()]]};
  // The menu-bar order is the native one.
  document.querySelector('#au-menus').innerHTML=Object.keys(items).map(name=>`<button data-au-menu="${name}" aria-haspopup="menu" aria-expanded="false">${name}</button>`).join('');const bar=[...document.querySelectorAll('[data-au-menu]')];
  const open=(el,{first=false}={})=>{this.pluginCatalog();this.menuAnchor=el;this.menuBarOpen=el;for(const other of bar){other.classList.toggle('au-menu-title-open',other===el);other.setAttribute('aria-expanded',String(other===el));}const menu=this.menuAt(el,items[el.dataset.auMenu](),{onEdge:direction=>{const next=bar[(bar.indexOf(el)+(direction==='right'?1:-1)+bar.length)%bar.length];open(next,{first:true});},onClose:()=>{if(this.menuBarOpen===el){this.menuBarOpen=null;el.classList.remove('au-menu-title-open');el.setAttribute('aria-expanded','false');}}});if(first)menu?.highlightFirst?.();return menu;};
  for(const el of bar){el.onclick=()=>{if(this.menuBarOpen===el&&menuIsOpen()){closeMenu();return;}open(el);};el.onpointerenter=()=>{if(this.menuBarOpen&&this.menuBarOpen!==el&&menuIsOpen())open(el);};el.onkeydown=event=>{if(event.key==='ArrowDown'){event.preventDefault();open(el,{first:true});}};}
 }
 /** Entries Freestyle has no operation for stay bound to their native shortcut and say so instead of doing something else. */
 unavailable(name){this.engine.onStatus?.(`${name} needs a Freestyle engine operation that does not exist yet.`);}
 /** Effect menu plug-in list: the Freestyle effect catalog, taken from the realtime effects panel when it has it, read once otherwise. */
 pluginCatalog(){
  const panel=this.effectsPanel;if(!panel)return this.pluginCatalogRows||null;
  const loaded=['track','master'].map(key=>panel.section?.(key)?.controller).find(controller=>controller?.catalogLoaded);
  if(loaded){this.pluginCatalogRows=loaded.catalog;this.pluginCatalogError='';}
  else if(!this.pluginCatalogRows&&!this.pluginCatalogLoading&&this.engine?.ready&&panel.createController){
   try{
    const controller=panel.createController(panel.trackTarget(this.tracks?.[0])||{id:'master',kind:'bus',name:'Master'});this.pluginCatalogLoading=true;
    Promise.resolve(controller.ensureCatalog()).then(()=>{if(controller.catalogLoaded){this.pluginCatalogRows=controller.catalog;this.pluginCatalogError='';}else this.pluginCatalogError=controller.catalogError||'';},error=>{this.pluginCatalogError=error?.message||String(error);}).finally(()=>{this.pluginCatalogLoading=false;});
   }catch(error){this.pluginCatalogError=error.message;}
  }
  return this.pluginCatalogRows||null;
 }
 effectsTrack(){const clip=this.selected();return this.tracks.find(t=>t.index===clip?.track)||this.tracks.find(t=>t.index===this.focusedTrack)||this.tracks[0]||null;}
 /** Effect > Add Realtime Effects (E): show the realtime effects panel for the selected / focused track. */
 addRealtimeEffects(){const track=this.effectsTrack();if(!track)throw new Error('Select a track first.');if(this.effectsPanel&&this.engine.ready)return this.effectsPanel.show(track);return this.effects(track.channel,track);}
 /** Effect > (Freestyle catalog) > plug-in: add it to that track's realtime effects. */
 async addRealtimeEffect(item){const track=this.effectsTrack(),panel=this.effectsPanel;if(!panel||!track)throw new Error('Add an audio track before adding an effect.');if(!panel.visible||panel.track?.laneId!==track.laneId||panel.section('track')?.loading)await panel.show(track);const section=panel.section('track');if(!section)throw new Error('This track has no saved Freestyle lane for effects.');return panel.add(section,item);}
 /** Tracks > Sort Tracks > By Start Time / By Name (public reorderLanes; ties keep their order). */
 async sortTracks(by){
  const tracks=this.tracks.filter(track=>track.laneId),start=track=>track.clips?.length?Math.min(...track.clips.map(clip=>clip.start)):Infinity;if(tracks.length<2)return false;
  const order=tracks.map((track,index)=>({track,index})).sort((a,b)=>(by==='name'?String(a.track.name).localeCompare(String(b.track.name),undefined,{numeric:true,sensitivity:'base'}):start(a.track)===start(b.track)?0:start(a.track)-start(b.track))||a.index-b.index).map(item=>item.track.laneId);
  if(order.every((id,index)=>id===tracks[index].laneId)){this.engine.onStatus?.('The tracks are already in that order.');return false;}
  await this.orderTracks(order);
  this.engine.onStatus?.(by==='name'?'Sorted tracks by name.':'Sorted tracks by start time.');return true;
 }
 /** View > Enter / Exit Full Screen. */
 toggleFullScreen(){return document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen();}
 /** Tracks > Add New > Mono / Stereo Track: a Freestyle track has no fixed channel count, so both add the same audio track and say so. */
 async addAudioTrack(kind){const job=await this.importView.addTrack(),started=performance.now();/* say it once the track is really there, so the creation statuses do not overwrite it */while(job&&job.phase!=='complete'&&!job.error&&performance.now()-started<30000)await new Promise(resolve=>setTimeout(resolve,150));if(!job||job.phase==='complete')this.engine.onStatus?.(`Audio track added. A Freestyle track is ${kind==='stereo'?'stereo':'mono'} or ${kind==='stereo'?'mono':'stereo'} according to the audio placed on it, so Mono Track and Stereo Track add the same track.`);return job;}
 /** Edit > Remove Special > Silence Audio: the selection becomes silence. Freestyle has no in-clip silence, so the audio is removed without closing the gap (it plays as silence; the clip is split around it). */
 async silence(){if(!(this.selection.end>this.selection.start))throw new Error('Select the audio to silence first.');const result=await this.deleteSelection({ripple:false});this.engine.onStatus?.('Silenced the selection (left as a gap).');return result;}
 /** Edit > Remove Special > Split Cut: copy the selection to the clipboard, then remove it without closing the gap. */
 async splitCut(){if(!(this.selection.end>this.selection.start))throw new Error('Select the audio to cut first.');const copied=this.clipboardEdit('copy'),[,cut]=await Promise.all([copied,this.deleteSelection({ripple:false})]);return cut;}
 /** Edit > Clip Boundaries > Join: merge touching clips that continue the same audio (the two sides of a Split). */
 join(){this.rangeReady();return this.rangeEdits.join();}
 /** The tracks in a new order (public reorderLanes); selected tracks stay selected. */
 orderTracks(order){
  const rows=onScreen(this,()=>this.tracks),lane=index=>rows.find(track=>track.index===index)?.laneId,chosen=[...this.selectedTracks].map(lane),focused=lane(this.focusedTrack);
  const keep=()=>onScreen(this,()=>{const at=id=>this.tracks.find(track=>track.laneId===this.savedLane(id))?.index;this.selectedTracks=new Set(chosen.map(at).filter(Number.isInteger));this.focusedTrack=at(focused)??this.focusedTrack;this.render();});
  const task=takeTurn(this,'Track order',async()=>{
   const lanes=order.map(id=>this.savedLane(id)),send=()=>this.engine.session.call('reorderLanes',{project_id:this.historyScope(),lane_ids:lanes});
   // A reorder right after another edit can still carry the previous revision (412): re-read once and send the same order again.
   await this.engine.flush?.();try{await send();}catch(error){if(Number(error?.status)!==412&&error?.code!=='precondition_failed')throw error;await this.engine.refresh();await send();}
   await this.engine.refresh();
  },{alone:true,show:project=>{Object.assign(project,orderLanes(project,order));}});
  keep();return task.finally(keep);
 }
 /** Track menu > Move Track Up / Down / to Top / to Bottom (public reorderLanes). */
 async moveTrack(track,where){
  const order=this.tracks.map(item=>item.laneId).filter(Boolean),from=order.indexOf(track.laneId);if(from<0)throw new Error('This track has no saved Freestyle lane to move.');
  const to=where==='up'?from-1:where==='down'?from+1:where==='top'?0:order.length-1;if(to<0||to>=order.length||to===from)return false;
  order.splice(from,1);order.splice(to,0,track.laneId);await this.orderTracks(order);
  this.engine.onStatus?.('Moved track '+(where==='top'?'to top':where==='bottom'?'to bottom':where)+'.');return true;
 }
 focusedTrackRow(){const track=this.tracks.find(item=>item.index===this.focusedTrack)??this.tracks[0];return track?{track,row:this.root.querySelector(`.au-track[data-track="${track.index}"]`)}:null;}
 /** Zoom Tool (F4): click zooms in at the pointer, Shift-click or right-click zooms out, dragging zooms to the dragged region. */
 zoomToolDown(e,lane){
  if(e.button!==0&&e.button!==2)return;e.preventDefault();e.stopPropagation();
  const rect=lane.getBoundingClientRect(),x0=e.clientX-rect.left,out=e.shiftKey||e.button===2,band=lane.ownerDocument.createElement('div');band.className='au-zoom-band';band.hidden=true;lane.append(band);
  const view=lane.ownerDocument.defaultView;let x1=x0;
  const move=event=>{x1=Math.max(0,Math.min(rect.width,event.clientX-rect.left));if(Math.abs(x1-x0)>3){band.hidden=false;band.style.left=Math.min(x0,x1)+'px';band.style.width=Math.abs(x1-x0)+'px';}};
  const finish=cancel=>{view.removeEventListener('pointermove',move,true);view.removeEventListener('pointerup',up,true);view.removeEventListener('keydown',key,true);band.remove();this.zoomGesture=null;return cancel;};
  const up=()=>{finish(false);this.run(()=>{if(Math.abs(x1-x0)>5){const a=this.xToTime(Math.min(x0,x1)),b=this.xToTime(Math.max(x0,x1));return this.viewport.command('fit-selection',{selection:{start:a,end:b}});}return this.zoom(out?.5:2,TRACK_GUTTER_PX+x0);});};
  const key=event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();finish(true);}};
  this.zoomGesture={cancel:()=>finish(true)};view.addEventListener('pointermove',move,true);view.addEventListener('pointerup',up,true);view.addEventListener('keydown',key,true);
 }
 /** Select > Tracks > In All Tracks: keep the time range, select every track. */
 selectInAllTracks(){this.selectedTracks=new Set(this.tracks.map(t=>t.index));this.paintSelection();}
 /** Select > Region > Left / Right at Playback Position. */
 selectAtPlayback(edge){const clock=this.engine.positionAt?.(),at=Number.isFinite(clock?.seconds)?clock.seconds:this.seconds(this.engine.beat||0);if(edge==='start')this.selection={start:at,end:Math.max(at,this.selection.end)};else this.selection={start:Math.min(at,this.selection.start),end:at};this.paintSelection();}
 /** Select > Region > Track Start to End (the selected tracks' audio; every track when none is selected). */
 selectTrackExtent(){const tracks=this.tracks.filter(t=>!this.selectedTracks.size||this.selectedTracks.has(t.index)),clips=tracks.flatMap(t=>t.clips);if(!clips.length)return;this.selection={start:Math.min(...clips.map(c=>this.seconds(c.start))),end:Math.max(...clips.map(c=>this.seconds(c.start+c.length)))};if(!this.selectedTracks.size)this.selectedTracks=new Set(tracks.map(t=>t.index));this.paintSelection();}
 /** Transport > Playing > Play/Stop and Set Cursor (X): stop and leave the edit cursor where playback was. */
 async playStopSetCursor(){const clock=this.engine.positionAt?.(),playing=clock?.playing??this.engine.playing;if(!playing&&!this.paused)return this.play();const at=Number.isFinite(clock?.seconds)?clock.seconds:this.seconds(this.engine.beat||0);await this.stop();this.moveCursor(at);}
 /** Tracks > Mute/Unmute and Pan act through each track's own controls (the same guarded mix writes). */
 muteTracks(muted,selectedOnly){const tracks=this.tracks.filter(track=>!selectedOnly||this.selectedTracks.has(track.index));return this.mixView.setMany('muted',muted,tracks,muted?'Mute tracks':'Unmute tracks');}
 panTracks(value){const tracks=this.tracks.filter(track=>!this.selectedTracks.size||this.selectedTracks.has(track.index));return this.mixView.setMany('pan',value,tracks,value<0?'Pan left':value>0?'Pan right':'Pan center');}
 removeSelectedTracks(){const tracks=this.tracks.filter(t=>this.selectedTracks.has(t.index)&&t.laneId);if(!tracks.length)return;if(tracks.length===1)return this.removeTrack(tracks[0]);const d=this.dialog('Remove tracks',`<p>Remove ${tracks.length} tracks and their clips from the cloud project?</p><button id="au-confirm-remove">Remove tracks</button><button id="au-cancel-remove">Cancel</button>`);d.querySelector('#au-cancel-remove').onclick=()=>d.close();d.querySelector('#au-confirm-remove').onclick=()=>{d.close();this.run(async()=>{for(const t of tracks)await this.action('remove_track',{track_id:t.laneId},{confirmedDestructive:true});});};}
 cycleTool(step){const tools=['select','envelope','draw','zoom','multi'].filter(tool=>tool!=='draw'||this.pencil?.available()===true),at=tools.indexOf(this.tool);return this.setTool(tools[(at+step+tools.length)%tools.length]);}
 selectAll(){this.selectedTracks=new Set(this.tracks.map(t=>t.index));this.selection={start:0,end:this.duration()};this.paintSelection();}
 keyboard(e){return onScreen(this,()=>this.key(e));}
 key(e){
  if(menuIsOpen())return;// the open menu owns the keyboard (arrows, Enter, Esc)
  const toolSwitch=!e.metaKey&&!e.ctrlKey&&!e.altKey&&!e.shiftKey&&['F1','F2','F3','F4','F6'].includes(String(e.key).toUpperCase());
  if(this.pencil?.active&&!toolSwitch){e.preventDefault();e.stopImmediatePropagation();if(e.key==='Escape')this.pencil.cancel();return;}
  if(this.groupMoves?.active&&!['F1','F2','F3','F6'].includes(e.key)){e.preventDefault();e.stopImmediatePropagation();if(e.key==='Escape')this.groupMoves.cancel();return;}
  const state=this.keyboardState={key:e.key,code:e.code,meta:e.metaKey,ctrl:e.ctrlKey,shift:e.shiftKey,alt:e.altKey,target:e.target.tagName,targetId:e.target.id,blockedBy:null};
  if(this.trackLayout?.active||this.multiToolView?.active){state.blockedBy=this.trackLayout?.active?'track resize':'multi-tool zoom';e.preventDefault();e.stopImmediatePropagation();if(e.key==='Escape'){this.trackLayout?.cancel();this.multiToolView?.cancel();}return;}
  if(e.key==='Escape'&&this.viewport?.pinDrag){e.preventDefault();e.stopImmediatePropagation();this.viewport.finishPinnedHead(true);return;}
  if(this.viewport?.pinDrag){state.blockedBy='pinned playhead gesture';e.preventDefault();e.stopImmediatePropagation();return;}
  if(e.key==='Escape'&&this.loopRegion?.active){e.preventDefault();e.stopImmediatePropagation();this.loopRegion.escape();return;}
  if(this.amplitudeView?.active){state.blockedBy='waveform zoom';e.preventDefault();e.stopImmediatePropagation();if(e.key==='Escape')this.amplitudeView.cancel();return;}
  if(this.loopRegion?.active){state.blockedBy='loop gesture';e.preventDefault();e.stopImmediatePropagation();return;}
  if(e.key==='Escape'&&(this.selectionGesture?.active||this.clipGesture||this.envelopeView?.active)){e.preventDefault();e.stopImmediatePropagation();this.selectionGesture?.cancel();this.clipGesture?.cancel();this.envelopeView?.cancel();return;}
  if((this.selectionGesture?.active||this.clipGesture||this.envelopeView?.active)&&!toolSwitch){state.blockedBy=this.selectionGesture?.active?'selection gesture':this.clipGesture?'clip gesture':'envelope gesture';e.preventDefault();e.stopImmediatePropagation();return;}
  if(document.querySelector('dialog[open]')){state.blockedBy='dialog';return;}
  const meta=e.metaKey||e.ctrlKey,key=audacityShortcutKey(e),variant=audacityShortcutVariant(e);
  if(variant===false){if(keysGoToField(e)){state.blockedBy='editor field';return;}state.blockedBy='unsupported shortcut modifiers';e.stopImmediatePropagation();return;}
  if(e.repeat&&this.editQueue?.depth>8&&!keysGoToField(e)){state.blockedBy='cloud edit';e.preventDefault();e.stopImmediatePropagation();return;}
  if(meta&&(key==='s'||key===','||key==='e'&&e.shiftKey||key==='z'&&!keysGoToField(e))){e.preventDefault();e.stopImmediatePropagation();this.run(()=>key===','?this.showPreferences():key==='z'?this.history(e.shiftKey?'redo':'undo'):key==='s'?(e.shiftKey?this.projectSaveDialog.open('duplicate'):this.save()):this.showExport());return;}
  if(!e.metaKey&&!e.ctrlKey&&!e.altKey&&!e.shiftKey&&['f1','f2','f3','f4','f6'].includes(e.key.toLowerCase())){e.preventDefault();e.stopImmediatePropagation();this.run(()=>this.setTool({f1:'select',f2:'envelope',f3:'draw',f4:'zoom',f6:'multi'}[e.key.toLowerCase()]));return;}
  if(keysGoToField(e)){state.blockedBy='editor field';return;}
  if(document.querySelector('#piano')&&!document.querySelector('#piano').classList.contains('hidden')&&!this.root?.contains(e.target)&&!this.header?.contains(e.target)&&!this.bottom?.contains(e.target)){state.blockedBy='piano roll';return;}
  if(meta&&!e.shiftKey&&!e.altKey&&['x','c','v'].includes(key)&&!e.target.closest('.automation-lanes')){e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)this.run(()=>this.clipboardEdit({x:'cut',c:'copy',v:'paste'}[key]));return;}
  if(e.target.closest('.au-envelope,.automation-lanes')&&!(!meta&&!e.altKey&&(key===' '||key==='p'))){state.blockedBy='editor field';return;}
  if(key==='enter'&&!meta&&!e.altKey&&!e.shiftKey&&e.target.closest('button,a[href],[role=button]')){state.blockedBy='focused control';return;}
  try{if(this.trackLayout?.shortcut(e))return;}catch(error){this.onError(error);return;}
  if(key==='tab'&&!meta&&!e.altKey){// Tab / Shift+Tab: next / previous clip, while the timeline (not a control) has the focus
   if(e.target===document.body||e.target===this.scroll||e.target.closest?.('.au-clip,.au-lane')){e.preventDefault();e.stopImmediatePropagation();this.run(()=>this.navigation.clip('clip',e.shiftKey?'left':'right'));}return;}
  if(this.navigation?.handle(e))return;let fn;
  if(meta){fn=({s:()=>e.shiftKey?this.projectSaveDialog.open('duplicate'):this.save(),a:()=>{if(e.shiftKey){this.selectedTracks.clear();this.selectedClip=null;this.selection.end=this.selection.start;this.paintSelection();}else this.selectAll();},z:()=>this.history(e.shiftKey?'redo':'undo'),n:()=>e.shiftKey?this.importView.addTrack():this.textDialog('New cloud project','Title','Untitled',title=>this.run(()=>this.engine.create(title))),'1':()=>this.viewport.command('in'),'2':()=>this.viewport.reset(),'3':()=>this.viewport.command('out'),e:()=>e.shiftKey?this.showExport():this.fit(true),f:()=>this.fit(false),i:()=>e.shiftKey?this.importAudio():this.split(),t:()=>this.trim(),k:()=>e.shiftKey?this.selectInAllTracks():this.deleteSelection({ripple:!e.altKey}),',':()=>this.showPreferences(),d:()=>this.duplicate(),u:()=>this.muteTracks(!e.shiftKey,e.altKey),r:()=>this.regionEffects.repeatLast(),o:()=>openProjectPicker(),w:()=>openProjectPicker(),y:()=>this.history('redo'),l:()=>this.silence(),j:()=>e.altKey?this.unavailable('Detach at Silences'):this.join(),m:()=>this.unavailable('Mix and Render to New Track'),'[':()=>this.setLeftSec(Math.max(0,this.selection.start-this.viewWidth()/this.scale/2)),']':()=>this.setLeftSec(Math.max(0,this.selection.end-this.viewWidth()/this.scale/2)),f2:()=>{const clip=this.selected();if(clip)this.renameClip(clip);else this.engine.onStatus?.('Select a clip to rename.');}})[key];if(meta&&e.altKey&&key==='i')fn=()=>this.unavailable('Split New');if(meta&&e.altKey&&key==='x')fn=()=>this.splitCut();}else fn=({' ':()=>{if(e.repeat)return;return this.engine.recorder?.recording||this.recordingView?.active||this.paused||this.currentPauseIntent()?this.stop():this.play({once:e.shiftKey});},p:()=>this.togglePause(),z:()=>e.shiftKey?!e.altKey&&this.viewport.toggle():!e.altKey&&!e.repeat&&this.zeroCrossings(),r:()=>this.record({newTrack:e.shiftKey}),x:()=>this.playStopSetCursor(),e:()=>this.addRealtimeEffects(),'[':()=>this.selectAtPlayback('start'),']':()=>this.selectAtPlayback('end'),a:()=>this.cycleTool(-1),d:()=>e.shiftKey?this.unavailable('Punch and Roll Record'):this.cycleTool(1),t:()=>this.unavailable('Timer Record'),c:()=>{const f=this.focusedTrackRow();if(f)this.removeTrack(f.track);},m:()=>{const f=this.focusedTrackRow(),button=f?.row?.querySelector('[data-action=menu]');if(button){const r=button.getBoundingClientRect();this.trackMenu({clientX:r.left,clientY:r.bottom},f.track);}},u:()=>this.focusedTrackRow()?.row?.querySelector('[data-action=mute]')?.click(),s:()=>this.focusedTrackRow()?.row?.querySelector('[data-action=solo]')?.click(),f4:()=>this.setTool('zoom'),l:()=>e.shiftKey?(e.altKey?this.loopRegion.clear():this.loopRegion.selection()):!e.altKey&&this.loopRegion.toggle(),home:()=>this.moveCursor(0,{extend:e.shiftKey}),end:()=>this.moveCursor(this.duration(),{extend:e.shiftKey}),f1:()=>this.setTool('select'),f2:()=>this.setTool('envelope'),f3:()=>this.setTool('draw'),f6:()=>this.setTool('multi'),delete:()=>this.deleteSelection(),backspace:()=>this.deleteSelection()})[key];if(!meta&&['c','m','u','s','t'].includes(key)&&!e.shiftKey)fn=undefined;/* these exist only with Shift */if(meta&&key==='m'&&!e.shiftKey)fn=undefined;if(meta&&key==='r'&&(e.shiftKey||e.altKey||!this.regionEffects?.last))fn=undefined;/* ⌘R Repeat Last Effect only once an effect ran; otherwise the browser keeps it */if(fn){e.preventDefault();e.stopImmediatePropagation();this.run(fn);}}
 paintCursors(clock=this.engine.positionAt?.()){const edit=this.root?.querySelector('#au-edit-cursor'),play=this.root?.querySelector('#au-cursor');if(!edit||!play)return;const extent=this.cursorExtent()+'px';edit.style.bottom=play.style.bottom='auto';edit.style.height=play.style.height=extent;const visible=seconds=>Number.isFinite(seconds)&&this.timeToX(seconds)>=0&&this.timeToX(seconds)<=this.viewWidth();edit.style.left=(TRACK_GUTTER_PX+Math.round(this.timeToX(this.selection.start)))+'px';edit.style.display=visible(this.selection.start)?'block':'none';const playing=clock?.playing??this.engine.playing,available=this.viewport?.clockAvailable(clock)??hasViewportClock(clock),position=clock?.seconds??this.seconds(this.engine.beat||0);play.style.left=(TRACK_GUTTER_PX+Math.round(this.timeToX(position)))+'px';{
  // The playhead cap is wider than its 1px line: clip its overhang at the time area's edges so it never
  // paints over the track control panel column (or past the right edge) when the playhead is near them.
  const x=Math.round(this.timeToX(position)),overhang=edge=>Math.max(0,Math.min(40,Number.isFinite(edge)?edge:0));play.style.clipPath=`inset(0 -${overhang(this.viewWidth()-x)}px 0 -${overhang(x)}px)`;}
  play.style.display=(playing||this.paused||!!this.currentPauseIntent())&&available&&visible(position)?'block':'none';}

 tick(seconds){const pending=this.currentPauseIntent();this.loopRegion?.render();const p=this.getProject(),clock=this.engine.positionAt?.(),playing=clock?.playing??this.engine.playing,position=pending?(clock?.seconds??this.seconds(this.engine.beat||0)):seconds??((playing||this.paused)?clock?.seconds??this.seconds(this.engine.beat||0):this.selection.start);this.viewport?.follow(clock);this.paintCursors(clock);this.timeToolbar?.updatePosition(this.recordingView?.take?.phase==='recording'?this.recordingView.take.startSec+this.recordingView.take.duration:position);document.querySelector('#au-play').classList.toggle('active',!!(clock?.playing??this.engine.playing));document.querySelector('#au-play').setAttribute('aria-pressed',String(!!(clock?.playing??this.engine.playing)));const pauseButton=document.querySelector('#au-pause'),pauseLabel=pending?(pending.phase==='resuming'?'Resuming…':pending.resume?'Resume queued — P cancels':'Pausing… — P queues Resume'):'Pause (P)';pauseButton.setAttribute('aria-pressed',String(!!this.paused));pauseButton.setAttribute('aria-busy',String(!!pending));pauseButton.title=pauseLabel;pauseButton.setAttribute('aria-label',pauseLabel);document.querySelector('#au-loop').setAttribute('aria-pressed',String(!!p.loop));document.querySelector('#au-record').setAttribute('aria-pressed',String(!!this.engine.recorder?.recording||!!this.recordingView?.active));document.querySelector('#au-stop').disabled=!(clock?.playing??this.engine.playing)&&!this.paused&&!this.engine.recorder?.recording&&!this.recordingView?.active&&!this.engine.playAttempt&&!pending&&!this.playWish;document.querySelector('#au-loop').classList.toggle('active',!!p.loop);document.querySelector('#au-record').classList.toggle('active',!!this.engine.recorder?.recording||!!this.recordingView?.active);document.querySelector('#au-engine-info').textContent=`${this.engine.sampleRate||48000} Hz · ${this.engine.monitor.state==='connected'?'Live cloud audio':this.engine.monitor.state==='reconnecting'?'Reconnecting Freestyle audio…':this.engine.monitor.state||'Cloud audio'}${pending?' · '+(pending.phase==='resuming'?'Resuming…':pending.resume?'Resume queued':'Pausing…'):''}`;this.refreshMeterDisplay();if((clock?.playing??this.engine.playing)&&this.animationFrame==null)this.animationFrame=requestAnimationFrame(()=>{this.animationFrame=null;this.tick();});else if(!(clock?.playing??this.engine.playing)&&this.animationFrame!=null){cancelAnimationFrame(this.animationFrame);this.animationFrame=null;}}
}
