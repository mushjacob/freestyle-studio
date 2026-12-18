export function nativeMonitorPlaybackProfile(navigator=globalThis.navigator) {
  const mobile=/Android|iPhone|iPad|iPod|Mobile/i.test(String(navigator?.userAgent||''))||(navigator?.platform==='MacIntel'&&navigator?.maxTouchPoints>1);
  const connection=navigator?.connection||navigator?.mozConnection||navigator?.webkitConnection;
  return mobile||connection?.saveData
    ?{qualityProfile:'robust_mobile',lowLatency:false,receiverTargetMs:160}
    :{qualityProfile:'regional_music',lowLatency:true,receiverTargetMs:5};
}
export function tuneAudioReceiver(receiver,profile=nativeMonitorPlaybackProfile()){
  try{if(receiver&&'jitterBufferTarget'in receiver)receiver.jitterBufferTarget=profile.receiverTargetMs;}catch{}
  try{if(receiver&&'playoutDelayHint'in receiver)receiver.playoutDelayHint=profile.receiverTargetMs/1000;}catch{}
}
