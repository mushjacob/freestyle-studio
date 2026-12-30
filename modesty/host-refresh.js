/** Freestyle reports that the open project changed: read it again. A report that arrives while a project is loading or
 * something is being dragged is kept and read right after that. It used to be dropped, and a new project could then stay
 * without its pattern until it was opened again. */
export class HostRefresh{
 constructor({refresh,isFree,delayMs=250,againMs=400,limitMs=60000,setTimer=(run,ms)=>setTimeout(run,ms),clearTimer=timer=>clearTimeout(timer)}){Object.assign(this,{refresh,isFree,delayMs,againMs,limitMs,setTimer,clearTimer});this.timer=null;}
 changed(){this.stop();this.wait(this.delayMs,0);}
 wait(ms,waited){this.timer=this.setTimer(()=>{this.timer=null;if(this.isFree())this.refresh();else if(waited+ms<this.limitMs)this.wait(this.againMs,waited+ms);},ms);}
 /** Another view is shown, which reads the project anyway when it comes back here. */
 stop(){this.clearTimer(this.timer);this.timer=null;}
}
