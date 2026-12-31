/** An instrument channel of a pattern plays through its instrument track. The LABS channel a new project starts with can be
 *  saved without one: its steps and notes are then silent. This finds the track each such channel belongs to. */
const record=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const plays=(lane,type)=>(Array.isArray(lane.pluginChain)?lane.pluginChain:[]).some(item=>(item?.type??item?.typeId??item?.type_id)===type);

/** [{patternId, channelId, laneId}]. Only when exactly one free track plays that instrument. */
export function unlinkedInstruments(raw){
 const lanes=(Array.isArray(raw?.lanes)?raw.lanes:[]).filter(lane=>record(lane)&&lane.kind==='instrument'&&lane.trackType!=='pattern'&&typeof lane.id==='string'&&lane.id&&!lane.dawRef),found=[];
 for(const entry of Array.isArray(raw?.patterns)?raw.patterns:[]){
  const sources=entry?.pattern?.sources;if(!Array.isArray(sources)||typeof entry.id!=='string')continue;
  const used=new Set(sources.map(source=>source?.laneId).filter(Boolean));
  for(const source of sources){
   if(!record(source)||source.kind!=='plugin'||source.laneId||source.dawRef||typeof source.id!=='string'||typeof source.instrumentType!=='string'||!source.instrumentType)continue;
   const fits=lanes.filter(lane=>!used.has(lane.id)&&plays(lane,source.instrumentType)),lane=fits[0];
   if(fits.length!==1)continue;used.add(lane.id);found.push({patternId:entry.id,channelId:source.id,laneId:lane.id});
  }
 }
 return found;
}

/** `before` with the tracks that instrument channels got since then (a repair, not an edit). `after` is the newer project. */
export function carryLinks(before,after){
 if(!before||!after||typeof before!=='object'||typeof after!=='object')return before;
 for(const [key,value]of Object.entries(before)){
  if(key==='sources'&&Array.isArray(value)&&Array.isArray(after[key]))for(const source of value){if(source?.kind!=='plugin'||source.laneId)continue;const now=after[key].find(item=>item?.id===source.id);if(now?.kind==='plugin'&&typeof now.laneId==='string'&&now.laneId)source.laneId=now.laneId;}
  else if(value&&typeof value==='object'&&!Array.isArray(value))carryLinks(value,after[key]);
 }
 return before;
}
