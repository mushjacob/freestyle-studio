/** FL Playlist rows and pattern order for FL-shaped Studio projects.
 *
 * FL's Playlist has numbered tracks (Track 1, Track 2, ...), and any track can hold pattern clips and audio clips.
 * Freestyle's FL-shaped import says which lane is which FL track:
 *
 *  - `lane.dawRef = {daw: "fl", track, name?, color?}` for a lane that holds a Playlist track's clips;
 *  - `project.dawView.playlistTracks = [{track, name, color, height, laneId, laneIds?}]` for every track,
 *    empty ones included (`laneId: null`);
 *  - lanes with `dawRef.channel` and no `dawRef.track` are Channel Rack channels, not Playlist rows;
 *  - `project.dawView.patterns = [{number, name, patternId}]`, or `importSource.patternId` on each pattern,
 *    give FL's pattern numbers.
 *
 * Nothing here guesses from names: a project without these fields gets null and keeps the generic layout.
 */
const record=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const id=value=>typeof value==='string'&&value.length>0&&value.length<=128;
const trackNumber=value=>Number.isSafeInteger(value)&&value>=1&&value<=4096;
const text=value=>typeof value==='string'&&value.trim().length>0&&value.length<=256?value:null;
const color=value=>typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value)?value.toLowerCase():null;

function flRef(lane){const ref=lane?.dawRef;return record(ref)&&ref.daw==='fl'?ref:null;}
function dawView(project){const view=project?.dawView;return record(view)&&view.daw==='fl'?view:null;}

// Upload lanes often have no dawRef. In that case verify the child's
// channel against another paired clip on its own source lane.
export function flSliceSource(project,child,channel){
 if(!child?.laneId||!Number.isSafeInteger(channel))return false;
 if(project.lanes?.some(lane=>lane.id===child.laneId&&flRef(lane)?.channel===channel))return true;
 const picture=dawView(project)?.audioClips;
 return project.clips?.some(other=>other.id!==child.id&&other.laneId===child.laneId&&(
  flRef(other)?.channel===channel||Array.isArray(picture)&&picture.some(c=>c.clipId===other.id&&c.channel===channel)
 ));
}

// Old clients uploaded the sample a second time after a split. Collapse
// only an exact s-<child ID> link in the view. Keep the original cloud
// identity for edits and leave all underlying server rows untouched.
export function flSliceRows(project,takes){
 const byId=new Map(takes.map(clip=>[clip.id,clip])),hidden=new Set(),linked=new Map();
 for(const duplicate of takes){
  const ref=flRef(duplicate),match=/^pl\/(\d+)\/s-([a-f0-9]{32})$/.exec(ref?.key);
  if(!match||ref.track!==Number(match[1])||ref.clipId!=='s-'+match[2])continue;
  const child=byId.get(match[2]);
  if(!child||child===duplicate||child.dawRef&&child.dawRef.key!==ref.key||!flSliceSource(project,child,ref.channel))continue;
  hidden.add(duplicate);linked.set(child,ref);
 }
 return hidden.size?takes.filter(take=>!hidden.has(take)).map(take=>linked.has(take)?{...take,dawRef:linked.get(take)}:take):takes;
}

/** Whether the project carries FL Playlist identities. */
export function hasFlPlaylist(project){
 const view=dawView(project);
 if(Array.isArray(view?.playlistTracks)&&view.playlistTracks.length)return true;
 return (Array.isArray(project?.lanes)?project.lanes:[]).some(lane=>trackNumber(flRef(lane)?.track));
}

/** The Playlist row (track - 1) of an audio clip Freestyle paired with FL's clip, or null. A paired clip card carries
 * `dawRef = {daw: "fl", key: "pl/<T>/<id>", clipId, track: T, channel}`: FL's track is the clip's own, whatever track
 * its Studio lane was imported for (FL Studio can move a clip to any track; the lane stays). */
export function flClipRow(clip){const ref=flRef(clip);return ref&&trackNumber(ref.track)?ref.track-1:null;}

/** A lane that is only an FL channel (Channel Rack / mixer identity), never a Playlist row. */
export function isFlChannelOnlyLane(lane){const ref=flRef(lane);return !!ref&&Number.isSafeInteger(ref.channel)&&!trackNumber(ref.track);}

/**
 * FL Playlist layout, or null for projects without FL identities.
 * Returns:
 *  - `rows`: index (track - 1) -> the lane that receives new clips on that track, or null for an empty track;
 *  - `laneTrack`: Map laneId -> row index, for every lane that belongs to a track (a track's extra lanes included);
 *  - `names`, `colors`: row index -> FL's track name / colour;
 *  - `channelLanes`: Set of lane ids that are FL channels only.
 * Trailing tracks that are empty, unnamed and default-coloured are left out (FL keeps 500 of them).
 */
