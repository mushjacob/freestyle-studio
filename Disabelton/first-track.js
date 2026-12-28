/** A brand-new Freestyle project has no track for a few seconds: Freestyle adds the first one after opening it.
 * Loading it in that moment fails with NO_TRACK. This waits for the track instead of giving up: it loads again as soon as
 * the host reports a change, and also asks by itself, less and less often, while the view is shown. */
export const NO_TRACK='project_has_no_track';
export const RETRY_MS=Object.freeze([1000,2000,4000,8000,15000]);
export class FirstTrackWait{
 constructor({load,isActive=()=>true,setTimer=(run,ms)=>setTimeout(run,ms),clearTimer=timer=>clearTimeout(timer)}){Object.assign(this,{load,isActive,setTimer,clearTimer});this.projectId='';this.tries=0;this.timer=null;}
 /** True when `error` only means that the first track is not there yet. */
 handles(projectId,error){
  if(error?.code!==NO_TRACK||!projectId)return false;
  if(this.projectId!==projectId){this.projectId=projectId;this.tries=0;}
  this.clearTimer(this.timer);this.timer=null;
  if(this.isActive())this.timer=this.setTimer(()=>this.again(),RETRY_MS[Math.min(this.tries++,RETRY_MS.length-1)]);
  return true;
 }
 again(){this.clearTimer(this.timer);this.timer=null;const id=this.projectId;if(id)this.load(id);}
 /** The host reported a change: true when it was for the project that is waited for (it is being loaded again). */
 changed(projectId){if(!this.projectId||projectId&&projectId!==this.projectId)return false;this.again();return true;}
 stop(){this.clearTimer(this.timer);this.timer=null;this.projectId='';this.tries=0;}
}
