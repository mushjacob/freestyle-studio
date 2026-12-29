/** Volume, mute and solo changes of rack channels that are still being saved. The rack shows the newest one; a change that is
 * not saved gives way to a newer one still on its way, else to the saved value. */
export class RackLevels{
 constructor(){this.changes=new Map();}
 /** The newest change of `name` still being saved, else `saved`. */
 value(channelId,name,saved){const own=this.changes.get(channelId)?.findLast(change=>name in change);return own?own[name]:saved;}
 /** What the engine has to play instead of a dropped change: a newer value, or null for "what is saved". */
 instead(channelId,names){return Object.fromEntries(names.map(name=>[name,this.value(channelId,name,null)]));}
 /** Notes a change; the result removes it again. */
 add(channelId,fields){
  const change={...fields};this.changes.set(channelId,[...this.changes.get(channelId)??[],change]);
  return()=>{const left=(this.changes.get(channelId)??[]).filter(item=>item!==change);if(left.length)this.changes.set(channelId,left);else this.changes.delete(channelId);};
 }
}
