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
  if(!event?.id||typeof event.id!=='string')return null;
  const channel=channels.get(event.sourceId);
  // Once the room projects an edit back into the score, the event id is
  // fl:<channel>:s-<original id>. It still addresses the same piano key.
  const projected=/^fl:(\d+):s-(.+)$/.exec(event.id);
  if(projected&&projected[1]!==String(channel))return null;
  const id=projected?.[2]??event.id;
  if(events.has(id))return null;
  events.set(id,event);
  if(event.type!=='sample'||!Number.isSafeInteger(channel)||
     !/^(?:[a-f0-9]{8}|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i.test(id))continue;
  const {startTick,durationTick,velocity}=event,k=event.note??event.pitch;
  if(!Number.isFinite(startTick)||startTick<0||!Number.isFinite(durationTick)||durationTick<=0||
     !Number.isSafeInteger(k)||k<0||k>127||!Number.isFinite(velocity)||velocity<=0||velocity>1)continue;
  const value={t:Math.round(startTick*ppq/dto.ppq),k,l:Math.max(1,Math.round(durationTick*ppq/dto.ppq)),v:velocity};
  if(event.muted)value.m=true;
  notes.set(id,{key:`pn/${imp.patternId}/${channel}/s-${id}`,value,projected:!!projected});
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
  if((!prior&&note.projected)||(prior?.key!==note.key&&old.events.has(id)))continue;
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

// The room may publish the canonical score and advance its revision after
// the initial REST receipt. Re-read when the host observes the update, via
// the existing idle-only queue. Never retry a rejected write here.
export function flSamplerRefresh(engine){
 let pending=null;
 return {
  sent(){pending={id:engine.projectId,load:engine.loadVersion,context:engine.session.contextVersion};},
  updated(project){
   if(!pending||!project?.id||project.id!==pending.id)return;
   const scope=pending;pending=null;
   if(engine.projectId===scope.id&&engine.loadVersion===scope.load&&engine.session.contextVersion===scope.context)
    engine.scheduleInteractiveRefresh(true);
  },
 };
}

// A room projection may replace both the event ID and the sample source ID.
// Only the stable FL pattern/channel/key proves these are the same piano note.
export function projectedSamplerId(before,saved,id){
 const dto=p=>p.cloudRaw?.data?.pattern?p.cloudRaw.data:p.cloudRaw;
 const a=dto(before),b=dto(saved);
 if(!a?.ppq||a.ppq!==b?.ppq)return null;
 const first=samplerNotes(a,a.ppq),latest=samplerNotes(b,b.ppq);
 // Later gestures already use fl:<channel>:s-<id>. Both score maps are
 // indexed by the original id. Match the full old id before accepting an
 // alias, so a mismatched channel or a stale raw id cannot select a note.
 if(typeof id!=='string')return null;
 const key=id.replace(/^fl:\d+:s-/,'');
 if(first?.events.get(key)?.id!==id)return null;
 const old=first.notes.get(key),current=latest?.notes.get(key);
 if(!old||!current?.projected||old.key!==current.key||!same(old.value,current.value))return null;
 return latest.events.get(key).id;
}