export function flPlaylistLayout(project,{keepRows=0}={}){
 if(!hasFlPlaylist(project))return null;
 const view=dawView(project),lanes=Array.isArray(project?.lanes)?project.lanes:[],laneIds=new Set(lanes.filter(lane=>id(lane?.id)).map(lane=>lane.id));
 const rows=[],laneTrack=new Map(),names={},colors={},defaults=new Map(),channelLanes=new Set();
 const claim=(laneId,row)=>{if(id(laneId)&&laneIds.has(laneId)&&!laneTrack.has(laneId))laneTrack.set(laneId,row);};
 for(const lane of lanes){
  if(!id(lane?.id))continue;
  if(isFlChannelOnlyLane(lane)){channelLanes.add(lane.id);continue;}
  const ref=flRef(lane);if(!trackNumber(ref?.track))continue;
  const row=ref.track-1;claim(lane.id,row);if(!rows[row])rows[row]=lane.id;
  if(text(ref.name))names[row]=ref.name;if(color(ref.color))colors[row]=color(ref.color);
 }
 for(const entry of Array.isArray(view?.playlistTracks)?view.playlistTracks:[]){
  if(!record(entry)||!trackNumber(entry.track))continue;const row=entry.track-1;
  if(id(entry.laneId)&&laneIds.has(entry.laneId)){rows[row]=entry.laneId;claim(entry.laneId,row);}
  for(const extra of Array.isArray(entry.laneIds)?entry.laneIds:[])claim(extra,row);
  if(text(entry.name))names[row]=entry.name;if(color(entry.color))colors[row]=color(entry.color);
  defaults.set(row,entry.name===`Track ${entry.track}`&&!id(entry.laneId)&&!(Array.isArray(entry.laneIds)&&entry.laneIds.length));
 }
 // The default colour is the one most empty tracks share; a track with another colour was coloured by the user.
 const counts=new Map();for(const [row,plain]of defaults)if(plain&&colors[row])counts.set(colors[row],(counts.get(colors[row])||0)+1);
 const usual=[...counts].sort((a,b)=>b[1]-a[1])[0]?.[0]??null;
 let last=-1;
 for(let row=0;row<Math.max(rows.length,...[...defaults.keys()].map(key=>key+1));row++){
  const plain=defaults.has(row)?defaults.get(row)&&(!colors[row]||colors[row]===usual):!rows[row]&&!names[row];
  if(rows[row]||!plain)last=row;
 }
 const length=Math.max(last+1,keepRows);
 const out=Array.from({length},(_,row)=>rows[row]??null);
 for(const map of [names,colors])for(const key of Object.keys(map))if(Number(key)>=length)delete map[key];
 return {rows:out,laneTrack,names,colors,channelLanes};
}

/** Lanes the page made by dropping audio on an FL track (a row hint, playlist-row-hints.js): each belongs to the
 * hinted track, as one more of its lanes, so FL's tracks keep their rows and no row is added for the lane. A lane with
 * an FL identity of its own, or one FL's layout already places, keeps its place. Changes `layout.laneTrack`. */
export function flAdoptHintedLanes(layout,lanes,hints){
 if(!layout||!(hints instanceof Map)||!hints.size)return layout;
 const known=new Map((Array.isArray(lanes)?lanes:[]).filter(lane=>id(lane?.id)).map(lane=>[lane.id,lane]));
 for(const [laneId,row]of hints){
  const lane=known.get(laneId);if(!lane||flRef(lane)||layout.laneTrack.has(laneId)||layout.channelLanes.has(laneId)||!Number.isSafeInteger(row)||row<0||row>=4096)continue;
  layout.laneTrack.set(laneId,row);
 }
 return layout;
}

/** FL's pattern number for a pattern DTO, or null. */
export function flPatternNumber(entry,project){
 // Some list responses put the mapped id on the wrapper, others on
 // the score. A stale or unknown id cannot veto a known one, but two
 // different FL numbers must never route a step to an arbitrary pattern.
 const numbers=new Set(),outer=entry?.id,inner=entry?.data?.id;
 for(const source of [entry?.pattern?.importSource,entry?.data?.pattern?.importSource]){
  if(source?.format==='flp'&&source.shape==='fl-v2'&&Number.isSafeInteger(source.patternId))numbers.add(source.patternId);
 }
 const listed=dawView(project)?.patterns;
 if(Array.isArray(listed))for(const item of listed){
  if(!record(item)||!Number.isSafeInteger(item.number)||(!id(item.patternId)&&!Number.isSafeInteger(item.patternId)))continue;
  if(item.patternId===outer||item.patternId===inner)numbers.add(item.number);
 }
 if(numbers.size!==1)return null;
 const [number]=numbers;
 return number>=1&&number<=9999?number:null;
}

/** Patterns in FL's order (by FL pattern number); patterns without a number keep their order, after the numbered ones. */
export function sortFlPatterns(entries,project){
 const list=Array.isArray(entries)?entries:[];
 const numbered=list.map((entry,index)=>({entry,index,number:flPatternNumber(entry,project)}));
 if(!numbered.some(item=>item.number!=null))return list;
 return numbered.sort((a,b)=>(a.number??Infinity)-(b.number??Infinity)||a.index-b.index).map(item=>item.entry);
}

/** A browser starter pattern can predate the first FL edit and share its name.
 * Prefer a linked pattern on entry and when the first mapping arrives. Later
 * refreshes respect a deliberate selection of a browser-only pattern. */
export function flEntryPattern(project,preferred,previous=null){
 const raw=project?.cloud?.rawProject;
 if(!dawView(raw))return preferred;
 const linked=(p,r)=>flPatternNumber(p.cloudRaw??{id:p.cloudId??p.id},r)!=null;
 const prior=previous?.cloud?.rawProject;
 if(previous?.id===project.id&&dawView(prior)&&previous.patterns.some(p=>linked(p,prior)))return preferred;
 const current=project.patterns.find(p=>p.id===preferred);
 if(current&&linked(current,raw))return preferred;
 const mapped=project.patterns.filter(p=>linked(p,raw));
 return (mapped.find(p=>p.name===current?.name)??mapped[0])?.id??preferred;
}

export function flPatternLabel(pattern,project){
 const raw=project?.cloud?.rawProject;
 if(!dawView(raw)||!project.patterns.some(p=>p!==pattern&&p.name===pattern.name))return pattern.name;
 const number=flPatternNumber(pattern.cloudRaw??{id:pattern.cloudId??pattern.id},raw);
 return pattern.name+(number==null?' (Browser)':' (FL '+number+')');
}
