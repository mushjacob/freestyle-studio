import {applyLaneRowHints} from './playlist-row-hints.js';
/** What an action with its own request will look like, on screen from the click until Freestyle has saved it. Each one changes
 * the shown project in place and returns false when there is nothing to show, also because the saved project already has it. */
const list=value=>Array.isArray(value)?value:[],close=(a,b)=>Math.abs(a-b)<1e-6;

/** Puts the tracks on `rows` (lane ids by row): clips, names, colours and mutes stay with their track. */
export function layOutTracks(project,rows,{gone=null}={}){
 const old=list(project.cloud?.timelineLaneIds),to=track=>{const id=old[track];if(!id)return track;const at=rows.indexOf(id);return at<0?null:at;};
 for(const field of ['clips','audioClips'])if(Array.isArray(project[field]))project[field]=project[field].flatMap(clip=>{const track=to(clip.track);return track===null||gone&&clip.laneId===gone?[]:[track===clip.track?clip:{...clip,track}];});
 for(const field of ['trackNames','trackColors'])if(project[field]&&typeof project[field]==='object')project[field]=Object.fromEntries(Object.entries(project[field]).flatMap(([row,value])=>{const track=to(Number(row));return track===null?[]:[[track,value]];}));
 if(Array.isArray(project.mutedTracks))project.mutedTracks=project.mutedTracks.flatMap(row=>{const track=to(row);return track===null?[]:[track];});
 project.cloud={...project.cloud,timelineLaneIds:rows};return true;
}
/** A new empty track on `row`; the tracks below it move down only when that row is taken. */
export function showNewTrack(project,{id,name,kind='audio',row}){
 const old=list(project.cloud?.timelineLaneIds);if(!project.cloud||old.includes(id)||!Number.isInteger(row)||row<0)return false;
 layOutTracks(project,applyLaneRowHints([...old,id],new Map([[id,row]])));
 project.trackNames={...project.trackNames,[row]:name};
 const raw=project.cloud.rawProject||{};project.cloud.rawProject={...raw,lanes:[...list(raw.lanes),{id,name,kind,trackType:kind,volume:1,pan:0,muted:false,soloed:false,pluginChain:[]}]};return true;
}
/** The row a new track will have once it is saved: below the last one by saved order, where that row is free. */
export function rowOfNewTrack(project,id,hints=new Map()){
 const shown=list(project.cloud?.timelineLaneIds),order=lane=>Number.isFinite(Number(lane.order??NaN))?Number(lane.order):Number.MAX_VALUE;
 const saved=list(project.cloud?.rawProject?.lanes).filter(lane=>shown.includes(lane.id)).sort((a,b)=>order(a)-order(b)).map(lane=>lane.id);
 return saved.length===shown.filter(Boolean).length?applyLaneRowHints([...saved,id],hints).indexOf(id):shown.length;
}
/** The track is gone with its clips and with the rack channels that play it. */
export function showDeletedTrack(project,laneId,hints=new Map()){
 const old=list(project.cloud?.timelineLaneIds);if(!old.includes(laneId))return false;
 layOutTracks(project,applyLaneRowHints(old.filter(id=>id&&id!==laneId),new Map([...hints].filter(([id])=>id!==laneId))),{gone:laneId});
 if(Array.isArray(project.channels))project.channels=project.channels.filter(channel=>channel.laneId!==laneId);
 const raw=project.cloud.rawProject||{};project.cloud.rawProject={...raw,lanes:list(raw.lanes).filter(lane=>lane.id!==laneId)};return true;
}
/** Tracks in a new order. Tracks that `order` does not name stay behind the ones it does. */
export function showTrackOrder(project,order){
 const old=list(project.cloud?.timelineLaneIds),known=order.map(id=>id&&old.includes(id)?id:undefined),named=new Set(known),rows=[...known,...old.filter(id=>id&&!named.has(id))];
 while(rows.length&&!rows.at(-1))rows.pop();if(JSON.stringify(rows)===JSON.stringify(old))return false;return layOutTracks(project,rows);
}
/** A clip on another track and beat. */
export function showMovedClip(project,isClip,{track,start}){
 const clip=[...list(project.clips),...list(project.audioClips)].find(isClip);if(!clip||clip.track===track&&close(clip.start,start))return false;clip.track=track;clip.start=start;return true;
}
