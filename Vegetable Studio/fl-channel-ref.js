/** FL channel identity, names and Channel Rack filter groups.
 *
 * FL's Channel Rack lists every channel of the project once, in channel order, whatever pattern is shown.
 * Freestyle stores sources per pattern, so the same FL channel can appear as one source in several
 * patterns. This module reads the explicit FL identity Freestyle sends and never guesses from names:
 *
 *  - `source.dawRef = {daw: "fl", channel, name?, group?}` (preferred: one per pattern source);
 *  - `source.rackId = "fl:<channel>"` (the rack identity Freestyle gives an FL channel's source, also on sources
 *    the live room creates without a dawRef);
 *  - a pattern's `importSource = {format: "flp", channel: {id, name}}` when that pattern holds exactly one
 *    source (the shape the FLP importer produces when it splits an FL pattern by channel);
 *  - `lane.dawRef = {daw: "fl", channel, name?, group?}` for an audio-clip channel kept as a lane.
 */
const record=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const channelIndex=value=>Number.isSafeInteger(value)&&value>=0&&value<=9999;
const text=value=>typeof value==='string'&&value.trim().length>0&&value.length<=256?value:null;

/** FL's built-in channel filter groups, in the order FL lists them after "All". */
export const FL_DEFAULT_CHANNEL_GROUPS=Object.freeze(['Unsorted','Audio','Automation']);
export const FL_ALL_CHANNELS='All';

function fromDawRef(ref){
 if(!record(ref)||ref.daw!=='fl'||!channelIndex(ref.channel))return null;
 return {channel:ref.channel,name:text(ref.name),group:text(ref.group)};
}

/** `"fl:<channel>"`, Freestyle's rack identity for an FL channel's source. */
function fromRackId(rackId){
 const match=typeof rackId==='string'?/^fl:(\d{1,4})$/.exec(rackId):null;
 return match?{channel:Number(match[1]),name:null,group:null}:null;
}

/** The FL channel a pattern source is, or null when Freestyle did not say. */
export function flSourceRef(source,patternDto){
 const direct=fromDawRef(source?.dawRef)??fromRackId(source?.rackId);if(direct)return direct;
 const imported=patternDto?.pattern?.importSource??patternDto?.importSource;
 const sources=patternDto?.pattern?.sources;
 if(!record(imported)||imported.format!=='flp'||!record(imported.channel)||!channelIndex(imported.channel.id))return null;
 if(!Array.isArray(sources)||sources.length!==1)return null;
 return {channel:imported.channel.id,name:text(imported.channel.name),group:null};
}

/** The FL channel an audio lane is, or null. On a lane that is also a Playlist track (`dawRef.track`), `name` is
 * the track's name, not the channel's, so it is not used. */
export function flLaneRef(lane){const ref=fromDawRef(lane?.dawRef);if(ref&&lane.dawRef.track!=null)ref.name=null;return ref;}

/** The FL channel of a Channel Rack row (project-rack-view.js) for an edit, or null. A number the rack only guessed to
 * put the row in order (`fl.inferred`) is not one: an edit on it could reach another channel. */
export function flRowChannel(model){const fl=model?.fl;return fl&&fl.inferred!==true&&channelIndex(fl.channel)?fl.channel:null;}

/** The lane that carries an FL channel's volume, pan and mute in Freestyle (its "strip lane"): the one lane whose
 * `dawRef` is that channel and not a Playlist track, else the lane `dawView.channels` names for it. Freestyle sends
 * FL the channel's volume, pan and mute from this lane, never from a pattern source, so the Channel Rack writes
 * here. Null when Freestyle names no such lane (or more than one). */
export function flChannelStripLaneId(project,channel){
 if(!channelIndex(channel))return null;
 const lanes=(Array.isArray(project?.lanes)?project.lanes:[]).filter(lane=>record(lane)&&typeof lane.id==='string'&&lane.id);
 const own=lanes.filter(lane=>lane.dawRef?.daw==='fl'&&lane.dawRef.track==null&&lane.dawRef.channel===channel);
 if(own.length===1)return own[0].id;if(own.length>1)return null;
 const view=project?.dawView,entries=record(view)&&view.daw==='fl'&&Array.isArray(view.channels)?view.channels.filter(entry=>record(entry)&&entry.channel===channel):[];
 const named=entries.length===1&&typeof entries[0].laneId==='string'?entries[0].laneId:null;
 return named&&lanes.some(lane=>lane.id===named&&!(lane.dawRef?.daw==='fl'&&lane.dawRef.track!=null))?named:null;
}

/** FL channels as Freestyle's `project.dawView.channels` lists them: Map channel -> {name, group, kind, color, insert}.
 *  `insert` is the mixer track the channel plays through (0 = Master), or null when Freestyle did not say. */
