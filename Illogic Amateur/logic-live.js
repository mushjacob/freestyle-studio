import {captureLogicVoice} from './logic-live-take.js';
/** Connected browser actions target the desktop. Never audition a second voice in
 * the cloud when the native instrument is missing, stale, or read-only. */
export function logicVoice(live, pitch, velocity, notice){
 const target=live.controller?.noteChannel;
 const voice=target?.channel===0&&target.name&&live.noteVoice(0,pitch,velocity,target.name);
 if(voice)return captureLogicVoice(live,target.name,pitch,velocity,voice);
 notice(live.canEdit?'Select and arm one software instrument in Logic Pro to play notes.':'Only editors can play Logic Pro instruments.');
 return {ready:Promise.resolve(false),release(){},mirror:true};
}

export function toggleLogic(live,startBeat){
 if(live.controller?.requestedPlaying??live.positionAt()?.playing)return live.transport('stop');
 if(Number.isFinite(startBeat)&&!live.transport('seek',startBeat))return false;
 return live.transport('play');
}

export function logicTempo(live,value,notice){
 if(!live.canEdit){notice('Only editors can change Logic Pro tempo.');return false;}
 if(!Number.isFinite(value)||value<5||value>990){notice('Choose a tempo from 5 to 990 BPM.');return false;}
 if(!live.sendOps([['tempo',value]])){notice('Logic Pro lost the tempo connection.');return false;}
 return true;
}

// The desktop removes lg/cy when Cycle goes off. Preserve the last observed
// locators for this controller only, so C toggles the existing range.
const locators=new WeakMap();
function readCycle(live,ppq){
 const cycle=live.state()['lg/cy'],owner=live.controller||live;
 const enabled=Number.isSafeInteger(cycle?.s)&&cycle.s>=0&&Number.isSafeInteger(cycle?.e)&&cycle.e>cycle.s;
 if(enabled&&ppq>0)locators.set(owner,{startBeat:cycle.s/ppq,endBeat:cycle.e/ppq});
 return {enabled,...locators.get(owner)};
}

export function logicClock(live,clock){
 if(!clock?.mirror)return clock;
 const {enabled,startBeat=0,endBeat=0}=readCycle(live,live.state()['lg/ppq']||clock.ppq);
 return {...clock,loopEnabled:enabled,loopStartSec:startBeat*60/clock.bpm,loopEndSec:endBeat*60/clock.bpm};
}

export function logicCycle(live,range){
 const ppq=live.state()['lg/ppq']||live.positionAt()?.ppq;
 if(!live.canEdit||!Number.isSafeInteger(ppq)||ppq<1)throw new Error('Wait for an editable Logic Pro session to set Cycle.');
 const saved=readCycle(live,ppq);
 const {enabled,startBeat=saved.startBeat??0,endBeat=saved.endBeat??16}=range;
 const s=Math.round(startBeat*ppq),e=Math.round(endBeat*ppq);
 if(enabled&&(!Number.isSafeInteger(s)||s<0||!Number.isSafeInteger(e)||e<=s))throw new Error('Invalid Logic Pro cycle range.');
 if(!live.sendOps([['lg/cy',enabled?{s,e}:null]]))throw new Error('Logic Pro lost the cycle connection.');
 return {mirror:true};
}

// Live regions can extend far beyond the last published Studio snapshot.
// Both the ruler and Loop Arrangement must use the same native end beat.
export function logicEndBeat(live){
 if(!live?.connected)return null;
 const state=live.state(),ppq=state['lg/ppq']||live.positionAt()?.ppq;
 if(!Number.isSafeInteger(ppq)||ppq<1)return null;
 let end=0;
 for(const [key,v] of Object.entries(state)){
  if(!key.startsWith('lg/rg/')||!state['lg/tk/'+v?.tr]||!Number.isSafeInteger(v?.t)||!Number.isSafeInteger(v.l)||v.l<=0)continue;
  const tick=v.t+v.l;
  if(tick<=2147483647)end=Math.max(end,tick);
 }
 return end/ppq;
}
