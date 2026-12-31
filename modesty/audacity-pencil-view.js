import {PencilController,PencilStroke,pencilSourceKey,pencilUserError} from './audacity-pencil.js';
import {createClipWaveformTransport} from './cloud-waveform.js';
import {channelRows,channelAtY} from './audacity-channel-layout.js';
import {sourceWaveformSvg} from './audacity-timeline.js';
import {automationValue} from './automation-ui.js';
import {DEFAULT_AMPLITUDE_DISPLAY,amplitudeToY} from './audacity-amplitude.js';
import {takeTurn,onScreen} from './audacity-turns.js';
const clone=value=>structuredClone(value),json=value=>JSON.stringify(value),finite=Number.isFinite;
const idOf=clip=>clip?.cloudId||clip?.id;
const onGrid=value=>finite(value)&&Math.abs(value-Math.round(value))<=4*Number.EPSILON*Math.max(1,Math.abs(value));
const stopped=e=>!e.playing&&!e.playAttempt&&!e.recorder?.recording;
const abort=()=>Object.assign(new Error('The pencil gesture context changed. No samples were sent.'),{name:'AbortError'});
/** F3 source drawing. Visible preview is a projection only: the authoritative
 * cache is immutable, and one revision-checked native call owns each stroke. */
export class AudacityPencilView{
 constructor(workspace){
  this.w=workspace;this.active=null;this.revisions=[];this.supported=false;this.capabilityContext=null;
  this.reader=createClipWaveformTransport((name,args)=>workspace.engine.session.call(name,args),{getSourceOnly:()=>workspace.waveformIndependentOfNative===true});
  this.controller=new PencilController({captureContext:()=>this.context(),assertContext:c=>this.assertContext(c),readSource:async(c,id)=>{const tile=await this.reader({projectId:c.projectId,trackId:id,clipId:id,buckets:1});this.assertContext(c);const matches=(workspace.getProject().audioClips||[]).filter(clip=>(clip.cloudId||clip.id)===id);if(matches.length!==1)throw new Error('The pencil source no longer has one current canonical clip.');return workspace.waveformView?.placement?.(matches[0],tile)??tile;},write:(name,args,c)=>{this.assertContext(c);return workspace.engine.session.call(name,args);},refresh:(c,id)=>this.refresh(c,id),refreshSource:(c,id,revision)=>{this.assertContext(c);return this.w.waveformView.refreshSource(id,{revision});},onWarning:message=>{(this.warnings??=[]).push(message);workspace.engine.onStatus?.(message);workspace.onWarning?.(message);},onRegistered:entry=>workspace.recordOwnedHistory?.('pencil',entry.context.projectId),onReconciled:operation=>workspace.ownedHistoryReconciled?.('pencil',operation)});
  for(const name of ['past','future','receipts','pending'])this[name]=this.controller[name];
  this.down=event=>onScreen(workspace,()=>{if(workspace.tool!=='draw')return;const lane=event.target.closest?.('.au-lane'),track=lane&&workspace.tracks.find(track=>String(track.index)===lane.dataset.track);if(lane&&track)this.pointerDown(event,lane,track);});
  this.pointerMove=event=>onScreen(workspace,()=>{if(workspace.tool!=='draw'||this.active)return;const lane=event.target.closest?.('.au-lane'),track=lane&&workspace.tracks.find(track=>String(track.index)===lane.dataset.track);if(lane&&track)this.hover(event,lane,track);});
  workspace.root.addEventListener('pointerdown',this.down,true);workspace.root.addEventListener('pointermove',this.pointerMove,true);
 }
 context(){const w=this.w,e=w.engine,p=w.getProject();return {projectId:p.cloud?.projectId||p.id,trackId:e.session?.trackId,loadVersion:e.loadVersion||0,contextVersion:e.session?.contextVersion||0};}
 assertContext(c){const e=this.w.engine;if(!e.ready||e.loading||e.session?.closed||e.projectId&&e.projectId!==c.projectId||e.session?.projectId&&e.session.projectId!==c.projectId||json(this.context())!==json(c))throw abort();}
 setCapabilities(data){const names=new Set(data?.tools?.map(tool=>tool.name));this.supported=data?.connected===true&&data?.source==='live'&&['edit_clip_samples','undo_clip_sample_edit','get_clip_waveform'].every(name=>names.has(name));this.capabilityContext=json(this.context());if(!this.supported)this.cancel();return this.supported;}
 available(){return this.supported&&this.capabilityContext===json(this.context())&&this.w.waveformSupported===true;}
 stack(map,id=this.context().projectId){return this.controller.stack(map,id);}
 clearFuture(id){this.controller.clearFuture(id);}
 uncertain(id){return this.controller.uncertain(id);}
 unverified(id){return this.controller.unverified(id);}
 idle(){if(!stopped(this.w.engine)||this.w.paused)throw new Error('Stop audio before drawing samples.');}
 clipElement(clip){return [...this.w.root.querySelectorAll('.au-clip')].find(element=>element.dataset.clip===String(clip.id));}
 /** Where the hand is on the clip's audio; saving an earlier edit does not change it. */
 binding(clip){const near=value=>Math.round((Number(value)||0)*1e6);return json([idOf(clip),clip.track,clip.laneId,near(clip.start),near(clip.length),near(clip.offset),clip.offsetKnown,clip.volume,clip.cloudRaw?.audioFileId??clip.audioFileId??null]);}
 clipAt(event,lane,track){const time=this.w.xToTime(event.clientX-lane.getBoundingClientRect().left),clips=track.clips.filter(clip=>time>=this.w.seconds(clip.start)&&time<this.w.seconds(clip.start+clip.length));return clips.length===1?clips[0]:null;}
 capture(event,lane,track,{clip=this.clipAt(event,lane,track),multi=false}={}){
  if(!this.available())throw new Error('Connect the live source-sample editing tools before drawing.');this.idle();const context=this.context();this.assertContext(context);
  if(!clip||clip.patternId||!clip.cloudId||clip.engineLoaded!==true||clip.offsetKnown!==true||clip.laneId!==track.laneId)throw new Error('Draw on one loaded audio clip with a known source offset.');
  // A stroke that is still being saved is part of what the next one draws on.
  const w=this.w,view=w.waveformView,newest=view?.metadata?.(clip),live=view?.records?.get(idOf(clip)),record=newest?live:live?.fallback,metadata=newest??(record?.metadata&&live.version===view.version(clip)?view.currentMeta(record,clip):null),state=metadata&&(record?.windows.get(record.desiredKey)??[...record?.windows?.values?.()??[]].find(row=>row.status==='ready')),raw=state?.status==='ready'?state.tile:null,tile=raw&&state.optimistic?view.placement(clip,state.optimistic):raw;
  if(!metadata||!tile||record.version!==view.version(clip)||view.scope()!==view.scopeKey||pencilSourceKey(tile)!==pencilSourceKey(metadata)||tile.revision!==metadata.revision||tile.bucketCount!==tile.endFrame-tile.startFrame||w.scale<=3*tile.sampleRate||!tile.channels?.every(row=>row.min.every((value,index)=>value===row.max[index])))throw new Error('Zoom in until individual source sample points are visible and the detailed waveform finishes loading.');
  const envelope=w.envelopeView?.waveformState?.(clip);if(envelope?.status!=='ready'||!envelope.envelope)throw new Error('Wait for the cloud gain envelope before drawing samples.');
  const startSec=w.seconds(clip.start),offsetSec=w.seconds(clip.offset);if(!onGrid(startSec*tile.sampleRate)||!onGrid(offsetSec*tile.sampleRate)||Math.round(startSec*tile.sampleRate)!==Math.round(tile.startMs/1000*tile.sampleRate)||Math.round(offsetSec*tile.sampleRate)!==tile.clipOffsetFrames)throw new Error('This clip placement is not aligned with its source sample grid.');
  const element=this.clipElement(clip),body=element?.querySelector('.au-clip-body'),rect=body?.getBoundingClientRect(),laneRect=lane.getBoundingClientRect();if(!body||!rect||!(rect.height>0)||event.clientY<rect.top||event.clientY>=rect.bottom)throw new Error('Draw inside an audio channel.');
  const layout=w.channelLayoutForClip?.(clip)??w.trackLayout?.layoutForClip?.(clip),rows=channelRows(rect.height,tile.channelCount,layout),channel=channelAtY(event.clientY-rect.top,rows,{clamp:false});if(channel<0)throw new Error('The source channel is unavailable.');
  const row=rows[channel],display=w.amplitudeView?.displayForClip?.(clip,channel)??DEFAULT_AMPLITUDE_DISPLAY,frame=this.frameAt(event,laneRect,tile),y=event.clientY-rect.top-row.top,gainAtFrame=sourceFrame=>{const clipTime=(sourceFrame-tile.clipOffsetFrames)/tile.sampleRate,normalized=envelope.envelope.points?.length?automationValue(envelope.envelope.points,clipTime):envelope.envelope.defaultValue;if(!finite(normalized))throw new Error('The cloud gain envelope cannot be inverted at this sample.');return tile.gain*Math.max(0,Math.min(4,normalized*4));};
  if(frame<tile.startFrame||frame>=tile.endFrame||frame<tile.clipOffsetFrames||frame>=tile.clipOffsetFrames+tile.clipFrameCount)throw new Error('No verified source sample is under the pencil.');
  if(multi){const sample=tile.channels[channel].min[frame-tile.startFrame],projected=amplitudeToY(sample*gainAtFrame(frame),row.height,display);if(Math.abs(projected-Math.trunc(y))>=10)throw new Error('The Multi-Tool sample point is no longer under the pointer.');}
  return {context,clip,clipId:idOf(clip),binding:this.binding(clip),metadata:clone(metadata),tile,element,body,rect,lane,laneRect,trackIndex:track.index,rows,row,channel,layout:clone(layout??null),display:clone(display),envelope:clone(envelope.envelope),gainAtFrame,scale:w.scale,leftSec:w.leftSec,pointer:event.pointerId,tool:w.tool,stroke:new PencilStroke({tile,channel,startFrame:frame,y,height:row.height,display,gainAtFrame})};
 }
 frameAt(event,laneRect,tile){const time=this.w.xToTime(event.clientX-laneRect.left);return tile.clipOffsetFrames+Math.floor(time*tile.sampleRate+.5)-Math.floor(tile.startMs/1000*tile.sampleRate+.5);}
 valid(state){try{this.assertContext(state.context);const clip=onScreen(this.w,()=>this.w.getProject().audioClips.find(clip=>idOf(clip)===state.clipId)),rect=state.body.getBoundingClientRect(),laneRect=state.lane.getBoundingClientRect();return this.available()&&state.body.isConnected&&clip&&this.binding(clip)===state.binding&&this.w.tool===state.tool&&this.w.scale===state.scale&&this.w.leftSec===state.leftSec&&rect.top===state.rect.top&&rect.height===state.rect.height&&laneRect.left===state.laneRect.left&&laneRect.width===state.laneRect.width&&json(this.w.amplitudeView?.displayForClip?.(clip,state.channel)??DEFAULT_AMPLITUDE_DISPLAY)===json(state.display)&&json(this.w.channelLayoutForClip?.(clip)??this.w.trackLayout?.layoutForClip?.(clip)??null)===json(state.layout)&&json(this.w.envelopeView?.waveformState?.(clip)?.envelope)===json(state.envelope)&&stopped(this.w.engine)&&!this.w.paused;}catch{return false;}}
 hover(event,lane,track){if(event.target.closest?.('button,input,select,textarea,.au-clip-head,.au-trim-left,.au-trim-right,.au-channel-divider'))return;try{this.capture(event,lane,track);lane.style.cursor='crosshair';lane.dataset.pencilReady='true';}catch(error){lane.style.cursor='not-allowed';delete lane.dataset.pencilReady;lane.dataset.pencilHint=error.message;}}
 pointerDown(event,lane,track,options={}){
  if(event.button!==0||event.target.closest?.('button,input,select,textarea,.au-clip-head,.au-trim-left,.au-trim-right,.au-track-resize,.au-channel-divider'))return false;
  event.preventDefault();event.stopImmediatePropagation?.();event.stopPropagation();let state;try{state=this.capture(event,lane,track,options);}catch(error){this.w.onError?.(error);return true;}
  this.active=state;const doc=lane.ownerDocument;state.doc=doc;state.move=move=>this.move(move);state.up=up=>this.finish(up);state.cancel=cancel=>{if(cancel.pointerId===undefined||cancel.pointerId===state.pointer)this.cancel();};state.blur=()=>this.cancel();
  doc.addEventListener('pointermove',state.move,true);doc.addEventListener('pointerup',state.up,true);doc.addEventListener('pointercancel',state.cancel,true);doc.defaultView.addEventListener('blur',state.blur);lane.addEventListener('lostpointercapture',state.cancel);try{lane.setPointerCapture?.(state.pointer);}catch{}this.preview(state);return true;
 }
 beginSample(event,clip,hit){const element=this.clipElement(clip),lane=element?.closest('.au-lane'),track=this.w.tracks.find(track=>track.index===clip.track);return !!lane&&!!track&&this.pointerDown(event,lane,track,{clip,multi:true});}
 move(event){const state=this.active;if(!state||event.pointerId!==state.pointer)return;if(!this.valid(state)){this.cancel();return;}event.preventDefault();try{state.stroke.add(this.frameAt(event,state.laneRect,state.tile),event.clientY-state.rect.top-state.row.top);this.preview(state);}catch(error){this.cancel();this.w.onError?.(error);}}
 preview(state){const options=this.w.waveformView.options(state.clip,state.element),tile=state.stroke.preview(),html=sourceWaveformSvg(tile,{...options,startFrame:tile.clipOffsetFrames+options.startSec*tile.sampleRate,endFrame:tile.clipOffsetFrames+options.endSec*tile.sampleRate,envelope:state.envelope,displayForChannel:channel=>this.w.amplitudeView?.displayForClip?.(state.clip,channel)??DEFAULT_AMPLITUDE_DISPLAY,channelLayout:state.layout,showClipping:false}).replace('<svg ','<svg data-pencil-preview="true" aria-busy="true" ');state.body.querySelectorAll('.au-source-waveform').forEach(svg=>svg.remove());state.body.insertAdjacentHTML('afterbegin',html);}
 clear(){const state=this.active;if(!state)return null;this.active=null;state.doc.removeEventListener('pointermove',state.move,true);state.doc.removeEventListener('pointerup',state.up,true);state.doc.removeEventListener('pointercancel',state.cancel,true);state.doc.defaultView.removeEventListener('blur',state.blur);state.lane.removeEventListener('lostpointercapture',state.cancel);try{if(state.lane.hasPointerCapture?.(state.pointer))state.lane.releasePointerCapture(state.pointer);}catch{}return state;}
 cancel(){const state=this.clear();if(state){this.w.waveformView.paint(state.clip);this.w.finishDeferredRender?.();}}
 finish(event){const state=this.active;if(!state||event.pointerId!==state.pointer)return;if(!this.valid(state)){this.cancel();return;}try{state.stroke.add(this.frameAt(event,state.laneRect,state.tile),event.clientY-state.rect.top-state.row.top);}catch(error){this.cancel();this.w.onError?.(error);return;}this.clear();if(!state.stroke.changed()){this.w.waveformView.paint(state.clip);this.w.finishDeferredRender?.();return;}
  const w=this.w,view=w.waveformView,after=state.stroke.preview(),since=this.revisions.length;try{view.holdOptimistic?.(state.clip,after);}catch{}
  const task=takeTurn(w,'Draw samples',async()=>{
   await w.envelopeView?.controller.saveQueue;await w.engine.flush();this.assertContext(state.context);const clip=w.layers?w.layers.find(state.clip):w.getProject().audioClips.find(clip=>idOf(clip)===state.clipId);if(!clip)throw abort();w.engine.onStatus?.('Saving the drawn audio samples…');
   const entry=await this.controller.commit({clipId:idOf(clip),source:this.sourceNow(clip,state.metadata,since),edits:state.stroke.edits()});
   if(entry){this.revisions.push({clipId:entry.clipId,from:entry.beforeRevision,to:entry.currentRevision});if(state.tile)(this.strokeViews??=new WeakMap()).set(entry,{before:state.tile,after});}w.engine.onStatus?.('Audio samples drawn; one-step Undo is available.');return entry;
  },{step:'pencil'});this.savePromise=task;task.catch(error=>{view.clearOptimistic?.(state.clip);w.onError?.(pencilUserError(error));}).finally(()=>{view.paint(state.clip);w.finishDeferredRender?.();});return task;
 }
 /** The source a stroke was drawn on, as it is saved now: strokes made before it (or their Undo) have given it a newer revision. */
 sourceNow(clip,metadata,since){let revision=metadata.revision;for(const step of this.revisions.slice(since))if(step.clipId===idOf(clip)&&step.from===revision)revision=step.to;const source={...metadata,revision};return this.w.waveformView.placement?.(clip,source)??source;}
 deferRender(){if(!this.active)return false;if(!this.valid(this.active)){this.cancel();return false;}this.w.deferredRender=true;return true;}
 /** Undo, Redo and Verify run inside the turn that called them. */
 async lock(action){this.idle();return takeTurn(this.w,'Draw samples',action,{within:true});}
 async refresh(context,clipId){await this.w.engine.refresh();this.assertContext(context);const clip=this.w.getProject().audioClips?.find(clip=>idOf(clip)===clipId);if(!clip||clip.engineLoaded!==true)throw new Error('The sample source is saved, but its native audio is not loaded.');this.w.waveformView.reload(clipId);await this.w.envelopeView?.reload();}
 /** Audacity-instant Undo/Redo: paint the samples the stroke replaced (Undo) or
  * drew (Redo) at once; the server ACK + source refetch then replace the overlay.
  * A failure restores exactly what was shown and reports the error. */
 history(direction){
  // Nothing drawn to undo/redo: hand history on to the next owner instead of refusing it (e.g. while audio plays).
  {const id=this.context().projectId;if(['undo','redo'].includes(direction)&&!this.pending?.has?.(id)&&!(direction==='undo'?this.past:this.future)?.get?.(id)?.length)return Promise.resolve(false);}
  let restore=null;try{const id=this.context().projectId,entry=(direction==='undo'?this.past:this.future).get(id)?.at(-1),shown=entry&&this.strokeViews?.get(entry),clip=shown&&this.w.getProject().audioClips?.find(row=>idOf(row)===entry.clipId);if(clip)restore=this.w.waveformView.holdOptimistic?.(clip,direction==='undo'?shown.before:shown.after,{matchWindow:true})??null;}catch{restore=null;}
  return this.lock(async()=>{const id=this.context().projectId,entry=(direction==='undo'?this.past:this.future).get(id)?.at(-1),from=entry?.currentRevision,result=await this.controller.history(direction);if(result)this.revisions.push({clipId:entry.clipId,from,to:entry.currentRevision});if(result)this.w.engine.onStatus?.(direction==='undo'?'Sample drawing undone.':'Sample drawing redone.');else restore?.();return result;}).catch(error=>{restore?.();throw error;});
 }
 reconcile(){return this.lock(()=>this.controller.reconcile());}
 destroy(){this.cancel();this.w.root.removeEventListener('pointerdown',this.down,true);this.w.root.removeEventListener('pointermove',this.pointerMove,true);}
}
