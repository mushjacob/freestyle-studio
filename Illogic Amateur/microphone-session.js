// Safari routes playback away from the microphone in playback-only mode.
// Hold the duplex route across overlapping call and recording lifetimes.
let users=0,previous,callTrack;
export function setCallMicrophone(track){callTrack=track;}
export function duplex(){
 const session=globalThis.navigator?.audioSession;
 if(++users===1)try{previous=session?.type;if(session)session.type='play-and-record';}catch{}
 let released=false;
 return ()=>{
  if(released)return;
  released=true;
  if(!--users)try{if(previous&&session?.type==='play-and-record')session.type=previous;}catch{}
 };
}
export async function takeMicrophone(options){
 // A second getUserMedia can permanently mute the first input on mobile.
 // A clone has an independent stop lifetime and follows the same device.
 if(callTrack?.readyState==='live'&&callTrack.enabled&&!callTrack.muted){
  return new MediaStream([callTrack.clone()]);
 }
 return navigator.mediaDevices.getUserMedia(options);
}
