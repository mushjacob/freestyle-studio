/** Other people's takes while they record: a red region with their name on the lane they record into.
 *
 * Feature-detected (`host.capabilities.remoteTakes`). The host reports who records where and since when, never audio or
 * a level, so the region grows by the clock and shows no waveform. "ended" is final: the saved clip replaces the region
 * as soon as the project holds it, and the project is read again to get it. A take without a lane is not drawn.
 */
import {RecordingRegionView} from './logic-recording-region.js';
export const PAINT_MS=100;
/** How long an ended take's region may wait for its saved clip, so there is no empty moment between the two. */
export const HANDOVER_MS=3000;
const STATES=new Set(['recording','saving','ended']);
export class RemoteTakes{
 /**
  * @param {object} deps
  * host          the Freestyle host ({capabilities,on,getRemoteTakes})
  * region        options for RecordingRegionView (host(row), pixelsPerBeat)
  * rowOf(laneId) track row of a lane, or -1
  * bpm(), hasClip(id), refresh()   project tempo, saved clip lookup, background re-read
  */
 constructor({host,region,rowOf,bpm,hasClip=()=>false,refresh=()=>{},now=()=>Date.now(),setTimer=(fn,ms)=>setInterval(fn,ms),clearTimer=id=>clearInterval(id),log=()=>{}}){
  Object.assign(this,{host,region,rowOf,bpm,hasClip,refresh,now,setTimer,clearTimer,log});this.takes=new Map();this.done=new Set();this.timer=null;this.off=null;
 }
 /** Subscribe first, then read what is already running: a take that starts in between is not missed. */
 start(){
  let supported=false;try{supported=this.host?.capabilities?.remoteTakes===true&&typeof this.host.on==='function';}catch{}if(!supported||this.off)return false;
  this.off=this.host.on('remote-take',take=>this.apply(take))||(()=>{});
  Promise.resolve().then(()=>this.host.getRemoteTakes?.()).then(list=>{for(const take of Array.isArray(list)?list:[])this.apply(take,true);}).catch(error=>this.log('remote-takes',{message:String(error?.message||error).slice(0,160)}));return true;
 }
 /** `initial`: from the list, which may be older than an event that already arrived. */
 apply(take,initial=false){
  const id=take?.takeId;if(typeof id!=='string'||!id||!STATES.has(take.state)||this.done.has(id)||initial&&this.takes.has(id))return;
  let entry=this.takes.get(id);
  if(take.state==='ended'){
   this.done.add(id);this.refresh();if(!entry)return;
   entry.clipId=typeof take.clipId==='string'?take.clipId:null;entry.endsAt=this.now()+HANDOVER_MS;entry.view?.saving();this.paint();return;
  }
  if(!entry)this.takes.set(id,entry={view:null});Object.assign(entry,take);this.paint();
 }
 paint(){
  const now=this.now();
  for(const [id,entry]of this.takes){
   if(entry.endsAt!==undefined&&(now>=entry.endsAt||entry.clipId&&this.hasClip(entry.clipId))){this.remove(id);continue;}
   const row=entry.laneId?this.rowOf(entry.laneId):-1;if(!(row>=0)){entry.view?.end();entry.view=null;continue;}
   const start=Math.max(0,Number(entry.startSec)||0),length=Number.isFinite(entry.durationSec)?entry.durationSec:Number.isFinite(entry.startedAtMs)?Math.max(0,(now-entry.startedAtMs)/1000):0,name=String(entry.memberName||'').trim().slice(0,60)||'Someone';
   if(!entry.view){entry.view=new RecordingRegionView(this.region);entry.view.begin({row,startSec:start,bpm:this.bpm(),name});}
   Object.assign(entry.view.take,{row,startSec:start,bpm:this.bpm(),name});if(entry.endsAt===undefined)entry.view.take.nowSec=start+length;if(entry.state==='saving')entry.view.saving();entry.view.paint();entry.view.element?.setAttribute('aria-label',`${name} is recording`);
  }
  if(this.takes.size&&this.timer===null){this.timer=this.setTimer(()=>this.paint(),PAINT_MS);this.timer?.unref?.();}else if(!this.takes.size&&this.timer!==null){this.clearTimer(this.timer);this.timer=null;}
 }
 remove(id){this.takes.get(id)?.view?.end();this.takes.delete(id);}
 /** Another project: its takes are not this one's. */
 reset(){for(const id of [...this.takes.keys()])this.remove(id);this.done.clear();this.paint();}
 destroy(){try{this.off?.();}catch{}this.off=null;this.reset();}
}
