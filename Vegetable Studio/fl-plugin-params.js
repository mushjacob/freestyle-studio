/** FL Studio plug-in parameters and the mixer-track EQ on the project's live room (docs/HOST_CONTRACT.md,
 * "Live DAW room"; the keys beside fl-room.js's).
 *
 * | key | value | written by |
 * | --- | --- | --- |
 * | `px/pw/<ref>` | `{by: member id, t: unix s}`: a view has this plug-in open; rewritten every 30 s, null on close | this page |
 * | `px/pp/<ref>` | `{n: plug-in name, i?, by?, more?, p: [[id, name, kind, lo, hi, unit, [choice, ...]?], ...]}`; kind `c` continuous, `q` stepped, `b` switch, `r` read-only | a desktop with FL Studio |
 * | `px/pd/<ref>/<id>` | the display text of one parameter (`"-3.2 dB"`) | a desktop with FL Studio |
 * | `fx/<track>/<slot-1>/plugin`, `gen/<channel>/plugin` | the plug-in's name: FL takes a parameter only after it | whoever writes a parameter, first in the same batch |
 * | `fx/<track>/<slot-1>/p/<i>`, `gen/<channel>/p/<i>` | one parameter, a bare number 0..1 (4 decimals) | anyone |
 * | `mx/<track>/eq/<band 0-2>` | the mixer track's EQ band `[gain, frequency, bandwidth]`, each 0..1 | anyone |
 * | `px/pd/fl.eq.<track>/<band>` | that band's display `[dB, Hz]` | a desktop with FL Studio |
 *
 * `<ref>` is `fl.fx.<track>.<slot-1>` (a mixer effect slot), `fl.gen.<channel>` (a channel's plug-in) or
 * `fl.eq.<track>` (the mixer track's EQ: it has no list, but a desktop answers its `px/pw` with the band values the
 * room lacks and writes the `[dB, Hz]` texts only while that `px/pw` is there).
 * For FL every list row is `[index, name, "c", 0, 1, ""]`: the text under a control comes from `px/pd`.
 *
 * A member that cannot apply a key says so with a `signal` `{freestyleLevel: 1, unapplied: [key, ...]}` (or
 * `{freestyleLevel: 1, over: 1}` when there are too many to list); the room's value is never put back.
 *
 * Everything here is pure: no DOM, clocks and timers are passed in. */
import {throttleInput} from './live-input-throttle.js';

/** At most 30 ops a second per key while a control is dragged: 36 ms apart, so the value sent at once on release
 * still leaves any one second under 30. */
export const FL_PARAM_SEND_MS=36;
/** A remote value of a key this page just wrote is not shown until this long after its last send. */
export const FL_PARAM_HOLD_MS=300;
export const FL_WANT_REFRESH_MS=30_000;
/** A key a member still lists as unapplied this long after this page wrote it is shown as not applied. */
export const FL_UNAPPLIED_AFTER_MS=2000;
export const FL_PARAM_ROWS_MAX=512;
const record=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const int=value=>Number.isSafeInteger(value);
const finite=value=>typeof value==='number'&&Number.isFinite(value);
const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
const round4=value=>Math.round(value*10000)/10000;
const fail=(message,code='fl_room_invalid')=>Object.assign(new Error(message),{code});
const sameName=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.trim().toLowerCase()===b.trim().toLowerCase();

/** A checked target: `{kind:'fx', mixerTrack 0-126, slot 1-10}`, `{kind:'gen', channel}` or `{kind:'eq', mixerTrack 0-125}`. */
export function flPluginTarget(target){
 if(target?.kind==='fx'&&int(target.mixerTrack)&&target.mixerTrack>=0&&target.mixerTrack<=126&&int(target.slot)&&target.slot>=1&&target.slot<=10)return{kind:'fx',mixerTrack:target.mixerTrack,slot:target.slot};
 if(target?.kind==='gen'&&int(target.channel)&&target.channel>=0&&target.channel<=9999)return{kind:'gen',channel:target.channel};
 if(target?.kind==='eq'&&int(target.mixerTrack)&&target.mixerTrack>=0&&target.mixerTrack<=125)return{kind:'eq',mixerTrack:target.mixerTrack};
 throw fail('Choose an FL Studio effect slot, channel or mixer track.');
}
/** `fl.fx.<track>.<slot-1>`, `fl.gen.<channel>` or `fl.eq.<track>`. */
export function flPluginRef(target){const t=flPluginTarget(target);return t.kind==='fx'?`fl.fx.${t.mixerTrack}.${t.slot-1}`:t.kind==='gen'?`fl.gen.${t.channel}`:`fl.eq.${t.mixerTrack}`;}
/** The room prefix of a plug-in's own keys: `fx/<track>/<slot-1>` or `gen/<channel>`. */
export function flPluginPrefix(target){const t=flPluginTarget(target);if(t.kind==='eq')throw fail('The mixer EQ has no plug-in keys.');return t.kind==='fx'?`fx/${t.mixerTrack}/${t.slot-1}`:`gen/${t.channel}`;}
export const flWantKey=ref=>`px/pw/${ref}`;
export const flCatalogueKey=ref=>`px/pp/${ref}`;
export const flDisplayKey=(ref,id)=>`px/pd/${ref}/${id}`;

