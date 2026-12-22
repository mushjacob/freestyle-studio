/** A tempo another room member set (`tempo` in the room) is shown at once in the tempo field. The saved project
 *  follows a moment later and then takes over; until it does, the field keeps the room's value instead of
 *  falling back to the old tempo on the next redraw. Nothing is saved here. */
export const ROOM_TEMPO_HOLD_MS=5000;

/** The last valid `tempo` in a batch of room ops, or null. */
export function roomTempoFrom(ops){
 let bpm=null;
 for(const op of Array.isArray(ops)?ops:[]){
  if(!Array.isArray(op)||op[0]!=='tempo')continue;
  const value=Number(op[1]);
  if(op[1]!==null&&op[1]!==''&&typeof op[1]!=='boolean'&&Number.isFinite(value)&&value>=10&&value<=522)bpm=value;
 }
 return bpm;
}

/** What the tempo field shows: the held room tempo while the saved project has not caught up (and the hold has not
 *  run out), else the project's. `held` is `{bpm, at}` or null. */
export function shownTempo(projectBpm,held,now=Date.now()){
 if(!held||!Number.isFinite(held.bpm))return projectBpm;
 if(now-held.at>ROOM_TEMPO_HOLD_MS)return projectBpm;
 if(Math.abs(Number(projectBpm)-held.bpm)<1e-6)return projectBpm;
 return held.bpm;
}
