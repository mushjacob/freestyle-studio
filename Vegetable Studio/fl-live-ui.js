/** FL Studio's effect slots and automation clips in the page, on the project's live room (fl-room.js).
 *
 * `installFlLive(deps)` returns:
 *  - `sync()`             the project changed or loaded: join the room of an FL-shaped project, leave otherwise;
 *  - `mixerTrack(row)`    the FL mixer track of a Mixer row (Master = 0, an insert row = its number), else null;
 *  - `renderEffects(row)` paints the row's ten FL slots into the effect rack; false when the row is not FL's;
 *  - `paintAutomation()`  draws FL's automation clips on the Playlist (call after the Playlist is rendered);
 *  - `createAutomation(target, {value, label})` a new automation clip at the playhead's bar, 4 bars long;
 *  - `automationItem(target, value, label)` the "Create automation clip" menu tuple;
 *  - `openParams(target)` the parameter panel of `{kind:'fx', mixerTrack, slot}` or `{kind:'gen', channel}`, and
 *    `openEq(mixerTrack)` the mixer track's three-band EQ (fl-plugin-panel.js);
 *  - `canStretch(channel, assume)` whether FL can time-stretch the channel (a Sampler or an Audio Clip as the room
 *    says, else `assume`), and `openStretch(channel)` its "Time stretching" panel (fl-time-stretch-panel.js);
 *  - `send(ops)`, `state()`, `room`.
 *
 * Nothing is drawn or sent for a project that is not FL-shaped, and nothing is sent when the host's room cannot
 * carry ops: the person is told so instead.
 */
import {paintFlWave} from './fl-live-wave.js';
import {bindSlotMix,slotMixMarkup,slotMixState} from './mixer-slot-mix.js';
import {FL_UNAPPLIED_AFTER_MS,FlUnapplied} from './fl-plugin-params.js';
import {createFlPluginPanels} from './fl-plugin-panel.js';
import {flStretchSupported} from './fl-time-stretch.js';
import {createFlStretchPanels} from './fl-time-stretch-panel.js';
import {FlPendingWrites,createFlRoom,flEffectMixOps,flEffectSlots,flEffectAddOps,flEffectRemoveOps,flEffectEnableOps,flEffectNames,flAutomationClips,flAutomationCreateOps,flAutomationClipOps,flAutomationSliceOps,flAutomationClipDeleteOps,flAutomationPointsOps,flChannelWordsKnown,FL_CHANNEL_AUTOMATION,flRoomPpq,flRoomAudioClips} from './fl-room.js';

const SVG='http://www.w3.org/2000/svg';
const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));

/** Playlist geometry of an automation clip, in beats: pure, for the painter and its tests. */
export function automationClipBeats(clip,ppq){return{start:clip.start/ppq,length:clip.length/ppq};}
/** SVG path (viewBox 0 0 1000 100) of the part of the envelope the clip plays: from `offset` ticks into it, `length`
 * ticks long. It starts and ends at the envelope's value there; past the last point the value holds. */
export function automationPath(points,length,offset=0){
 if(!points.length||!(length>0))return'';
 const from=Math.max(0,Number(offset)||0),to=from+length,x=tick=>Math.round(clamp((tick-from)/length,0,1)*10000)/10,y=value=>Math.round((1-clamp(value,0,1))*1000)/10;
 const at=tick=>{if(tick<=points[0][0])return points[0][1];for(let i=1;i<points.length;i++)if(tick<=points[i][0]){const [t0,v0]=points[i-1],[t1,v1]=points[i];return t1===t0?v1:v0+(v1-v0)*(tick-t0)/(t1-t0);}return points[points.length-1][1];};
 let path=`M0 ${y(at(from))}`;
 for(const point of points){if(point[0]<=from)continue;if(point[0]>=to)break;path+=` L${x(point[0])} ${y(point[1])}`;}
 return `${path} L1000 ${y(at(to))}`;
}
/** A trimmed automation clip, in ticks. `edge` 'end': the right edge moved by `delta` (length only). 'start': the left
 * edge moved by `delta`: start and offset move with it and the length shrinks or grows; the edge cannot pass the
 * envelope's first tick, tick 0 of the Playlist, or the other edge. Returns `{start, length, offset}`. */
