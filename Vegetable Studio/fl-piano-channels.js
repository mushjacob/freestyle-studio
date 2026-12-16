/** The Piano roll's channels in an FL Studio project.
 *
 * FL's Piano roll edits one Channel Rack channel, and its title menu lists the rack's instrument channels. Freestyle
 * keeps an FL channel as one source per pattern (`rackId "fl:<channel>"`, `dawRef`), and notes reach FL only on such a
 * source. So in an FL-shaped project the Piano roll lists the rack's rows, not the Studio's internal channels
 * (Playlist track lanes, takes, one "source" per pattern), and a channel the shown pattern does not use yet is first
 * taken into the pattern the way a click on its name in the Channel Rack does.
 *
 * Rows are the Channel Rack's display rows: `{id, channel, model}` where `channel` is the Studio channel the row has
 * in the shown pattern (or null) and `model` the project rack row (`binding`, `kind`, `fl`, `lane`, `memberships`).
 */
const instrumentKind=kind=>kind==='plugin'||kind==='sample';
function isInstrumentRow(row){
 const model=row?.model;
 if(!model||model.binding?.kind!=='fl-channel'||!instrumentKind(model.kind))return false;
 return model.fl?.kind!=='audio'&&model.fl?.kind!=='automation';
}
const label=value=>typeof value==='string'&&value.trim()?value:null;

/** The instrument channels of the rack, in rack order: `{rowId, channelId, channel, name, kind, usable}`.
 *  `channelId` is null while the shown pattern has no source for the channel. Every instrument channel is `usable`:
 *  FL Studio is the sound, so a sampler no pattern has used yet is taken into a pattern like any other. */
export function flPianoChannels(rows){
 const out=[];
 for(const row of Array.isArray(rows)?rows:[]){
  if(!isInstrumentRow(row))continue;
  const model=row.model,channelId=row.channel?.id??null;
  out.push({rowId:row.id,channelId,channel:model.binding.channel,kind:model.kind,
   name:label(model.fl?.name)??label(model.name)??label(row.channel?.name)??`Channel ${model.binding.channel+1}`,
   usable:true});
 }
 return out;
}

/** The entry a Studio channel id belongs to: its source in the shown pattern, the same FL channel's source in
 *  another pattern, or the channel's own lane. Null when it is no instrument channel of the rack. */
export function flPianoEntryFor(rows,channelId){
 if(channelId==null)return null;
 const entries=flPianoChannels(rows),bound=entries.find(entry=>entry.channelId===channelId);if(bound)return bound;
 for(const row of Array.isArray(rows)?rows:[]){
  if(!isInstrumentRow(row))continue;
  const model=row.model;
  if(model.lane?.id===channelId||(Array.isArray(model.memberships)?model.memberships:[]).some(member=>member?.channelId===channelId))return entries.find(entry=>entry.rowId===row.id)??null;
 }
 return null;
}

/** The Channel Rack row of a Studio channel: the row it is bound to in the shown pattern, else the row of the same FL
 *  channel. Null when the rack has no row for it (it cannot be focused there). */
export function rackRowIdFor(rows,channelId){
 if(channelId==null)return null;
 return (Array.isArray(rows)?rows:[]).find(row=>row.channel?.id===channelId)?.id??flPianoEntryFor(rows,channelId)?.rowId??null;
}

/** Where the Piano roll should be when `selectedChannel` is not an instrument channel of the shown pattern (a new
 *  pattern, an audio channel, a lane). Null when the selection is fine or the rack has no instrument channel.
 *
 *  A pattern that already has instrument channels gets one of them (the selection's own FL channel if it is among
 *  them): nothing is added to the pattern. Only a pattern with none gets an entry that still has to be taken into
 *  it: the Channel Rack's selected row, else the selection's FL channel, else the first plug-in, else the first
 *  usable channel. */
export function flPianoTarget(rows,selectedChannel,{selectedRow=null}={}){
 const entries=flPianoChannels(rows);if(!entries.length)return null;
 if(selectedChannel!=null&&entries.some(entry=>entry.channelId===selectedChannel))return null;
 const ownRow=flPianoEntryFor(rows,selectedChannel)?.rowId??null,own=ownRow==null?null:entries.find(entry=>entry.rowId===ownRow)??null,focused=selectedRow==null?null:entries.find(entry=>entry.rowId===selectedRow)??null,bound=entries.filter(entry=>entry.channelId!=null);
 if(bound.length)return bound.find(entry=>entry===own)??bound.find(entry=>entry===focused)??bound[0];
 const usable=entries.filter(entry=>entry.usable);
 return (focused?.usable?focused:null)??(own?.usable?own:null)??usable.find(entry=>entry.kind==='plugin')??usable[0]??null;
}