/** Ops that say this page has the plug-in open (`now` in ms). */
export function flWantOps(ref,{by,now}){
 if(typeof by!=='string'||!by)throw fail('This page has no member id in the live room yet.','fl_room_not_joined');
 return[[flWantKey(ref),{by,t:Math.floor(now/1000)}]];
}
/** Ops that withdraw this page's want: nothing when another member's want has replaced it. */
export function flWantCloseOps(state,ref,by){const value=state?.[flWantKey(ref)];return record(value)&&value.by===by?[[flWantKey(ref),null]]:[];}

const KINDS=new Set(['c','q','b','r']);
// FL addresses a parameter by its index.
const paramId=value=>{const n=typeof value==='string'&&/^(0|[1-9]\d{0,5})$/.test(value)?Number(value):value;return int(n)&&n>=0&&n<=999999?n:null;};
/** The parameter list a desktop published for `ref`, or null when the room has none:
 * `{name, instance, by, more, stale, params: [{id, name, kind, lo, hi, unit, choices}]}`. Rows that are not
 * `[id, name, kind, ...]` are left out, as are repeated ids and rows past 512. `stale` when the list names another
 * plug-in than `name` (the slot's plug-in now): the desktop has not answered for the new one yet. */
export function flCatalogue(state,ref,{name=null}={}){
 const value=state?.[flCatalogueKey(ref)];if(!record(value)||!Array.isArray(value.p))return null;
 const seen=new Set(),params=[];
 for(const row of value.p){
  if(params.length>=FL_PARAM_ROWS_MAX)break;
  if(!Array.isArray(row))continue;const id=paramId(row[0]);if(id===null||seen.has(id))continue;seen.add(id);
  const choices=Array.isArray(row[6])?row[6].filter(choice=>typeof choice==='string').slice(0,512):[];
  params.push({id,name:typeof row[1]==='string'&&row[1].trim()?row[1].trim().slice(0,128):`Parameter ${id+1}`,kind:KINDS.has(row[2])?row[2]:'c',lo:finite(row[3])?row[3]:0,hi:finite(row[4])?row[4]:1,unit:typeof row[5]==='string'?row[5].slice(0,16):'',choices});
 }
 const listed=typeof value.n==='string'&&value.n.trim()?value.n:null;
 return{name:listed,instance:typeof value.i==='string'?value.i:null,by:typeof value.by==='string'?value.by:null,more:int(value.more)&&value.more>0?value.more:0,stale:!!listed&&typeof name==='string'&&!!name.trim()&&!sameName(listed,name),params};
}
/** A parameter's value in the room (0..1), or null when no member has published it. */
export function flParamValue(state,prefix,id){const value=state?.[`${prefix}/p/${id}`];return finite(value)?clamp(value,0,1):null;}
/** Ops that set one parameter: the plug-in's name first (FL ignores a parameter for another plug-in than the one
 * named), then the bare value. */
export function flParamOps(prefix,name,id,value){
 if(typeof prefix!=='string'||!/^(fx\/\d+\/\d|gen\/\d+)$/.test(prefix))throw fail('Choose an FL Studio plug-in.');
 if(typeof name!=='string'||!name.trim())throw fail('FL Studio has not named this plug-in yet.');
 if(paramId(id)===null)throw fail('That is not a parameter of this plug-in.');
 if(!finite(value))throw fail('A parameter value is a number from 0 to 1.');
 return[[`${prefix}/plugin`,name],[`${prefix}/p/${paramId(id)}`,round4(clamp(value,0,1))]];
}
/** The name FL knows the plug-in by, spelled exactly as a member wrote it: the fresh parameter list's, else the
 * room's `<prefix>/plugin`, else the slot's. Null when nobody has named it. */
