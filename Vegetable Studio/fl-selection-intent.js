/** The pattern this person picked in the page, until the live room has it (`pat/sel`, fl-room.js).
 *
 * The room's `pat/sel` is last-write-wins and the page applies a write at once (the room's picture is optimistic),
 * but a write is only in the room once the server echoes it (`own` without `local`). A pick made while the room
 * socket was down, or sent into a socket that died before the server read it, is in nobody's picture but this
 * page's: the welcome after the reconnect still names the older pattern (say the take FL Studio recorded into), and
 * following that welcome put the page back on it. This keeps the pick until the echo and says what to do when the
 * room changes: follow the room, or send the pick again.
 *
 * A pattern made in the page has no FL number at first: Freestyle assigns it when the pattern is saved and then
 * writes `pat/<n>/name` to the room, which makes every FL Studio create it. Its pick `wait()`s until then
 * (`numbered()`), so `pat/sel` is sent after the pattern exists in FL, never before. Pure: the app sends and selects. */
export class FlSelectionIntent{
 constructor(){this.local=null;this.unnumbered=false;}
 /** The picked pattern has no FL number yet: its `pat/sel` is still owed. */
 get awaiting(){return this.unnumbered;}
 /** This person picked (or made) a pattern FL Studio has not numbered yet. */
 wait(){this.local=null;this.unnumbered=true;}
 /** The project or the room changed while a pick waits. `number`: the picked pattern's FL number now (null while it
  * has none); `inRoom`: the room names that pattern (`flPatternInRoom`), so FL has been told to create it; `canSend`.
  * Returns the number to publish with `choose()`, or null to keep waiting. */
 numbered({number=null,inRoom=false,canSend=true}={}){
  if(!this.unnumbered||!canSend||!inRoom||!Number.isSafeInteger(number)||number<1)return null;
  return number;
 }
 /** A pick that the room has not confirmed yet: the room must not move the page off it. */
 get pending(){return !!this.local&&!this.local.acked;}
 get number(){return this.local?.number??null;}
 /** This person picked FL pattern `number`. `sent`: the op left the page. */
 choose(number,{sent=false}={}){
  this.unnumbered=false;
  if(!Number.isSafeInteger(number)||number<1){this.local=null;return;}
  this.local={number,sent:!!sent,acked:false};
 }
 clear(){this.local=null;this.unnumbered=false;}
 /** The room changed (`createFlRoom` detail). `selected` is the room's `pat/sel` now, `canSend` whether an op can
  * leave the page. Returns `{follow, resend}`: follow the room's pattern, or publish `resend` (a number) again. */
 room({ops=[],own=false,local=false,reset=false,selected=null,canSend=true}={}){
  const pick=this.local;
  if(reset){
   // The page stays on the pattern it made: its number is not known yet, so there is nothing to compare or resend.
   if(this.unnumbered)return{follow:false,resend:null};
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
  this.local=null;this.unnumbered=false;
  return{follow:true,resend:null};
 }
 /** `resend` went out (or could not). */
 resent(ok){if(this.local){this.local.sent=!!ok;this.local.acked=false;}}
}
/** The room names FL pattern `number` (`pat/<n>/name`, or a note or clip of it) and does not mark it deleted: every
 * FL Studio in the room has been told to create it. */
export function flPatternInRoom(state,number){
 if(!Number.isSafeInteger(number)||number<1||!state||state[`pat/${number}/del`]===1||state[`pat/${number}/del`]===true)return false;
 if(typeof state[`pat/${number}/name`]==='string')return true;
 const notes=`pn/${number}/`;
 return Object.keys(state).some(key=>key.startsWith(notes));
}
