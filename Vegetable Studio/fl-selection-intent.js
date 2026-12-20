/** The pattern this person picked in the page, until the live room has it (`pat/sel`, fl-room.js).
 *
 * The room's `pat/sel` is last-write-wins and the page applies a write at once (the room's picture is optimistic),
 * but a write is only in the room once the server echoes it (`own` without `local`). A pick made while the room
 * socket was down, or sent into a socket that died before the server read it, is in nobody's picture but this
 * page's: the welcome after the reconnect still names the older pattern (say the take FL Studio recorded into), and
 * following that welcome put the page back on it. This keeps the pick until the echo and says what to do when the
 * room changes: follow the room, or send the pick again. Pure: the app sends and selects. */
export class FlSelectionIntent{
 constructor(){this.local=null;}
 /** A pick that the room has not confirmed yet: the room must not move the page off it. */
 get pending(){return !!this.local&&!this.local.acked;}
 get number(){return this.local?.number??null;}
 /** This person picked FL pattern `number`. `sent`: the op left the page. */
 choose(number,{sent=false}={}){
  if(!Number.isSafeInteger(number)||number<1){this.local=null;return;}
  this.local={number,sent:!!sent,acked:false};
 }
 clear(){this.local=null;}
 /** The room changed (`createFlRoom` detail). `selected` is the room's `pat/sel` now, `canSend` whether an op can
  * leave the page. Returns `{follow, resend}`: follow the room's pattern, or publish `resend` (a number) again. */
 room({ops=[],own=false,local=false,reset=false,selected=null,canSend=true}={}){
  const pick=this.local;
  if(reset){
   if(!pick)return{follow:true,resend:null};
   // Not connected: nothing to compare with yet. The pick waits for the next welcome.
   if(!canSend)return{follow:false,resend:null};
   if(selected===pick.number){pick.acked=true;pick.sent=true;return{follow:false,resend:null};}
   // The echo was seen, so the room did hold the pick: a different value now is somebody's later choice.
   if(pick.acked){this.local=null;return{follow:true,resend:null};}
   return{follow:false,resend:pick.number};
  }
  const value=[...(ops||[])].reverse().find(op=>op?.[0]==='pat/sel')?.[1];
  if(value===undefined)return{follow:false,resend:null};
  if(own){
   // The page's own optimistic write says nothing about the server. Its echo does.
   if(!local&&pick&&value===pick.number)pick.acked=true;
   return{follow:false,resend:null};
  }
  // Somebody else chose after this page did (their op arrived while connected): theirs is the room's.
  this.local=null;
  return{follow:true,resend:null};
 }
 /** `resend` went out (or could not). */
 resent(ok){if(this.local){this.local.sent=!!ok;this.local.acked=false;}}
}