export function flPluginName(state,target,catalogue=null){
 const t=flPluginTarget(target);if(t.kind==='eq')return null;
 if(catalogue&&!catalogue.stale&&catalogue.name)return catalogue.name;
 const slot=t.kind==='fx'?state?.[`mx/${t.mixerTrack}/${t.slot}`]:null,slotName=record(slot)&&typeof slot.n==='string'&&slot.n.trim()?slot.n:null;
 const published=state?.[`${flPluginPrefix(t)}/plugin`];
 if(typeof published==='string'&&published.trim()&&(t.kind==='gen'||!slotName||sameName(published,slotName)))return published;
 return slotName;
}
/** What to show beside a parameter: the desktop's text when it has published one, else the choice, the switch or a
 * percentage of the travel (the plug-in's own unit is only known to FL). '' when the value is unknown. */
export function flParamDisplay(state,ref,param,value){
 const text=state?.[flDisplayKey(ref,param.id)];if(typeof text==='string'&&text.trim())return text.trim().slice(0,64);
 if(!finite(value))return'';
 if(param.kind==='b')return value>=.5?'On':'Off';
 if(param.choices.length>1)return param.choices[flChoiceIndex(param,value)];
 return`${Math.round(value*100)}%`;
}
/** A stepped parameter's choice for a value, and the value of a choice (evenly spread over 0..1). */
export function flChoiceIndex(param,value){const last=param.choices.length-1;return last>0?clamp(Math.round(clamp(value,0,1)*last),0,last):0;}
export function flChoiceValue(param,index){const last=param.choices.length-1;return last>0?round4(clamp(index,0,last)/last):0;}

// ---------------------------------------------------------------- mixer-track EQ
export const FL_EQ_BANDS=Object.freeze(['Low','Mid','High']);
export const FL_EQ_FIELDS=Object.freeze(['gain','frequency','bandwidth']);
const eqTrack=value=>{if(!int(value)||value<0||value>125)throw fail('Choose an FL Studio mixer track (Master or 1 to 125).');return value;};
const eqBand=value=>{if(!int(value)||value<0||value>2)throw fail('The mixer EQ has three bands.');return value;};
export const flEqKey=(mixerTrack,band)=>`mx/${eqTrack(mixerTrack)}/eq/${eqBand(band)}`;
const eqValue=value=>Array.isArray(value)&&value.length>=3&&value.slice(0,3).every(finite)?value.slice(0,3).map(n=>clamp(n,0,1)):null;
const hz=value=>value>=1000?`${Math.round(value/100)/10} kHz`:`${Math.round(value)} Hz`;
/** The desktop's `[dB, Hz]` for a band as text, or ''. */
export function flEqDisplay(state,mixerTrack,band){
 const value=state?.[flDisplayKey(`fl.eq.${mixerTrack}`,band)];if(!Array.isArray(value))return'';
 const part=(item,format)=>finite(item)?format(item):typeof item==='string'?item.trim().slice(0,24):'';
 return[part(value[0],n=>`${n>0?'+':''}${Math.round(n*10)/10} dB`),part(value[1],hz)].filter(Boolean).join(' · ');
}
/** The three bands of a mixer track's EQ: `[{band, label, key, known, gain, frequency, bandwidth, display}]`.
 * `known` false: no member has published the band; nothing is invented for it. */
export function flEqBands(state,mixerTrack){
 eqTrack(mixerTrack);
 return FL_EQ_BANDS.map((label,band)=>{const key=flEqKey(mixerTrack,band),value=eqValue(state?.[key]);return{band,label,key,known:!!value,gain:value?value[0]:null,frequency:value?value[1]:null,bandwidth:value?value[2]:null,display:flEqDisplay(state,mixerTrack,band)};});
}
/** Ops that change a band: the whole `[gain, frequency, bandwidth]`, the fields not named kept from `current` (the
 * band as this page shows it). A band nobody has published cannot be written: two of its three values are unknown. */
export function flEqBandOps(mixerTrack,band,current,change={}){
 const base=eqValue(current);if(!base)throw fail('FL Studio has not reported this EQ band yet.','fl_eq_unknown');
 const next=FL_EQ_FIELDS.map((field,index)=>{const value=change[field];if(value===undefined)return base[index];if(!finite(value))throw fail('An EQ value is a number from 0 to 1.');return round4(clamp(value,0,1));});
 return[[flEqKey(mixerTrack,band),next]];
}

