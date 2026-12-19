/** DAW mirror view follow (PROTOCOL_DAW_MIRROR.md section 6, `layout`): which Vegetable pattern, window, channel and
 *  Playlist view match the desktop member's FL Studio view. Pure: the app applies the result. Identities only come
 *  from what Freestyle stored (FL pattern numbers, `dawRef.channel`); nothing is guessed from names. */
import {flPatternNumber} from './fl-playlist-rows.js';
import {flSourceRef} from './fl-channel-ref.js';

/** FL focus -> Vegetable window id. */
export const FOCUS_WINDOWS=Object.freeze({playlist:'playlist',channelrack:'rack',pianoroll:'piano',mixer:'mixer'});
const dtoOf=entry=>{const raw=entry?.cloudRaw??entry;return raw?.data?.pattern?raw.data:raw;};

/** The Vegetable pattern id showing FL pattern `number`, or null. */
export function patternIdForFlNumber(patterns,number,rawProject){
 if(!Number.isSafeInteger(number))return null;
 for(const pattern of Array.isArray(patterns)?patterns:[]){const raw=pattern?.cloudRaw??pattern;if(raw&&flPatternNumber(raw,rawProject)===number)return pattern.id;}
 return null;
}
/** The FL Channel Rack index of a Vegetable channel (a pattern source with `dawRef.channel`), or null. */
export function flChannelIndex(channel,patterns){
 if(!channel)return null;
 const pattern=(Array.isArray(patterns)?patterns:[]).find(p=>p.id===channel.patternId),ref=flSourceRef(channel.cloudSource??channel.cloudRaw,dtoOf(pattern));
 if(ref)return ref.channel;
 const lane=channel.cloudRaw?.dawRef;return lane?.daw==='fl'&&Number.isSafeInteger(lane.channel)&&lane.track==null?lane.channel:null;
}
/** The channel's FL name (for the live-notes packet's `c`), else its Vegetable name. */
export function flChannelName(channel,patterns){
 const pattern=(Array.isArray(patterns)?patterns:[]).find(p=>p.id===channel?.patternId),ref=flSourceRef(channel?.cloudSource??channel?.cloudRaw,dtoOf(pattern));
 return ref?.name||channel?.name||null;
}
/** The Vegetable channel id for FL channel `index` in pattern `patternId` (else in any pattern), or null. */
export function channelIdForFlIndex(channels,patterns,index,patternId=null){
 if(!Number.isSafeInteger(index))return null;
 const list=Array.isArray(channels)?channels:[];
 const match=channel=>flChannelIndex(channel,patterns)===index;
 return (list.find(c=>c.patternId===patternId&&match(c))||list.find(match))?.id??null;
}
/** FL Playlist `{startTick, ticksPerPx}` at `ppq` -> Vegetable `{barWidth, scrollLeft}` (4/4 bars, px). */
export function playlistViewFor(playlist,ppq,{minBar=4,maxBar=2000}={}){
 const ticksPerPx=Number(playlist?.ticksPerPx),startTick=Number(playlist?.startTick),q=ppq>0?ppq:96;
 if(!(ticksPerPx>0)||!Number.isFinite(startTick))return null;
 const barWidth=Math.max(minBar,Math.min(maxBar,4*q/ticksPerPx));
 return {barWidth,scrollLeft:Math.max(0,startTick/(4*q)*barWidth)};
}
/** What to apply for a `layout` message: {patternId, window, channelId, playlist}. Fields are null when unknown. */
export function followPlan(layout,{patterns=[],channels=[],rawProject=null,ppq=96,maxBar}={}){
 if(!layout||typeof layout!=='object')return null;
 const patternId=patternIdForFlNumber(patterns,layout.pattern,rawProject);
 const window=typeof layout.focus==='string'?FOCUS_WINDOWS[layout.focus]??null:null;
 const channelId=channelIdForFlIndex(channels,patterns,layout.channel,patternId);
 return {patternId,window,channelId,playlist:layout.playlist?playlistViewFor(layout.playlist,ppq,maxBar?{maxBar}:{}):null};
}

/** FL-like Follow: on while the user has not scrolled on their own; their own scroll/zoom turns it off. */
export class FollowState{
 constructor({enabled=true,onChange=()=>{}}={}){this.enabled=enabled;this.onChange=onChange;this.applying=0;}
 set(on){on=!!on;if(on===this.enabled)return;this.enabled=on;try{this.onChange(on);}catch{}}
 toggle(){this.set(!this.enabled);return this.enabled;}
 /** Run a programmatic view change: it never counts as the user's own. */
 apply(fn){this.applying++;try{return fn();}finally{this.applying--;}}
 /** The user scrolled or zoomed (wheel, drag, keys) themselves. */
 local(){if(!this.applying)this.set(false);}
}