export function trimAutomationClip(clip,edge,delta,minimum=1){
 const start=clip.start,length=clip.length,offset=clip.offset||0,least=Math.max(1,Math.round(minimum));
 if(edge==='end')return{start,length:Math.max(least,Math.round(length+delta)),offset};
 const moved=Math.round(clamp(delta,-Math.min(offset,start),length-least));
 return{start:start+moved,length:length-moved,offset:offset+moved};
}
/** A moved point: its tick stays between its neighbours (the first stays at 0) and inside the value range. */
export function movePoint(points,index,tick,value){
 const next=points.map(point=>point.slice()),before=index>0?next[index-1][0]:0,after=index<next.length-1?next[index+1][0]:Infinity;
 next[index][0]=index===0?0:Math.round(clamp(tick,before,after));next[index][1]=Math.round(clamp(value,0,1)*10000)/10000;return next;
}
/** A point added at a tick, keeping order. Returns `{points, index}`. */
export function addPoint(points,tick,value){
 const next=points.map(point=>point.slice()),at=Math.max(0,Math.round(tick));let index=next.findIndex(point=>point[0]>at);if(index<0)index=next.length;
 next.splice(index,0,[at,Math.round(clamp(value,0,1)*10000)/10000,0,0]);return{points:next,index};
}

