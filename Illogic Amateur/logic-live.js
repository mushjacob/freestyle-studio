import {captureLogicVoice} from './logic-live-take.js';
/** Connected browser actions target the desktop. Never audition a second voice in
 * the cloud when the native instrument is missing, stale, or read-only. */
export function logicVoice(live, pitch, velocity, notice){
 const target=live.controller?.noteChannel;
 const voice=target?.channel===0&&target.name&&live.noteVoice(0,pitch,velocity,target.name);
 if(voice)return captureLogicVoice(live,target.name,pitch,velocity,voice);
 notice(live.canEdit?'Select a software instrument in Logic Pro to play notes.':'Only editors can play Logic Pro instruments.');
 return {ready:Promise.resolve(false),release(){},mirror:true};
}

export function toggleLogic(live,startBeat){
 if(live.positionAt()?.playing)return live.transport('stop');
 if(Number.isFinite(startBeat)&&!live.transport('seek',startBeat))return false;
 return live.transport('play');
}

export function logicTempo(live,value,notice){
 if(!live.canEdit){notice('Only editors can change Logic Pro tempo.');return false;}
 if(!Number.isFinite(value)||value<5||value>990){notice('Choose a tempo from 5 to 990 BPM.');return false;}
 if(!live.sendOps([['tempo',value]])){notice('Logic Pro lost the tempo connection.');return false;}
 return true;
}

export function logicClock(live,clock){
 if(!clock?.mirror)return clock;
 const cycle=live.state()['lg/cy'],secondsPerTick=60/clock.bpm/clock.ppq;
 const enabled=Number.isSafeInteger(cycle?.s)&&Number.isSafeInteger(cycle?.e)&&cycle.e>cycle.s;
 return {...clock,loopEnabled:enabled,loopStartSec:enabled?cycle.s*secondsPerTick:0,loopEndSec:enabled?cycle.e*secondsPerTick:0};
}

export function logicCycle(live,{enabled,startBeat=0,endBeat=16}){
 const ppq=live.positionAt()?.ppq||live.state()['lg/ppq'];
 if(!live.canEdit||!Number.isSafeInteger(ppq)||ppq<1)throw new Error('Wait for an editable Logic Pro session to set Cycle.');
 const s=Math.round(startBeat*ppq),e=Math.round(endBeat*ppq);
 if(enabled&&(!Number.isSafeInteger(s)||s<0||!Number.isSafeInteger(e)||e<=s))throw new Error('Invalid Logic Pro cycle range.');
 if(!live.sendOps([['lg/cy',enabled?{s,e}:null]]))throw new Error('Logic Pro lost the cycle connection.');
 return {mirror:true};
}
