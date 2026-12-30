/** Keeps this view in step with the other people in the project.
 *
 * Freestyle announces remote edits on the interactive session (state_patch / resync_required) and, inside
 * Freestyle, with the host's "project-updated" event. Either one asks the engine for one coalesced background
 * re-read. This supervisor covers what those two do not:
 *  - a dropped session is reopened (0.5 s doubling to 15 s; at once when the browser is back online or the tab is shown);
 *  - after a reopen the project is read again, because edits made meanwhile were never announced;
 *  - while there is no session, the shown view asks every 2.5 s whether the project changed (one small read) and reads it
 *    again only then, and every 15 s in any case.
 */
const LIVE=new Set(['opening','connecting','authenticating','ready','resyncing']);
/** Ends this page asked for: nothing to repair. A changed context track (interactive_scope_changed) is not one of
 * them: the session bound to the old context is gone, and only a new one hears the next edit. */
const INTENTIONAL=new Set(['interactive_closed','interactive_superseded']);
export const RECONNECT_MIN_MS=500,RECONNECT_MAX_MS=15000,POLL_MS=2500,FULL_READ_MS=15000;

export class CollabSync{
 constructor({engine,isActive=()=>true,mark=null,now=()=>Date.now(),setTimer=(run,ms)=>{const timer=globalThis.setTimeout(run,ms);timer?.unref?.();return timer;},clearTimer=id=>globalThis.clearTimeout(id),target=globalThis,log=()=>{}}={}){
  Object.assign(this,{engine,isActive,mark,now,setTimer,clearTimer,log});this.lastMark=null;this.lastRead=-Infinity;this.attempts=0;this.reconnectTimer=null;this.pollTimer=null;this.lost=false;this.stopped=false;
  const wake=()=>this.wake();this.off=[];
  for(const [node,type]of [[target,'online'],[target?.document,'visibilitychange']])if(typeof node?.addEventListener==='function'){node.addEventListener(type,wake);this.off.push(()=>node.removeEventListener(type,wake));}
 }
 get connected(){return this.engine.interactive?.ready===true;}
 /** A remote edit was announced (or may have been missed): one coalesced background re-read. */
 changed(){if(!this.stopped)this.engine.scheduleInteractiveRefresh?.(true);}
 /** The interactive session reported a new state. */
 status(state){
  if(this.stopped||!state)return;
  if(state.status==='ready'){
   this.attempts=0;this.stopReconnect();this.stopPoll();
   if(this.lost){this.lost=false;this.log('collab-session-restored',{});this.changed();}
   return;
  }
  if(LIVE.has(state.status)||state.status==='idle'||INTENTIONAL.has(state.errorCode))return;
  if(!this.lost)this.log('collab-session-lost',{status:state.status,code:state.errorCode??null,closeCode:state.closeCode??null});
  this.lost=true;this.scheduleReconnect();this.schedulePoll();
 }
 scheduleReconnect(){
  if(this.reconnectTimer!==null||this.stopped)return;
  const wait=Math.min(RECONNECT_MAX_MS,RECONNECT_MIN_MS*2**this.attempts);this.attempts=Math.min(this.attempts+1,10);
  this.reconnectTimer=this.setTimer(()=>{this.reconnectTimer=null;this.reconnect();},wait);
 }
 reconnect(){
  if(this.stopped||!this.lost||this.connected)return;
  if(!this.engine.ready||this.engine.loading){this.scheduleReconnect();return;}
  // A refusal arrives as another status() call, which schedules the next attempt.
  Promise.resolve(this.engine.connectInteractive?.()).catch(()=>{}).finally(()=>{if(this.lost&&!this.connected&&!LIVE.has(this.engine.interactive?.state?.status))this.scheduleReconnect();});
 }
 schedulePoll(){
  if(this.pollTimer!==null||this.stopped)return;
  this.pollTimer=this.setTimer(()=>{this.pollTimer=null;if(this.stopped||!this.lost||this.connected)return;if(!this.isActive()){this.schedulePoll();return;}Promise.resolve(this.look()).catch(()=>{}).finally(()=>this.schedulePoll());},POLL_MS);
 }
 /** Reading and drawing a whole project every 2.5 s made a large one crawl; its revision is one small answer. */
 async look(){
  const at=this.now(),due=at-this.lastRead>=FULL_READ_MS;
  if(!this.mark||due){this.lastRead=at;this.changed();if(!this.mark)return;}
  const scope=this.engine.projectId,mark=await this.mark(),before=this.lastMark;if(scope!==this.engine.projectId||this.stopped||!this.lost)return;
  this.lastMark={scope,mark};if(due||before?.scope!==scope||mark==null||before.mark===mark)return;
  this.lastRead=this.now();this.changed();
 }
 /** Back online, or the tab is visible again: try now instead of waiting out the pause. */
 wake(){if(this.stopped||!this.lost||globalThis.document?.hidden)return;this.attempts=0;this.stopReconnect();this.reconnect();}
 stopReconnect(){if(this.reconnectTimer!==null)this.clearTimer(this.reconnectTimer);this.reconnectTimer=null;}
 stopPoll(){if(this.pollTimer!==null)this.clearTimer(this.pollTimer);this.pollTimer=null;}
 destroy(){this.stopped=true;this.stopReconnect();this.stopPoll();for(const off of this.off.splice(0))off();}
}