export function installFlLive({channelAutomation=FL_CHANNEL_AUTOMATION,getHost=()=>null,getBpm=()=>120,getProjectId=()=>null,getRoom,getRawProject,isFlProject,$,esc,menu,toast,fail,textDialog,uid,getBarWidth,getBeatsPerBar=()=>4,getSnapBeats=()=>0,getPlayheadBeat=()=>0,canEdit=()=>true,openEffectWindow=null,onRoomChange=()=>{},log=()=>{},document:doc=globalThis.document,later=(fn,ms)=>globalThis.setTimeout(fn,ms),confirmMs=6000,getPairedAudioKeys=null,dialog=null,raiseWindow=()=>{},now=()=>Date.now()}={}){
 const room=createFlRoom({getRoom,log});
 let membershipProject=null,active=false,dragging=false,repaintWanted=false,effectsRow=null,lastPress=null;
 const state=()=>active?room.state():{};
 const flProject=()=>{try{return !!isFlProject();}catch{return false;}};
 function send(ops){room.send(ops);log('fl-room-send',{keys:ops.map(op=>op[0]).slice(0,8)});return true;}
 const guarded=fn=>(...args)=>{try{if(!canEdit())return toast('Finish the current edit first.');return fn(...args);}catch(error){fail(error);}};
 // What a member reports as not applied in its DAW (a `signal` `{freestyleLevel: 1, unapplied: [key, ...]}`), heard
 // on the host's room next to the ops; the roster says which desktops are there.
 const unapplied=new FlUnapplied();
 let heardRoom=null,stopSignal=null,stopPresence=null;
 const hostRoom=()=>{try{return getRoom?.()||null;}catch{return null;}};
 const panels=createFlPluginPanels({dialog,esc,raise:raiseWindow,log,sessionDeps:()=>({getState:state,send,unapplied,now,
  selfId:()=>{try{return hostRoom()?.selfId?.()||null;}catch{return null;}},peers:()=>{try{return hostRoom()?.peers?.()||[];}catch{return[];}},
  joined:()=>active&&room.joined,canSend:()=>active&&room.canSend,setEnabled:(track,slot,entry,enabled)=>guarded(()=>setEffectEnabled(track,slot,entry,enabled))(),onError:error=>fail(error)})});
 // The "Time stretching" panels: one per Sampler or Audio Clip channel, on `ct/<channel>`.
 const stretchPanels=createFlStretchPanels({dialog,esc,raise:raiseWindow,log,sessionDeps:()=>({getState:state,send,unapplied,now,getBpm,getBeatsPerBar,
  peers:()=>{try{return hostRoom()?.peers?.()||[];}catch{return[];}},joined:()=>active&&room.joined,canSend:()=>active&&room.canSend,onError:error=>fail(error)})});
 function notice(){
  panels.notice();stretchPanels.notice();
  try{onRoomChange({ops:[],own:false,effects:!!effectsRow});}catch(error){log('fl room change failed',error);}
 }
 function listen(){
  const target=active?hostRoom():null;if(target===heardRoom)return;
  stopSignal?.();stopPresence?.();stopSignal=stopPresence=null;heardRoom=target;unapplied.reset();if(!target)return;
  stopSignal=typeof target.onSignal==='function'?target.onSignal((from,data)=>{
   if(!unapplied.signal(from,data))return;
   log('fl-unapplied',{from,keys:Array.isArray(data?.unapplied)?data.unapplied.length:null,over:!!data?.over});
   const due=unapplied.due(now());if(due!==null)later(notice,due+20);
   notice();
  })||null:null;
  stopPresence=typeof target.onPresence==='function'?target.onPresence(list=>{unapplied.peers((Array.isArray(list)?list:[]).map(peer=>peer?.id));notice();})||null:null;
 }
 function sync(){
  const want=flProject(),projectId=getProjectId();
  // The host resets its holds on a project switch, even between two FL projects.
  if(active&&membershipProject!==projectId){panels.closeAll();stretchPanels.closeAll();room.reset();active=false;}
  membershipProject=projectId;
  if(want&&!active){active=true;room.start().then(()=>changed({reset:true}),()=>{});}
  else if(!want&&active){active=false;room.stop();changed({reset:true});}
  else if(want&&!room.joined&&room.available)room.start().then(()=>changed({reset:true}),()=>{});
  if(!active){panels.closeAll();stretchPanels.closeAll();}
  listen();
 }
 // An effect's on/off as this page asked for it, until the room confirms it (FlPendingWrites, fl-room.js).
 const pendingFx=new FlPendingWrites();
 const onOff=value=>(Array.isArray(value)?value[value.length-1]:value)===0||value===false?'bypassed':'on';
 function setEffectEnabled(track,slot,entry,enabled){
  const [op]=flEffectEnableOps({mixerTrack:track,slot,name:entry.name,enabled}),[key,value]=op,previous=state()[key]??[entry.name,entry.enabled?1:0];
  send([op]);pendingFx.sent(key,value,previous);log('fl-effect-enable-sent',{key,enabled:!!enabled});
  unapplied.wrote(key,now());later(()=>{if(unapplied.status(key,now()))notice();},FL_UNAPPLIED_AFTER_MS+50);
  later(()=>{
   const unconfirmed=pendingFx.expire(key,value);if(!unconfirmed)return;
   // No echo: the room never took the change, so FL Studio was not told. Put the old state back (sent again in
   // case the room is reachable after all) and say so.
   log('fl-effect-enable-unconfirmed',{key});
   try{if(active&&room.joined)send([[key,unconfirmed.previous]]);}catch(error){log('fl effect revert failed',error);}
   toast(`${entry.name} was not ${enabled?'enabled':'bypassed'}: the live room did not confirm it.`);
   changed({ops:[],own:true});
  },confirmMs);
  changed({ops:[],own:true,local:true});
 }
 function changed(detail){
  try{
   for(const result of pendingFx.room(detail,state())){
    log('fl-effect-enable-'+result.outcome,{key:result.key});
    if(result.outcome==='overruled'&&result.value!=null)toast(`FL Studio kept the effect ${onOff(result.value)}.`);
   }
  }catch(error){log('fl effect confirm failed',error);}
  panels.room(detail);stretchPanels.room(detail);
  if(dragging){repaintWanted=true;return;}
  try{paintAutomation();}catch(error){log('fl automation paint failed',error);}
  try{if(effectsRow)onRoomChange({...detail,effects:true});else onRoomChange(detail);}catch(error){log('fl room change failed',error);}
 }
 room.onChange(changed);

 // ---------------------------------------------------------------- effect slots
 function mixerTrack(row){
  if(!active||!row)return null;
  if(row.kind==='flInsert'&&Number.isSafeInteger(row.fl?.insert))return row.fl.insert;
  if(row.kind==='bus'&&row.id==='master')return 0;
  return null;
 }
 function effectMenu(event,track,slot,occupied){
  const names=flEffectNames(state()),add=name=>guarded(()=>{send(flEffectAddOps({mixerTrack:track,slot,name}));toast(`${name} → ${track===0?'Master':`Insert ${track}`} slot ${slot}. FL Studio loads it.`);});
  const items=[];
  if(occupied){
   items.push(['Parameters…','',()=>openParams({kind:'fx',mixerTrack:track,slot})]);
   if(typeof openEffectWindow==='function')items.push(['Open plug-in window','',()=>{try{openEffectWindow(track,slot);}catch(error){fail(error);}}]);
   items.push([occupied.enabled?'Bypass':'Enable','',guarded(()=>setEffectEnabled(track,slot,occupied,!occupied.enabled))]);
   items.push(['Remove','',guarded(()=>{send(flEffectRemoveOps({mixerTrack:track,slot}));toast(`${occupied.name} removed from slot ${slot}.`);})]);
   items.push(['Replace with…','',()=>{},true,'Pick a plug-in below']);
  }
  for(const name of names)items.push([name,'',add(name)]);
  items.push(['Other plug-in…','',()=>textDialog('Add an FL Studio effect','Plug-in name, as FL Studio lists it','',name=>add(name)())]);
  menu(event,items);
 }
 /** "Not applied in <member>'s DAW" for a slot's bypass this page wrote and a member still lists after 2 s, else ''. */
 function refusal(track,entry){
  const refused=unapplied.status(`fx/${track}/${entry.slot-1}/enabled`,now());if(!refused)return'';
  const peer=(hostRoom()?.peers?.()||[]).find(item=>item?.id===refused.from),name=typeof peer?.name==='string'&&peer.name.trim()?peer.name.trim():'another member';
  return`Not applied in ${name}’s DAW · click to ${entry.enabled?'bypass':'enable'}`;
 }
 /** The parameter panel of a mixer effect slot or a channel's plug-in. */
 function openParams(target,options){
  try{
   if(!active)throw Object.assign(new Error('Open an FL Studio project to see FL Studio’s plug-in parameters.'),{code:'fl_room_unavailable'});
   return panels.open(target,options);
  }catch(error){fail(error);return null;}
 }
 /** The three-band EQ of a mixer track (Master = 0). */
 function openEq(track,name=null){return openParams({kind:'eq',mixerTrack:track},{label:`${name||(track===0?'Master':`Insert ${track}`)} · Equalizer`});}
 /** Whether FL can time-stretch Channel Rack channel `channel` (from 0): a Sampler or an Audio Clip, as the room
  * says. `assume` answers for a channel the room says nothing about (what the caller knows of it). False outside
  * an FL project. */
 function canStretch(channel,assume=false){if(!active||!Number.isSafeInteger(channel)||channel<0)return false;const supported=flStretchSupported(state(),channel);return supported===null?!!assume:supported;}
 /** The "Time stretching" panel of a Sampler or Audio Clip channel. */
 function openStretch(channel,options){
  try{
   if(!active)throw Object.assign(new Error('Open an FL Studio project to change FL Studio’s time stretching.'),{code:'fl_room_unavailable'});
   return stretchPanels.open(channel,options);
  }catch(error){fail(error);return null;}
 }
 function renderEffects(row){
  const track=mixerTrack(row);effectsRow=null;if(track===null)return false;
  const host=$('#effect-rack');if(!host)return false;effectsRow=row.key;
  // Local and remote room ops both request a repaint. Keep the range input under the pointer.
  if(host.querySelector?.(`[data-fl-mixer-track="${track}"] [data-slot-mix]:active`))return true;
  const title=`<div class="effects-title"><span class="effect-lane-name">${esc(row.name||(track===0?'Master':`Insert ${track}`))}</span>${room.available&&room.joined&&typeof dialog==='function'?`<button type="button" class="fl-eq-open" data-fl-eq title="This mixer track’s EQ in FL Studio (three bands)">EQ</button>`:''}</div>`;
  if(!room.available){host.innerHTML=`${title}<p class="effect-read-status" role="status">This Freestyle host does not pass FL Studio’s effect slots to the browser yet.</p>`;return true;}
  if(!room.joined){host.innerHTML=`${title}<p class="effect-read-status" role="status">Connecting to FL Studio’s live room…</p>`;return true;}
  const slots=flEffectSlots(state(),track),channels=Array.isArray(row.fl?.channels)&&row.fl.channels.length?`<p class="fl-insert-channels" title="Channels routed to this insert">← ${esc(row.fl.channels.map(channel=>channel.name).join(', '))}</p>`:'';
  host.innerHTML=`${title}<div class="effect-slots fl-effect-slots" data-fl-mixer-track="${track}">${slots.map(entry=>entry.name
   ?`<div class="effect-slot effect-slot-loaded${entry.enabled?'':' bypassed'}"><button class="cloud-plugin-slot effect-open" data-fl-slot="${entry.slot}" title="Slot ${entry.slot} · ${esc(entry.name)} in FL Studio · click for options"><span class="effect-slot-arrow" aria-hidden="true">▸</span><span class="effect-slot-name">${esc(entry.name)}</span></button>${slotMixMarkup(entry.slot-1,slotMixState(entry,{feature:true}))}<button class="effect-slot-led" data-fl-bypass="${entry.slot}"${pendingFx.pending(`fx/${track}/${entry.slot-1}/enabled`)?' data-pending="1" aria-busy="true"':''}${refusal(track,entry)?' data-fl-note="unapplied"':''} aria-label="${entry.enabled?'Bypass':'Enable'} ${esc(entry.name)}" aria-pressed="${entry.enabled}" title="${esc(refusal(track,entry)||(entry.enabled?'On · click to bypass':'Bypassed · click to enable'))}"></button></div>`
   :`<button class="effect-slot empty-effect-slot" data-fl-slot="${entry.slot}" title="Add an FL Studio effect to slot ${entry.slot}"><span class="effect-slot-arrow" aria-hidden="true">▸</span><span class="effect-slot-name">Slot ${entry.slot}</span></button>`).join('')}</div>${channels}`;
  for(const button of host.querySelectorAll('[data-fl-eq]'))button.onclick=event=>{event?.stopPropagation?.();openEq(track,row.name);};
  const projectId=getRawProject?.()?.id;
  const writeMix=({plugin,value})=>{
   if(!canEdit()||getRawProject?.()?.id!==projectId)throw new Error('Finish the current edit first.');
   send(flEffectMixOps(state(),{mixerTrack:track,slot:plugin.slot,name:plugin.name,mix:value}));
  };
  bindSlotMix(host,{
   getPlugin:index=>slots[index],
   getState:plugin=>slotMixState(plugin,{feature:true}),
   onLive:writeMix,onCommit:writeMix,onError:fail,
  });
  for(const knob of host.querySelectorAll('[data-slot-mix]')){
   const repaint=()=>later(()=>{if(knob.isConnected)onRoomChange({effects:true});},0);
   knob.addEventListener('pointerup',repaint);
   knob.addEventListener('pointercancel',repaint);
  }
  for(const button of host.querySelectorAll('[data-fl-slot]'))button.onclick=event=>{const slot=Number(button.dataset.flSlot),entry=flEffectSlots(state(),track)[slot-1],r=button.getBoundingClientRect();effectMenu({clientX:event?.clientX||r.left,clientY:event?.clientY||r.bottom,preventDefault(){},stopPropagation(){}},track,slot,entry.name?entry:null);};
  for(const button of host.querySelectorAll('[data-fl-bypass]'))button.onclick=guarded(event=>{event?.stopPropagation?.();const slot=Number(button.dataset.flBypass),entry=flEffectSlots(state(),track)[slot-1];if(entry.name)setEffectEnabled(track,slot,entry,!entry.enabled);});
  return true;
 }

 // ---------------------------------------------------------------- automation clips
 const pxPerBeat=()=>getBarWidth()/getBeatsPerBar();
 const snap=beats=>{const step=Number(getSnapBeats())||0;return step>0?Math.round(beats/step)*step:beats;};
 function laneAt(clientY){for(const lane of doc.querySelectorAll('#track-lanes .lane-grid[data-track]')){const r=lane.getBoundingClientRect();if(clientY>=r.top&&clientY<r.bottom)return lane;}return null;}
 function clipByKey(key){return flAutomationClips(state()).find(clip=>clip.key===key)||null;}
 function gesture(event,handlers){
  if(event.button!==0||event.isPrimary===false)return;event.preventDefault();event.stopPropagation();
  const id=event.pointerId,view=doc.defaultView||globalThis;dragging=true;
  const done=()=>{view.removeEventListener('pointermove',move,true);view.removeEventListener('pointerup',end,true);view.removeEventListener('pointercancel',cancel,true);dragging=false;repaintWanted=false;};
  const move=e=>{if(e.pointerId!==id)return;e.preventDefault();e.stopPropagation();try{handlers.move(e);}catch(error){log('fl automation drag failed',error);}};
  const end=e=>{if(e.pointerId!==id)return;e.stopPropagation();done();try{handlers.end(e);}catch(error){fail(error);}paintAutomation();};
  const cancel=e=>{if(e.pointerId!==id)return;done();paintAutomation();};
  view.addEventListener('pointermove',move,true);view.addEventListener('pointerup',end,true);view.addEventListener('pointercancel',cancel,true);
 }
 function paintAutomation(){
  const host=$('#track-lanes');if(!host)return;
  for(const old of host.querySelectorAll('.fl-automation-clip'))old.remove();
  const oldTakes=new Map(Array.from(host.querySelectorAll('.fl-take-clip'),el=>[el.dataset.flTake,el]));
  if(!active||!room.joined){for(const el of oldTakes.values())el.remove();return;}
  const picture=state(),ppq=flRoomPpq(picture),perBar=getBeatsPerBar();
  // Audio clips FL Studio has that the project has no clip for (a take recorded in FL): shown where FL has them, as a
  // read-only waveform when the media is available. Nothing is drawn until the caller knows which of FL's clips the project's own clips are.
  const paired=getPairedAudioKeys?.();
  if(paired)for(const clip of flRoomAudioClips(picture)){
   if(paired.has(clip.key))continue;const lane=host.querySelector(`.lane-grid[data-track="${clip.track-1}"]`);if(!lane)continue;
   const source=picture[clip.key],ref=picture[`cs/${clip.channel}`]?.f;
   const offset=Math.max(0,Number(source.ss)||0),end=Number(source.se)>offset?Number(source.se):offset+clip.length;
   const tickSeconds=60/getBpm()/ppq;
   const width=clip.length/ppq/perBar*(getBarWidth?.()||100),old=oldTakes.get(clip.key);
   const signature=JSON.stringify([getProjectId(),ref,clip.start,clip.length,clip.channel,clip.name,clip.muted,offset,end,tickSeconds,width,ppq,perBar]);
   if(old?.parentNode===lane&&old.dataset.waveSignature===signature){oldTakes.delete(clip.key);continue;}
   const el=doc.createElement('div');el.dataset.waveSignature=signature;el.className=`clip fl-take-clip${clip.muted?' muted-item':''}`;el.dataset.flTake=clip.key;el.dataset.flChannel=String(clip.channel);
   el.style.left=`calc(${clip.start/ppq/perBar} * var(--bar))`;el.style.width=`calc(${clip.length/ppq/perBar} * var(--bar))`;
   el.title=`${clip.name} · Live audio in FL Studio. Awaiting a saved Studio clip.`;
   const title=doc.createElement('div');title.className='clip-title fl-take-title';title.textContent=`≋ ${clip.name}`;el.append(title);
   const note=doc.createElement('div');note.className='fl-take-note';note.textContent='Live FL Studio clip';el.append(note);lane.append(el);
   el.oncontextmenu=event=>{event.preventDefault();event.stopPropagation();menu(event,[['Time stretching…','FL Studio',()=>openStretch(clip.channel)]]);};
   paintFlWave(el,note,getHost(),getProjectId(),ref,offset*tickSeconds,end*tickSeconds,width);
  }
  for(const el of oldTakes.values())el.remove();
  for(const clip of flAutomationClips(picture)){
   const lane=host.querySelector(`.lane-grid[data-track="${clip.track-1}"]`);if(!lane)continue;
   const beats=automationClipBeats(clip,ppq),el=doc.createElement('div');
   el.className=`clip fl-automation-clip${clip.muted?' muted-item':''}`;el.dataset.flAutomation=clip.key;el.dataset.flChannel=String(clip.channel);
   el.style.left=`calc(${beats.start/perBar} * var(--bar))`;el.style.width=`calc(${beats.length/perBar} * var(--bar))`;el.style.touchAction='none';
   el.title=`${clip.name} · automation clip in FL Studio · drag to move, drag an edge of its title to trim, double-click the curve to add a point, right-click for options`;
   const title=doc.createElement('div');title.className='clip-title fl-automation-title';title.textContent=`⌁ ${clip.name}`;el.append(title);
   const body=doc.createElement('div');body.className='fl-automation-body';
   const svg=doc.createElementNS(SVG,'svg');svg.setAttribute('viewBox','0 0 1000 100');svg.setAttribute('preserveAspectRatio','none');svg.setAttribute('class','fl-automation-curve');
   const line=doc.createElementNS(SVG,'path');line.setAttribute('d',automationPath(clip.points,clip.length,clip.offset));line.setAttribute('class','fl-automation-line');line.setAttribute('vector-effect','non-scaling-stroke');svg.append(line);body.append(svg);
   clip.points.forEach((point,index)=>{
    if(point[0]<clip.offset||point[0]>clip.offset+clip.length)return;const handle=doc.createElement('span');handle.className='fl-automation-point';handle.dataset.flPoint=String(index);handle.style.left=`${(point[0]-clip.offset)/clip.length*100}%`;handle.style.top=`${(1-point[1])*100}%`;handle.title=`Point ${index+1}: ${Math.round(point[1]*100)}% · drag to move, right-click to delete`;
    handle.onpointerdown=event=>{if(!canEdit())return;let points=clip.points;gesture(event,{move:e=>{const r=body.getBoundingClientRect();points=movePoint(clip.points,index,clip.offset+(e.clientX-r.left)/r.width*clip.length,1-(e.clientY-r.top)/r.height);handle.style.left=`${(points[index][0]-clip.offset)/clip.length*100}%`;handle.style.top=`${(1-points[index][1])*100}%`;line.setAttribute('d',automationPath(points,clip.length,clip.offset));},end:()=>{if(JSON.stringify(points)!==JSON.stringify(clip.points))send(flAutomationPointsOps(clip.channel,points));}});};
    handle.oncontextmenu=event=>{event.preventDefault();event.stopPropagation();if(clip.points.length<=2)return toast('An automation clip keeps two points.');guarded(()=>send(flAutomationPointsOps(clip.channel,clip.points.filter((_,i)=>i!==index))))();};
    body.append(handle);
   });
   el.append(body);
   // Trim handles sit on the title strip's two ends (never over a point). The right one writes the clip's length,
   // the left one its start and the offset into the envelope, as on a pattern clip.
   for(const edge of ['start','end']){
    const grip=doc.createElement('span');grip.className=`fl-automation-trim fl-automation-trim-${edge}`;grip.dataset.flTrim=edge;grip.title=edge==='end'?'Drag to change the clip\'s length':'Drag to trim the clip\'s start';
    grip.onpointerdown=event=>{
     if(event.button!==0||!canEdit())return;const startX=event.clientX;let next={start:clip.start,length:clip.length,offset:clip.offset};
     gesture(event,{move:e=>{const delta=Math.round(snap((e.clientX-startX)/pxPerBeat())*ppq),step=Math.max(1,Math.round((getSnapBeats()||0)*ppq));next=trimAutomationClip(clip,edge,delta,step);el.style.left=`calc(${next.start/ppq/perBar} * var(--bar))`;el.style.width=`calc(${next.length/ppq/perBar} * var(--bar))`;},
      end:()=>{if(next.start!==clip.start||next.length!==clip.length||next.offset!==clip.offset)send(flAutomationClipOps(clip,next));}});
    };
    el.append(grip);
   }
   for(const type of ['click','mousedown','mouseup'])el.addEventListener(type,event=>event.stopPropagation());
   const splitAt=x=>{
    const rect=body.getBoundingClientRect(),at=clip.start+(x-rect.left)*clip.length/rect.width;
    const key='s-au'+uid().replace(/[^A-Za-z0-9]/g,'').slice(0,20);
    const current=clipByKey(clip.key);
    if(!current||['channel','start','length','offset','muted'].some(field=>current[field]!==clip[field]))throw new Error('The automation clip changed. Select the split point again.');
    const ops=flAutomationSliceOps(current,snap(at/ppq)*ppq,key);
    if(state()[ops[1][0]]!=null)throw new Error('The second clip ID is already in use.');
    send(ops);
   };
   el.onpointerdown=event=>{
    if(event.target.closest?.('.fl-automation-point,.fl-automation-trim'))return;if(event.button!==0)return;if(!canEdit())return;
    const tool=$('#playlist')?.dataset.playlistTool;
    if(['slice','mute','erase'].includes(tool)){
     event.preventDefault();event.stopPropagation();lastPress=null;
     guarded(()=>tool==='slice'?splitAt(event.clientX):send(tool==='mute'?flAutomationClipOps(clip,{muted:!clip.muted}):flAutomationClipDeleteOps(clip)))();
     return;
    }
    // A second press in the same place adds a point there (a prevented pointerdown gives no dblclick event).
    {const r=body.getBoundingClientRect(),now=event.timeStamp,twice=lastPress&&lastPress.key===clip.key&&now-lastPress.time<450&&Math.abs(event.clientX-lastPress.x)<5&&Math.abs(event.clientY-lastPress.y)<5;lastPress={key:clip.key,time:now,x:event.clientX,y:event.clientY};
     if(twice&&event.clientY>=r.top){lastPress=null;event.preventDefault();event.stopPropagation();const made=addPoint(clip.points,clip.offset+(event.clientX-r.left)/r.width*clip.length,1-(event.clientY-r.top)/r.height);try{send(flAutomationPointsOps(clip.channel,made.points));}catch(error){fail(error);}return;}}
    const startX=event.clientX;let start=clip.start,track=clip.track,moved=false;
    gesture(event,{move:e=>{if(Math.abs(e.clientX-startX)>2)moved=true;const startBeats=Math.max(0,snap(beats.start+(e.clientX-startX)/pxPerBeat()));start=Math.round(startBeats*ppq);el.style.left=`calc(${startBeats/perBar} * var(--bar))`;const over=laneAt(e.clientY);if(over){const next=Number(over.dataset.track)+1;if(next!==track){track=next;moved=true;}el.style.transform=`translateY(${over.getBoundingClientRect().top-lane.getBoundingClientRect().top}px)`;}},
     end:()=>{if(moved&&(start!==clip.start||track!==clip.track))send(flAutomationClipOps(clip,{start,playlistTrack:track}));}});
   };
   el.oncontextmenu=event=>{if(event.target.closest?.('.fl-automation-point'))return;event.preventDefault();event.stopPropagation();const current=clipByKey(clip.key)||clip;menu(event,[['Split here','',guarded(()=>splitAt(event.clientX))],[current.muted?'Unmute':'Mute','',guarded(()=>send(flAutomationClipOps(current,{muted:!current.muted})))],['Delete','',guarded(()=>{send(flAutomationClipDeleteOps(current));toast(`${current.name} removed from the Playlist.`);})]]);};
   lane.append(el);
  }
 }
 /** Whether a clip for a channel's own volume or pan can be made: this is switched on (FL_CHANNEL_AUTOMATION) and every
  * FL Studio here knows what it moves. */
 function canAutomateChannels(){try{return channelAutomation&&active&&flChannelWordsKnown(hostRoom()?.peers?.());}catch{return false;}}
 /** A new automation clip for `{channel, control}` or `{mixerTrack, control}`: on the first Playlist track with
  * room at the playhead's bar, 4 bars long, flat at the control's current value. */
 function createAutomation(target,{value=.5,label=null}={}){
  if(!active)throw Object.assign(new Error('Open an FL Studio project to make FL automation clips.'),{code:'fl_room_unavailable'});
  // (Asked again here: somebody with an older app may have joined while the menu was open.)
  if(Number.isSafeInteger(target?.channel)&&!canAutomateChannels())throw Object.assign(new Error(!channelAutomation?'A channel’s volume and pan cannot be automated from the browser yet.':'Someone in this session has a Freestyle app that cannot automate a channel’s volume or pan yet. Ask them to update it.'),{code:'fl_words_unknown'});
  const picture=state(),ppq=flRoomPpq(picture),perBar=getBeatsPerBar(),startBeat=Math.max(0,Math.floor((Number(getPlayheadBeat())||0)/perBar)*perBar),start=Math.round(startBeat*ppq),length=Math.round(4*perBar*ppq);
  const busy=new Map();for(const [key,item]of Object.entries(picture)){const m=/^pl\/(\d+)\/[^/]+$/.exec(key);if(!m||!item||typeof item!=='object')continue;const s=Number(item.s),l=Number(item.l);if(s<start+length&&s+l>start)busy.set(Number(m[1]),true);}
  let playlistTrack=1;while(busy.has(playlistTrack)&&playlistTrack<500)playlistTrack++;
  const made=flAutomationCreateOps(picture,{target,playlistTrack,start,length,value,id:`s-au${uid().replace(/[^A-Za-z0-9]/g,'').slice(0,20)}`,name:label});
  send(made.ops);toast(`${made.label||'Automation'} → automation clip on Track ${playlistTrack}. FL Studio makes it.`);
  // FL answers a clip it made with the channel's kind. Without that answer nobody made it (no FL Studio in the room,
  // or the channel number was taken meanwhile): the keys are withdrawn so the page shows no clip FL does not have.
  later(()=>{
   if(!active||!room.joined)return;const now=state();if(now[`ch/${made.channel}/kind`]==='automation'||JSON.stringify(now[made.key])!==JSON.stringify(made.ops[2][1]))return;
   try{send([[made.key,null],[`am/${made.channel}`,null],[`at/${made.channel}`,null]]);}catch(error){log('fl automation withdraw failed',error);}
   toast('FL Studio did not make the automation clip (is FL Studio open in this session?). Nothing was added.');
  },confirmMs);
  return{...made,playlistTrack,start,length};
 }
 function automationItem(target,value,label){
  if(!room.available)return['Create automation clip','FL Studio',()=>toast('This Freestyle host does not pass FL Studio edits from the browser yet.'),true,'The host’s live room cannot send edits'];
  return['Create automation clip','FL Studio',guarded(()=>createAutomation(target,{value,label})),false,`${label||'This control'} → automation clip on FL Studio’s Playlist`];
 }
 return Object.freeze({room,sync,state,send,mixerTrack,renderEffects,openParams,openEq,canStretch,openStretch,panels,stretchPanels,unapplied,paintAutomation,canAutomateChannels,createAutomation,automationItem,get active(){return active;}});
}
