/** Audacity track-panel mix controls (gain, pan, Mute, Solo) and the playback level, revision-guarded and
 *  live-synced through MixSync. The gain and pan sliders are heard while they move and saved once on release
 *  as one Edit → Undo entry ("Moved gain slider" / "Moved pan slider"); Mute/Solo toggles are not undo entries.
 *  The Simple solo mode solos the clicked track exclusively (Shift-click adds/removes one track). The exclusive
 *  solo touches several lanes, so it is one mix:apply step and one Edit → Undo entry.
 *  What has an Undo entry is saved in its turn (audacity-turns.js), so its place in Undo is where it was made; it is heard at once.
 */
import {MixSync,mixKey,sameMixValue} from './mix-sync.js';
import {panText} from './audacity-lane-pan-view.js';
import {bridgeFetch} from './freestyle-host-transport.js';
import {LiveControl} from './live-control.js';
import {takeTurn,onScreen} from './audacity-turns.js';

const gainTitle=value=>Number(value)>0?(20*Math.log10(Number(value))).toFixed(1)+' dB':'−∞ dB';
/** How long a value that was just saved is put back over an older read. */
const SAVED_MS=6000;
const projectIdOf=w=>w.getProject().cloud?.projectId||w.getProject().id;

export class AudacityMixView{
  constructor(workspace,{factory=options=>new MixSync(options),features=null}={}){this.w=workspace;this.factory=factory;this.sync=null;this.featureSource=features;if(features&&typeof features==='object')this.featureValue=features;}
  /** The live mix:wait loop is gated on /api/tools features.mixWait (mixRevision gates the guards server-side). */
  features(){this.featureRequest??=(this.featureSource?Promise.resolve(typeof this.featureSource==='function'?this.featureSource():this.featureSource):bridgeFetch('modesty-bridge:/tools').then(response=>response.ok?response.json():{}).then(data=>data?.features||{})).catch(()=>({})).then(features=>{this.featureValue=features||{};return this.featureValue;});return this.featureRequest;}
  /** A slider is held: the workspace is drawn again when it is let go, or the slider would be taken out of the hand. */
  get active(){return this.pressed===true;}
  deferRender(){if(!this.active)return false;this.deferredRender=true;return true;}
  /** `key`: the slider that is taken or let go. Letting one go does not release another that was taken in the meantime. */
  press(on,key=null){if(!on&&key!==null&&this.pressedKey!==key)return;this.pressed=on;this.pressedKey=on?key:null;if(!on&&this.deferredRender){this.deferredRender=false;this.w.render?.();}}
  /** Values that are not saved yet belong into the project before it is drawn. So do those saved a moment ago: a read of the project
   *  that was asked for before the save can still arrive after it, and would put the old value back for a few seconds. */
  adoptLocal(){
    const sync=this.sync;if(!sync)return;const now=Date.now();for(const [key,at] of sync.savedAt||[])if(now-at>SAVED_MS)sync.savedAt.delete(key);
    for(const key of new Set([...sync.local.keys(),...sync.savedAt?.keys()||[]]))this.write(key,sync.value(key));
  }
  get past(){return this.sync?.past??new Map();}
  get future(){return this.sync?.future??new Map();}
  uncertain(){return false;}
  unverified(){return false;}
  /** One MixSync (and one mix:wait loop) per open project; replaced on project switch. */
  ensure(){
    const w=this.w,e=w.engine,projectId=projectIdOf(w);
    if(!e?.ready||!projectId||!e.session?.call){if(this.sync&&this.sync.projectId!==projectId){this.sync.stop();this.sync=null;}return null;}
    if(this.sync?.projectId===projectId)return this.sync;
    this.sync?.stop();
    const session=e.session,sync=this.factory({call:(name,args,options)=>session.call(name,args,options),action:(name,args,options)=>session.action(name,args,options),projectId,contextTrackId:session.trackId||null,notice:message=>e.onStatus?.(message),live:(key,value)=>this.liveSend(sync,key,value)});
    sync.savedMute=id=>session.rawProject?.lanes?.find(lane=>lane.id===id)?.muted;
    sync.addEventListener('change',event=>this.paint(event.detail.changed));
    sync.addEventListener('written',event=>this.paint([event.detail.key]));
    sync.addEventListener('recorded',()=>w.recordOwnedHistory?.('mix'));
    sync.addEventListener('extended',()=>{const top=w.steps?.past.filter(step=>step.kind==='mix'&&step.recorded).at(-1);if(top&&w.step?.redo)top.redo=w.step.redo;});
    this.sync=sync;this.features().then(features=>{if(this.sync===sync&&features?.mixWait===true)sync.start();else if(this.sync===sync&&features?.mixRevision===true)sync.read().catch(()=>{});});return sync;
  }
  /** The realtime path for one control while it is held (see MixSync.sweep):
   *  - lane gain  → `set_track_gain` on the monitor peer's mozart-control data channel (documented, no ack, not saved);
   *                 without an open channel → live REST setLaneGain {persist:false};
   *  - master / bus level → live REST setMasterGain / setBusGain {persist:false} (no data-channel message exists);
   *  - lane pan   → live REST setLanePan {persist:false} (no data-channel message exists).
   *  A bridge that refuses a live write makes MixSync pace the guarded saved write for that gesture instead. */
  get liveControl(){return this.liveControlValue??=new LiveControl({monitor:()=>this.w.engine?.monitor,projectId:()=>this.sync?.projectId??null});}
  liveSend(sync,key,value){
    const [kind,id,field]=key.split(':');if(!Number.isFinite(Number(value)))return false;
    if(kind==='lane'&&field==='gain'&&this.liveControl.gain(id,Number(value)))return true;
    if(field==='gain'||kind==='lane'&&field==='pan')return sync.liveWrite(key,Number(value));
    return false;
  }
  /** Pointer up. A press that never moved the slider holds nothing. A drag normally ends with the browser's
   *  `change` event (→ commit); when the slider was dragged back to where it started there is no `change`, so the
   *  gesture is committed here, after the event that would have carried it. */
  released(key,input,options={}){
    const sync=this.sync;if(!sync||sync.release(key))return this.press(false,key);
    setTimeout(()=>{try{if(this.sync!==sync||!sync.dragStart.has(key))return;const [kind,id,field]=key.split(':');if(kind==='lane'&&field==='gain')this.liveControl.flush(`gain:${id}`);this.w.run(()=>this.finish(key,Number(input.value),options.label));}finally{this.press(false,key);}},0);
  }
  async history(direction){return this.sync?this.sync.history(direction):false;}
  trackFor(laneId){return this.w.tracks.find(track=>track.laneId===laneId);}
  /** Puts one value into the project and the engine's snapshot of it. */
  write(key,value){
    const [kind,id,field]=key.split(':'),w=this.w,prop={gain:'volume',pan:'pan',muted:'mute',soloed:'solo'}[field];if(value===undefined)return;
    for(const target of [w.layers?.real?.()??w.getProject(),w.engine?.snapshot]){if(!target)continue;if(kind==='master'){target.master=Number(value);continue;}if(kind!=='lane'||!prop)continue;const channel=target.channels?.find(row=>row.laneId===id||row.id===id);if(channel)channel[prop]=field==='gain'||field==='pan'?Number(value):!!value;}
  }
  /** One edit of the mixer in its turn, with its place in Undo. `entries` are shown already or are shown now. */
  turn(label,entries,before,action){
    const w=this.w,sync=this.sync,release=sync.hold(entries),put=(project,rows)=>{for(const [key,value] of rows){const [,id,field]=key.split(':'),channel=project.channels?.find(row=>row.laneId===id||row.id===id),prop={gain:'volume',pan:'pan',muted:'mute',soloed:'solo'}[field];if(channel&&prop&&value!==undefined)channel[prop]=field==='gain'||field==='pan'?Number(value):!!value;}};
    const picture=w.layers?.between(project=>put(project,before),project=>put(project,entries),{mix:true})??null;this.paint(entries.map(([key])=>key));
    return takeTurn(w,label,action,{step:'mix',picture,alone:true,settled:false}).finally(release);
  }
  /** A mixer edit of a track Freestyle has not made yet: it shows at once and is saved when the track is there. */
  early(laneId,field,value,label){
    const w=this.w,prop={gain:'volume',pan:'pan',muted:'mute',soloed:'solo'}[field],before={gain:1,pan:0,muted:false,soloed:false}[field];
    return takeTurn(w,label,async()=>{
      const id=w.savedLane(laneId),sync=this.ensure();if(id===laneId||!sync)throw Object.assign(new Error('The new track was not added.'),{name:'AbortError'});
      const key=mixKey('lane',id,field),was=sync.value(key)??before;return sync.commit(key,value,{label,held:{before:was,gesture:sync.gestures.get(key)}});
    },{show:project=>{const channel=project.channels?.find(row=>row.laneId===laneId||row.id===laneId);if(channel)channel[prop]=value;},mix:true,step:'mix',alone:true,settled:false});
  }
  bindEarly(row,track){
    const w=this.w,laneId=track.laneId,c=()=>onScreen(w,()=>w.getProject().channels?.find(item=>item.laneId===laneId||item.id===laneId));
    for(const [action,field,label] of [['gain','gain','Moved gain slider'],['pan','pan','Moved pan slider']]){
      const input=row.querySelector(`[data-action=${action}]`),key=mixKey('lane',laneId,field);if(!input)continue;
      input.onpointerdown=()=>this.press(true,key);input.onpointerup=input.onpointercancel=()=>setTimeout(()=>this.press(false,key),0);
      input.oninput=()=>{input.title=field==='gain'?gainTitle(input.value):panText(Number(input.value));};input.onchange=()=>w.run(()=>this.early(laneId,field,Number(input.value),label));
      if(field==='pan')input.ondblclick=event=>{event.preventDefault();event.stopPropagation();input.value='0';input.onchange();};
    }
    for(const [action,field,prop] of [['mute','muted','mute'],['solo','soloed','solo']]){const button=row.querySelector(`[data-action=${action}]`);if(button)button.onclick=()=>{const next=!c()?.[prop];w.run(()=>this.early(laneId,field,next,(next?'':'Un')+(next?prop[0].toUpperCase()+prop.slice(1):prop)+' '+(track.name||'track')));};}
  }
  /** The slider was let go (or stepped with a key): one saved write and one Undo entry; steps in quick succession wait as one. */
  finish(key,value,label){
    const sync=this.sync,w=this.w,held=sync.letGo(key),before=held.before,waiting=this.stepping;
    if(waiting?.key===key&&waiting.label===label&&!waiting.started&&w.steps?.past.at(-1)===waiting.step){waiting.value=value;waiting.held={before:waiting.held.before,gesture:held.gesture};waiting.entry[1]=value;sync.local.set(key,value);if(waiting.step){const [,id,field]=key.split(':');const row=waiting.step.redo?.channels.change.find(item=>item.id===id);if(row)row.set[field==='gain'?'volume':'pan']=Number(value);}this.paint([key]);return waiting.task;}
    if(!label||before===undefined||sameMixValue(before,value))return sync.commit(key,value,{label,held});
    const row={key,label,value,held,entry:[key,value],started:false};this.stepping=row;
    row.task=this.turn(label,[row.entry],[[key,before]],()=>{row.started=true;return sync.commit(key,row.value,{label,held:row.held});});row.step=w.steps?.past.at(-1);return row.task;
  }
  /** Adopt a server or optimistic value into the project model and the engine snapshot, so the legacy
   *  project diff never re-sends it, then repaint the control. */
  paint(keys=[]){
    const w=this.w,sync=this.sync;if(!sync)return;
    for(const key of keys){
      const [kind,id,field]=key.split(':');let value=sync.value(key);if(value===undefined)continue;this.write(key,value);
      if(kind==='master'){const input=w.header?.querySelector?.('#au-playback-level')||globalThis.document?.querySelector('#au-playback-level');if(input&&!sync.dragging.has(key))input.value=String(value);continue;}
      if(kind!=='lane')continue;
      const prop={gain:'volume',pan:'pan',muted:'mute',soloed:'solo'}[field];if(!prop)continue;
      // An Undo that is still being saved shows its value already.
      value=onScreen(w,()=>w.getProject().channels?.find(row=>row.laneId===id||row.id===id))?.[prop]??value;
      const track=this.trackFor(id),row=track&&w.root?.querySelector(`.au-track[data-track="${track.index}"]`);if(!row||sync.dragging.has(key))continue;
      if(field==='gain'){const input=row.querySelector('[data-action=gain]');if(input){input.value=String(value);input.title=gainTitle(value);}}
      else if(field==='pan'){const input=row.querySelector('[data-action=pan]');if(input){input.value=String(value);const text=panText(Number(value));input.title=text+'; double-click to center';input.setAttribute('aria-valuetext',text);}}
      else{const button=row.querySelector(`[data-action=${field==='muted'?'mute':'solo'}]`);if(button){button.classList.toggle('active',!!value);button.setAttribute('aria-pressed',String(!!value));}}
    }
  }
  current(key,fallback){const value=this.sync?.value(key);return value===undefined?fallback:value;}
  /** Synchronous gate: the guarded mix path is used once /api/tools has advertised mixRevision; until then (or on
   *  an older backend) the controls keep their previous verified write paths. */
  live(){return this.featureValue?.mixRevision===true?this.ensure():null;}
  bindTrack(row,track){
    const w=this.w,laneId=track.laneId,c=track.channel;if(!laneId)return;if(String(laneId).startsWith('pending-'))return this.bindEarly(row,track);
    // Heard while the slider moves (sweep → realtime path), saved once on release (commit → one Undo entry).
    const slider=(action,field,title,legacy,label)=>{
      const input=row.querySelector(`[data-action=${action}]`);if(!input)return;const key=mixKey('lane',laneId,field);
      const saved=()=>{const channel=w.getProject().channels?.find(item=>item.laneId===laneId||item.id===laneId)??c;return Number(channel?.[field==='gain'?'volume':'pan']??(field==='gain'?1:0));};
      input.onpointerdown=()=>{const sync=this.live();if(!sync)return;this.press(true,key);sync.begin(key,saved());};
      input.onpointerup=input.onpointercancel=()=>this.released(key,input,{label});
      input.oninput=()=>{const value=Number(input.value);title(input,value);const sync=this.live();if(!sync)return;if(!sync.dragStart.has(key))sync.begin(key,saved());sync.sweep(key,value);};
      input.onchange=()=>{const sync=this.live();if(!sync)return w.run(()=>legacy(Number(input.value)));const value=Number(input.value);if(field==='gain')this.liveControl.flush(`gain:${laneId}`);w.run(()=>this.finish(key,value,label));};
      return input;
    };
    slider('gain','gain',(input,value)=>{input.title=gainTitle(value);},value=>w.action('set_track_gain',{track_id:laneId,gain:value}),'Moved gain slider');
    const pan=slider('pan','pan',(input,value)=>{const text=panText(value);input.title=text+'; double-click to center';input.setAttribute('aria-valuetext',text);},value=>w.lanePan.set(laneId,value),'Moved pan slider');
    if(pan)pan.ondblclick=event=>{event.preventDefault();event.stopPropagation();pan.value='0';pan.oninput();pan.onchange();};
    const muted=()=>!!c?.mute||(w.getProject().mutedTracks||[]).includes(track.index);
    const mute=row.querySelector('[data-action=mute]');
    if(mute)mute.onclick=()=>{const sync=this.live();if(!sync)return w.run(()=>w.action('set_track_muted',{track_id:laneId,muted:!muted()}));const key=mixKey('lane',laneId,'muted'),next=!this.current(key,muted());this.paintOptimistic(key,next);w.run(()=>sync.set(key,next,{debounce:false}));};
    const solo=row.querySelector('[data-action=solo]');
    if(solo)solo.onclick=event=>{const sync=this.live();if(!sync)return w.run(()=>w.action('set_track_soloed',{track_id:laneId,soloed:!w.trackSolo(track)}));w.run(()=>this.solo(track,{additive:!!event?.shiftKey}));};
  }
  paintOptimistic(key,value){this.sync?.local.set(key,value);this.paint([key]);}
  /** Tracks > Mute/Unmute and Tracks > Pan: one all-or-nothing mix step (one revision, one Undo entry) for several lanes. */
  async setMany(field,value,tracks,label){
    const sync=this.live(),entries=tracks.filter(track=>track?.laneId).map(track=>[mixKey('lane',track.laneId,field),value]).filter(([key])=>!sync||!Object.is(sync.value(key),value));
    if(!sync)throw new Error('The live mixer is not connected yet. Use the track controls, or try again in a moment.');
    if(!entries.length)return null;
    return this.applyTurn(entries,label);
  }
  /** Several controls at once: shown now, saved as one step in their turn. */
  applyTurn(entries,label){
    const sync=this.sync,fallback=key=>{const [,id,field]=key.split(':'),channel=this.w.getProject().channels?.find(row=>row.laneId===id||row.id===id);return field==='gain'?channel?.volume:field==='pan'?channel?.pan:field==='muted'?!!channel?.mute:!!channel?.solo;};
    const before=entries.map(([key])=>[key,this.current(key,fallback(key))]);return this.turn(label,entries,before,()=>sync.apply(entries,{label}));
  }
  /** Audacity "Simple" solo: exclusive unless Shift is held; several lanes change in one mix:apply step. */
  solo(track,{additive=false}={}){
    const sync=this.ensure(),w=this.w,key=mixKey('lane',track.laneId,'soloed'),next=!this.current(key,w.trackSolo?.(track)??!!track.channel?.solo);
    const others=w.tracks.filter(row=>row.laneId&&row.laneId!==track.laneId&&this.current(mixKey('lane',row.laneId,'soloed'),w.trackSolo?.(row)??!!row.channel?.solo));
    if(additive||!next||!others.length){this.paintOptimistic(key,next);return sync.set(key,next,{debounce:false});}
    return this.applyTurn([[key,true],...others.map(row=>[mixKey('lane',row.laneId,'soloed'),false])],`Solo ${track.name||'track'}`);
  }
  bindMaster(input){
    if(!input)return;const key=mixKey('master','master','gain');
    // Playback level: live while it moves (setMasterGain persist:false), saved once on release. Like the
    // playback volume it is modeled on, it is not an Edit → Undo entry.
    const saved=()=>Number(this.w.getProject().master??1);
    input.onpointerdown=()=>{const sync=this.live();if(!sync)return;this.press(true,key);sync.begin(key,saved());};
    input.onpointerup=input.onpointercancel=()=>this.released(key,input);
    input.oninput=()=>{const sync=this.live();if(!sync)return;if(!sync.dragStart.has(key))sync.begin(key,saved());sync.sweep(key,Number(input.value));};
    input.onchange=()=>{const sync=this.live();if(!sync)return this.w.run(()=>this.w.edit(()=>this.w.getProject().master=Number(input.value)));this.w.run(()=>sync.commit(key,Number(input.value)));};
  }
  stop(){this.sync?.stop();this.sync=null;}
}
export {sameMixValue};
