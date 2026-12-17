import {flSourceRef} from './fl-channel-ref.js';

// The FL bridge owns rack grids, native notes and plug-in notes. A pitched sampler
// event can be saved without a matching piano key. Reuse the bridge's s-<event>
// identity so its later projection and this one address exactly the same note.
function samplerNotes(dto,ppq){
 const score=dto?.pattern,imp=score?.importSource;
 if(imp?.format!=='flp'||!Number.isSafeInteger(imp.patternId)||imp.patternId<1||imp.patternId>9999||
    !Array.isArray(score.events)||!Array.isArray(score.sources)||!Number.isSafeInteger(dto.ppq)||dto.ppq<=0)return null;
 const channels=new Map(),events=new Map(),notes=new Map();
 for(const source of score.sources){
  if(!source?.id||channels.has(source.id))return null;
  const ref=flSourceRef(source,dto);
  channels.set(source.id,source.kind==='sample'?ref?.channel:null);
 }
 for(const event of score.events){
  if(!event?.id||events.has(event.id))return null;
  events.set(event.id,event);
  const channel=channels.get(event.sourceId);
  if(event.type!=='sample'||!Number.isSafeInteger(channel)||typeof event.id!=='string'||
     !/^(?:[a-f0-9]{8}|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i.test(event.id))continue;
  const {startTick,durationTick,velocity}=event,k=event.note??event.pitch;
  if(!Number.isFinite(startTick)||startTick<0||!Number.isFinite(durationTick)||durationTick<=0||
     !Number.isSafeInteger(k)||k<0||k>127||!Number.isFinite(velocity)||velocity<=0||velocity>1)continue;
  const value={t:Math.round(startTick*ppq/dto.ppq),k,l:Math.max(1,Math.round(durationTick*ppq/dto.ppq)),v:velocity};
  if(event.muted)value.m=true;
  notes.set(event.id,{key:`pn/${imp.patternId}/${channel}/s-${event.id}`,value});
 }
 return {number:imp.patternId,events,notes};
}
function same(a,b){
 if(Array.isArray(a))a={t:a[0],k:a[1],l:a[2],v:a[3]};
 return a?.t===b.t&&a.k===b.k&&a.l===b.l&&!!a.m===!!b.m&&Math.round(a.v*127)===Math.round(b.v*127);
}

/** Diff the acknowledged edit, never the whole score. Don't resurrect stale
 * notes or overwrite a concurrent DAW edit. Preserve native note controls. */
export function flSamplerNoteOps(state,before,after){
 if(!Number.isSafeInteger(state?.ppq)||state.ppq<=0||state.ppq>9600)return [];
 const old=samplerNotes(before,state.ppq),next=samplerNotes(after,state.ppq),ops=[];
 if(!old||!next||old.number!==next.number)return ops;
 for(const [id,note] of next.notes){
  const prior=old.notes.get(id),live=state[note.key];
  if(prior?.key!==note.key&&old.events.has(id))continue;
  if(same(live,note.value)||prior&&same(prior.value,note.value))continue;
  if(prior?!same(live,prior.value):live!=null)continue;
  const value={...(!Array.isArray(live)&&live||{}),...note.value};
  if(!note.value.m)delete value.m;
  ops.push([note.key,value]);
 }
 for(const [id,note] of old.notes){
  if(!next.events.has(id)&&same(state[note.key],note.value))ops.push([note.key,null]);
 }
 return ops;
}
