/** A brand-new Freestyle project has no track for a few seconds: Freestyle adds the first one after opening it.
 * Loading it in that moment fails with NO_TRACK. This waits for the track instead of giving up: it loads again as soon as
 * the host reports a change, and also asks by itself, less and less often. A load stops a running engine, so it never
 * happens while the view is hidden (showing the view loads the project) or while something plays or records. */
export const NO_TRACK='project_has_no_track';
export const RETRY_MS=Object.freeze([1000,2000,4000,8000,15000,30000,60000]);
export const engineBusy=engine=>!!(engine.playing||engine.previewing||engine.playAttempt||engine.recorder?.recording||engine.recordingContext);
export class FirstTrackWait{
 constructor({load,isActive=()=>true,isBusy=()=>false,setTimer=(run,ms)=>setTimeout(run,ms),clearTimer=timer=>clearTimeout(timer)}){Object.assign(this,{load,isActive,isBusy,setTimer,clearTimer});this.projectId='';this.tries=0;this.timer=null;}
 /** True when `error` only means that the first track is not there yet. */
 handles(projectId,error){
  if(error?.code!==NO_TRACK||!projectId)return false;
  if(this.projectId!==projectId){this.projectId=projectId;this.tries=0;}
  this.arm();return true;
 }
 arm(){this.pause();if(this.projectId&&this.isActive())this.timer=this.setTimer(()=>{this.timer=null;this.again();},RETRY_MS[Math.min(this.tries++,RETRY_MS.length-1)]);}
 again(){this.pause();if(!this.projectId||!this.isActive())return;if(this.isBusy())this.arm();else this.load(this.projectId);}
 /** The host reported a change: true when it was for the project that is waited for. */
 changed(projectId){if(!this.projectId||projectId&&projectId!==this.projectId)return false;this.again();return true;}
 /** The view was hidden: nothing runs until it is shown and loads the project. */
 pause(){this.clearTimer(this.timer);this.timer=null;}
 waitsFor(projectId){return!!projectId&&projectId===this.projectId;}
 stop(){this.pause();this.projectId='';this.tries=0;}
}