// ---------------------------------------------------------------- writing while a control moves
/** One writer for many keys. `write(key, ops)` sends at most once per `interval` ms per key (the newest ops win),
 * `end(key)` sends what is waiting at once. `held(key)` is true while the key is being moved here and for `hold` ms
 * after its last send: the caller shows its own value then, not the room's, so a remote value cannot pull the
 * control back under the pointer; afterwards the room's value shows again (last writer wins).
 * `send(ops)` may throw: the error goes to `onError(error, key)` and the key is released. */
export function createFlLiveWriter({send,now=()=>Date.now(),setTimer=(fn,ms)=>setTimeout(fn,ms),clearTimer=id=>clearTimeout(id),interval=FL_PARAM_SEND_MS,hold=FL_PARAM_HOLD_MS,onSent=()=>{},onError=()=>{}}={}){
 const keys=new Map();
 const entry=key=>{
  let item=keys.get(key);if(item)return item;
  item={moving:false,sentAt:-Infinity,out:null};
  item.out=throttleInput(ops=>{item.sentAt=now();try{send(ops);onSent(key,ops,item.sentAt);}catch(error){item.moving=false;item.sentAt=-Infinity;onError(error,key);}},interval,now,setTimer,clearTimer);
  keys.set(key,item);return item;
 };
 return Object.freeze({
  begin(key){entry(key).moving=true;},
  write(key,ops){const item=entry(key);item.moving=true;item.out(ops);},
  end(key){const item=keys.get(key);if(!item)return;item.moving=false;item.out.flush();},
  held(key){const item=keys.get(key);return !!item&&(item.moving||now()-item.sentAt<hold);},
  /** Ms until `key` stops being held after its last send (0 when it is not, Infinity while it moves). */
  holdLeft(key){const item=keys.get(key);if(!item)return 0;if(item.moving)return Infinity;return Math.max(0,hold-(now()-item.sentAt));},
  sentAt(key){const at=keys.get(key)?.sentAt;return Number.isFinite(at)?at:null;},
  /** Send everything that waits and let go of every key (the panel closes). */
  release(){for(const item of keys.values()){item.moving=false;item.out.flush();}},
 });
}

// ---------------------------------------------------------------- a member that did not apply a key
/** Which of this page's writes a member reports as not applied. `wrote(key, at)` on every send of a key worth
 * watching; `signal(from, data)` for every room signal (true when it was a `freestyleLevel` report: each report
 * replaces that member's list); `peers(ids)` forgets members that left. `status(key, now)` is `{from}` once the key
 * has been listed for 2 s after this page's last write of it, else null. */
export class FlUnapplied{
 constructor({after=FL_UNAPPLIED_AFTER_MS,keep=600}={}){this.after=after;this.keep=keep;this.lists=new Map();this.overflow=new Set();this.writes=new Map();}
 wrote(key,at){this.writes.delete(key);this.writes.set(key,at);while(this.writes.size>this.keep)this.writes.delete(this.writes.keys().next().value);}
 signal(from,data){
  if(typeof from!=='string'||!from||!record(data)||data.freestyleLevel!==1)return false;
  const listed=Array.isArray(data.unapplied),over=data.over===1||data.over===true;
  if(!listed&&!('over' in data))return false;
  if(listed)this.lists.set(from,new Set(data.unapplied.filter(key=>typeof key==='string'&&key.length<=512).slice(0,600)));
  else if(over)this.lists.delete(from);
  if(over)this.overflow.add(from);else this.overflow.delete(from);
  return true;
 }
 peers(ids){const here=new Set(ids);for(const from of [...this.lists.keys()])if(!here.has(from))this.lists.delete(from);for(const from of [...this.overflow])if(!here.has(from))this.overflow.delete(from);}
 reset(){this.lists.clear();this.overflow.clear();this.writes.clear();}
 status(key,now){
  const at=this.writes.get(key);if(at===undefined||now-at<this.after)return null;
  for(const [from,list]of this.lists)if(list.has(key))return{from};
  return null;
 }
 /** Members that could not list everything they did not apply. */
 over(){return[...this.overflow];}
 /** Ms until a listed key of this page passes the 2 s mark (to paint then), or null. */
 due(now){
  let next=null;
  for(const list of this.lists.values())for(const key of list){const at=this.writes.get(key);if(at===undefined)continue;const wait=at+this.after-now;if(wait>0&&(next===null||wait<next))next=wait;}
  return next;
 }
}
/** Whether a peer of the room's presence is a desktop with FL Studio open. */
export function flDesktopPeer(peer){return !!peer&&peer.dawConnected===true&&typeof peer.daw==='string'&&/^fl( studio)?$/i.test(peer.daw.trim());}