export function flViewChannels(project){
 const view=project?.dawView,out=new Map();
 if(!record(view)||view.daw!=='fl'||!Array.isArray(view.channels))return out;
 for(const entry of view.channels)if(record(entry)&&channelIndex(entry.channel)&&!out.has(entry.channel))out.set(entry.channel,{name:text(entry.name),group:text(entry.group),kind:text(entry.kind),color:typeof entry.color==='string'&&/^#[0-9a-f]{6}$/i.test(entry.color)?entry.color:null,insert:Number.isSafeInteger(entry.insert)&&entry.insert>=0&&entry.insert<=999?entry.insert:null});
 return out;
}

/** The pattern source Freestyle offers for an FL channel no pattern uses yet (`dawView.channels[].sourceTemplate`):
 *  Map channel -> source (kind `sample` or `plugin`). */
export function flViewSourceTemplates(project){
 const view=project?.dawView,out=new Map();
 if(!record(view)||view.daw!=='fl'||!Array.isArray(view.channels))return out;
 for(const entry of view.channels)if(record(entry)&&channelIndex(entry.channel)&&!out.has(entry.channel)&&record(entry.sourceTemplate)&&(entry.sourceTemplate.kind==='sample'||entry.sourceTemplate.kind==='plugin'))out.set(entry.channel,structuredClone(entry.sourceTemplate));
 return out;
}

/** What FL Studio's own project holds, as Freestyle's `project.dawView` lists it: `{patterns: [{id, number, name}],
 *  channels: [{channel, name, kind}]}`. `patterns` are FL's numbered patterns and `channels` are the Channel Rack's
 *  channels, automation clips' channels included. The Studio's own records (`project.patterns`, pattern sources) can
 *  hold more than FL has, so FL's counts are read here. Null when the project is not FL-shaped. */
export function flViewProjectLists(project){
 const view=project?.dawView;if(!record(view)||view.daw!=='fl')return null;
 const patterns=[],channels=[],seenPatterns=new Set(),seenChannels=new Set();
 for(const entry of Array.isArray(view.patterns)?view.patterns:[]){
  if(!record(entry)||typeof entry.patternId!=='string'||!entry.patternId||seenPatterns.has(entry.patternId))continue;
  seenPatterns.add(entry.patternId);patterns.push({id:entry.patternId,number:Number.isSafeInteger(entry.number)?entry.number:null,name:text(entry.name)});
 }
 for(const entry of Array.isArray(view.channels)?view.channels:[]){
  if(!record(entry)||!channelIndex(entry.channel)||seenChannels.has(entry.channel))continue;
  seenChannels.add(entry.channel);channels.push({channel:entry.channel,name:text(entry.name),kind:text(entry.kind)});
 }
 return {patterns,channels};
}

/** Whether the project came from FL Studio (an FLP import or FL identities on its records). */
export function isFlProject(patterns=[],lanes=[]){
 for(const entry of Array.isArray(patterns)?patterns:[]){
  const raw=entry?.cloudRaw??entry,dto=raw?.data?.pattern?raw.data:raw,content=dto?.pattern;
  if(content?.importSource?.format==='flp')return true;
  if(Array.isArray(content?.sources)&&content.sources.some(source=>fromDawRef(source?.dawRef)||fromRackId(source?.rackId)))return true;
 }
 return (Array.isArray(lanes)?lanes:[]).some(lane=>fromDawRef(lane?.dawRef));
}

/** The filter group a rack row is in: the group Freestyle names, else FL's default for its kind. */
export function flRowGroup(row){
 const named=text(row?.fl?.group);if(named)return named;
 if(row?.kind==='audio')return 'Audio';
 if(row?.kind==='automation')return 'Automation';
 return 'Unsorted';
}

/** The entries of the Channel Rack filter menu: All, FL's built-in groups, then any other named group. */
export function flChannelGroupOptions(rows=[]){
 const extra=[];
 for(const row of rows){const group=flRowGroup(row);if(!FL_DEFAULT_CHANNEL_GROUPS.includes(group)&&!extra.includes(group))extra.push(group);}
 return [FL_ALL_CHANNELS,...FL_DEFAULT_CHANNEL_GROUPS,...extra];
}

/** Rows shown for a filter value. Unknown values show everything (a group that has gone away). */
export function filterRowsByGroup(rows,filter){
 if(!filter||filter===FL_ALL_CHANNELS)return rows;
 const options=flChannelGroupOptions(rows);
 if(!options.includes(filter))return rows;
 return rows.filter(row=>flRowGroup(row)===filter);
}
