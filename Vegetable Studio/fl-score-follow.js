/** Steps and notes somebody else edits in the session, drawn here.
 *
 *  The Channel Rack and the Piano roll draw the SAVED project (Studio API), not the room's keys. An edit made in
 *  FL Studio reaches the room as `ch/<c>/g/<pattern>` (a row of steps) or `pn/<pattern>/<channel>/<id>` (a note);
 *  Freestyle's bridge writes it into the saved pattern, and the page has to read the project again to show it.
 *  Until now only the engine's interactive socket (`state_patch`) asked for that read: a socket that had dropped,
 *  or a bridge write that sends no patch, left the edit invisible until a reload.
 *
 *  This asks for the read from the room itself: after a score op of another member (the bridge needs a moment to
 *  save it, so once soon and once later), after the room came back from a gap (ops were missed meanwhile), and when
 *  the host says the project was updated. The read is the engine's idle-only background refresh; nothing is written.
 *
 *  Pure: timers and the refresh are injected. */
export const SCORE_KEY=/^(?:tempo|cg\/\d+|pl\/\d+\/.+|pat\/\d+\/name|ch\/\d+\/g\/\d+|pn\/\d+\/\d+\/.+)$/;
export const SCORE_REFRESH_DELAYS_MS=Object.freeze([500,2500]);

export function createFlScoreFollow({refresh,isActive=()=>true,later=(fn,ms)=>globalThis.setTimeout(fn,ms),cancel=id=>globalThis.clearTimeout(id),delays=SCORE_REFRESH_DELAYS_MS,log=()=>{}}={}){
 let timers=[],seenRoom=false;
 const run=why=>{try{if(isActive())refresh(why);}catch(error){log('fl-score-refresh-failed',error);}};
 function schedule(why){
  for(const id of timers)cancel(id);
  timers=delays.map(ms=>later(()=>run(why),ms));
 }
 return{
  /** A change of the room (fl-room.js `onChange` detail). True when a read was scheduled. */
  room({ops=[],own=false,local=false,reset=false,refused=false}={}){
   if(reset){
    // The first picture comes with the project load itself; a later one follows a gap.
    const again=seenRoom;seenRoom=true;if(!again||!isActive())return false;
    log('fl-score-follow',{why:'room-rejoined'});schedule('room-rejoined');return true;
   }
   if(own||local||refused||!isActive())return false;
   const keys=(ops||[]).filter(op=>SCORE_KEY.test(op?.[0]));if(!keys.length)return false;
   log('fl-score-follow',{why:'room-ops',keys:keys.length});schedule('room-ops');return true;
  },
  /** The host's `project-updated` for the open project. */
  hostUpdated(){if(!isActive())return false;schedule('project-updated');return true;},
  /** Another project: forget the timers and that a room was seen. */
  reset(){for(const id of timers)cancel(id);timers=[];seenRoom=false;},
 };
}
