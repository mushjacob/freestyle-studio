/** A dragged slider or knob sends room ops at most once per `ms` while it
 * moves (32 ms, as the FL rack knob does), and its final value always goes
 * out: on the trailing timer, or at once through flush() on change /
 * pointerup / lost capture. The desktop and the room both see a short
 * stream instead of one op per input event. */
export function throttleInput(send,ms=32,now=()=>Date.now(),setTimer=(f,t)=>setTimeout(f,t),clearTimer=t=>clearTimeout(t)){
 let last=-Infinity,timer=null,pending=null;
 const fire=()=>{timer=null;if(!pending)return;const args=pending;pending=null;last=now();send(...args);};
 const call=(...args)=>{
  pending=args;
  const wait=ms-(now()-last);
  if(wait<=0){if(timer!==null){clearTimer(timer);timer=null;}fire();}
  else if(timer===null)timer=setTimer(fire,wait);
 };
 call.flush=()=>{if(timer!==null){clearTimer(timer);timer=null;}fire();};
 return call;
}
/** Wire a range input: throttled on input, flushed on change and pointer release. */
export function throttleRange(input,send,ms=32){
 const out=throttleInput(send,ms);
 input.oninput=()=>out(input.valueAsNumber??Number(input.value));
 const end=()=>out.flush();
 for(const type of ['change','pointerup','lostpointercapture'])input.addEventListener?.(type,end);
 return out;
}
