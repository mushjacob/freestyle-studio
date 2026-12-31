import {flSourceRef,flLaneRef,isFlProject,flViewChannels,flViewSourceTemplates} from './fl-channel-ref.js';
/** Pure rack projection. Pattern-local source records remain authoritative;
 * shared rows are views of explicit bindings, never engine/global setters.
 */
const clone=value=>value==null?value:structuredClone(value),own=(value,key)=>Object.prototype.hasOwnProperty.call(value||{},key);
const record=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const id=value=>typeof value==='string'&&value.length>0&&value.length<=256;
const durable=value=>typeof value==='string'&&value.length>0&&value.length<=64&&value.trim()===value;
const bindingString=value=>typeof value==='string'&&value.length>0&&value.trim()===value;
const sourceId=value=>typeof value==='string'&&value.length>0||typeof value==='number'&&Number.isFinite(value);
const error=(message,code='rack_canonical_required')=>Object.assign(new Error(message),{code});
const compare=(a,b)=>a<b?-1:a>b?1:0;
function canonical(value){
 if(Array.isArray(value))return value.map(canonical);
 if(record(value))return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])]));
 return value;
}
const key=value=>JSON.stringify(canonical(value));
function complete(value,path=new WeakSet()){
 if(!value||typeof value!=='object')return;
 if(path.has(value))throw error('Reload complete acyclic canonical rack data.');path.add(value);
 for(const [name,child]of Object.entries(value)){
  if((/^_+truncated/i.test(name)||name==='truncated'||/Truncated$/.test(name)||/_truncated$/.test(name))&&marked(child))throw error('Reload complete canonical patterns before projecting the project rack.');
  complete(child,path);
 }path.delete(value);
}
function marked(value,seen=new WeakSet()){if(value===false||value===0||value===''||value==null)return false;if(typeof value!=='object')return true;if(seen.has(value))return true;seen.add(value);const active=Object.values(value).some(child=>marked(child,seen));seen.delete(value);return active;}
/** Two independent 64-bit hashes keep row IDs bounded for RackSelection. Full
 * canonical keys are still compared; a hash collision rejects instead of merging.
 */
function boundedId(namespace,value){
 const text=key(value),mask=(1n<<64n)-1n;let a=14695981039346656037n,b=7809847782465536322n;
 for(let index=0;index<text.length;index++){const code=BigInt(text.charCodeAt(index));a=((a^code)*1099511628211n)&mask;b=((b^code)*14029467366897019727n)&mask;}
 return`${namespace}:${a.toString(16).padStart(16,'0')}${b.toString(16).padStart(16,'0')}`;
}
const extraPluginIdentity=['pluginId','pluginKey','pluginPath','vstPath','instrumentId','pluginIndex'];
function bindingFor(source,fl=null){
 // An explicit FL channel identity names the channel itself: FL lists it once, whatever pattern holds it.
 if(fl&&(source.kind==='sample'||source.kind==='plugin'))return{binding:{kind:'fl-channel',channel:fl.channel},missing:[]};
 if(source.kind==='plugin'){
  // The public PatternChannel names a plug-in channel by its instrument lane alone (laneId);
  // instrumentType is an older optional field and only refines the binding when it says something ('' does not).
  const missing=[];if(!durable(source.laneId))missing.push('laneId');
  if(source.instrumentType!=null&&source.instrumentType!==''&&(typeof source.instrumentType!=='string'||!source.instrumentType.trim()))missing.push('instrumentType');
  if(missing.length)return{binding:null,missing};
  const binding={kind:'plugin',laneId:source.laneId,...(source.instrumentType?{instrumentType:source.instrumentType}:{})};
  // Extra explicit plugin identities are compared conservatively. This does not
  // infer dispatch semantics or a new server contract for those optional fields.
  for(const field of extraPluginIdentity)if(own(source,field))binding[field]=clone(source[field]);
  return{binding,missing:[]};
 }
 if(source.kind==='sample'){
  const missing=[];if(!bindingString(source.rackId))missing.push('rackId');if(!bindingString(source.audioFileId))missing.push('audioFileId');
  if(own(source,'sampleRange')&&source.sampleRange!==null&&!record(source.sampleRange))missing.push('sampleRange');
  if(missing.length)return{binding:null,missing};
  const binding={kind:'sample',rackId:source.rackId,audioFileId:source.audioFileId};
  for(const field of ['sourceAudioFileId','sourceTrackId','sampleRange','padOnly'])if(own(source,field))binding[field]=clone(source[field]);
  return{binding,missing:[]};
 }
 return{binding:null,missing:['supported source kind']};
}
const overrideFields=['name','color','order','volume','muted','solo','busId','rootPitch','samplePlaybackMode','sampleReleaseTauSec','viewType','drumpadPads'];
function overrides(source){return Object.fromEntries(overrideFields.filter(field=>own(source,field)).map(field=>[field,clone(source[field])]));}
function canonicalPattern(entry){
 if(!record(entry))throw error('The project contains an incomplete canonical pattern.');
 const raw=entry.cloudRaw??entry,dto=raw?.data?.pattern?raw.data:raw,patternId=entry.cloudId??entry.id??raw.id??dto.id;complete(raw);
 if(!id(patternId)||!record(dto?.pattern)||!Array.isArray(dto.pattern.sources)||!Array.isArray(dto.pattern.events))throw error('Reload each pattern’s complete sources and events before projecting its rack.');
 for(const candidate of [raw.id,dto.id])if(candidate!=null&&String(candidate)!==patternId)throw error('A rack pattern has inconsistent canonical identities.','rack_pattern_identity_conflict');
 const seen=new Set();for(const source of dto.pattern.sources){if(!record(source)||!sourceId(source.id)||typeof source.kind!=='string'||!source.kind||seen.has(String(source.id)))throw error('A pattern contains duplicate or incomplete rack source identities.','rack_membership_ambiguous');seen.add(String(source.id));}
 const eventIds=new Set();for(const event of dto.pattern.events){if(!record(event)||typeof event.type!=='string'||!event.type||!sourceId(event.id)||eventIds.has(String(event.id)))throw error('A pattern contains duplicate or incomplete canonical events.');eventIds.add(String(event.id));}
 return{entry,dto,patternId};
}
function channelFor(project,entry,patternId,nativeId){
 const mapped=record(entry.cloudSources)?Object.entries(entry.cloudSources).filter(([,value])=>String(value)===String(nativeId)).map(([name])=>name):[];
 if(mapped.length>1)throw error('One pattern source maps to multiple UI channels.','rack_membership_ambiguous');
 const channels=Array.isArray(project.channels)?project.channels:[];
 const owned=channels.filter(channel=>{const native=channel.sourceId??channel.cloudSource?.id;return channel.patternSource===true&&String(channel.patternId)===patternId&&native!=null&&String(native)===String(nativeId)&&typeof channel.id==='string'&&channel.id.length>0;});
 if(owned.length>1)throw error('One pattern source has ambiguous UI owners.','rack_membership_ambiguous');
 if(mapped.length){
  const match=channels.filter(channel=>channel.id===mapped[0]);
  if(match.length>1||match.length&&(!owned.length||match[0]!==owned[0]))throw error('A pattern’s UI source mapping belongs to a different source owner.','rack_membership_ambiguous');
  return match.length?mapped[0]:null;
 }
 return owned[0]?.id??null;
}
function addDiagnostic(target,diagnostics,code,details={}){const value={code,...details};target.diagnostics.push(value);diagnostics.push(value);}
/** The starter rack (LABS, Kick, Snare, Hi Hat, 808) as FL lists one: the drums first, LABS below the 808. The rank of its
 * LABS channel while the pattern still has the starter's own order; null as soon as anybody moved a channel. */
const STARTER_DRUMS=['kick-audio','snare-audio','hihat-audio','808-audio'];
export const starterLabs=source=>source?.kind==='plugin'&&source.order===0&&(source.id==='plugin:labs'||source.instrumentType==='labs'||source.name==='LABS');
export function starterLabsRank(sources){
 const list=Array.isArray(sources)?sources:[],labs=list.find(starterLabs);if(!labs)return null;
 const orders=STARTER_DRUMS.map(rackId=>list.find(source=>source?.kind==='sample'&&source.rackId===rackId)?.order);
 return orders.every((order,index)=>order===index+1)?orders.at(-1)+.5:null;
}
/** The same rank for the open pattern. A pattern lists only the channels it uses, so one without LABS, or without some of the
 * drums, takes it from a pattern that still has the whole starter rack, unless its own channels say another order. */
export function shownLabsRank(patterns,current){
 const own=Array.isArray(current)?current:[],rank=starterLabsRank(own);if(rank!==null)return rank;
 const labs=own.find(source=>starterLabs({...source,order:0}));if(labs&&(labs.order!==0||own.some(source=>{const at=source?.kind==='sample'?STARTER_DRUMS.indexOf(source.rackId):-1;return at>=0&&source.order!==at+1;})))return null;
 for(const sources of patterns||[]){const other=starterLabsRank(sources);if(other!==null)return other;}return null;
}
/** A pattern's sources in the order the rack shows them (moves count from here). */
export function rackOrderedSources(sources){
 const list=Array.isArray(sources)?sources:[],rank=starterLabsRank(list);if(rank===null)return list;
 return list.map((source,index)=>({source,at:starterLabs(source)?rank:Number.isFinite(source.order)?source.order:index})).sort((a,b)=>a.at-b.at).map(item=>item.source);
}
/** Resolve only an exact canonical membership. A missing score is explicit and
 * never borrows a sibling source or creates an instrument/template implicitly.
 */
export function resolveRackMembership(row,patternId){
 if(!id(patternId)||!Array.isArray(row?.memberships))return{status:'missing',membership:null};
 const found=row.memberships.filter(member=>member.patternId===patternId);
 if(!found.length)return{status:'missing',membership:null};
 if(found.length!==1)return{status:'ambiguous',membership:null,memberships:clone(found)};
 return{status:'bound',membership:clone(found[0])};
}
export function projectRackView(project){
 const projectId=project?.cloud?.projectId??project?.id;
 if(!durable(projectId)||!Array.isArray(project?.patterns))throw error('The project rack needs an explicit project and complete canonical pattern list.');
 if(project.id!=null&&project.id!==projectId)throw error('The rack project envelope has conflicting identities.','rack_project_identity_conflict');
 complete(project.patterns);
 const patterns=project.patterns.map(canonicalPattern),patternIds=patterns.map(pattern=>pattern.patternId);
 if(new Set(patternIds).size!==patternIds.length)throw error('The rack contains duplicate canonical pattern identities.','rack_membership_ambiguous');
 const currentPatternId=patternIds.includes(project.selectedPattern)?project.selectedPattern:null,groups=new Map(),keyed=new Map(),diagnostics=[],rowKeys=new Map(),memberKeys=new Map(),positions=new Map();
 function rowFor(groupKey,kind,binding){
  let row=groups.get(groupKey);if(row)return row;
  const rowId=boundedId('project-rack',[projectId,groupKey]);if(rowKeys.has(rowId)&&rowKeys.get(rowId)!==groupKey)throw error('Rack row identity collision; no bindings were merged.','rack_row_id_collision');rowKeys.set(rowId,groupKey);
  row={id:rowId,projectId,kind,binding:clone(binding),memberships:[],diagnostics:[],lane:null,fl:null,channelKey:null};groups.set(groupKey,row);return row;
 }
 // A pattern that holds one instrument lane twice keeps two rows for it.
 const usedTwice=new Set(patterns.flatMap(({dto})=>{const lanes=dto.pattern.sources.filter(source=>source.kind==='plugin').map(source=>source.laneId);return lanes.filter((lane,index)=>lanes.indexOf(lane)!==index);}));
 /** The row of an instrument lane that another pattern saved with, or without, the optional instrumentType: one lane is one
  * instrument. Two different types, another plug-in identity or two possible rows are never merged. */
 function sameInstrument(binding,patternId){
  if(binding?.kind!=='plugin'||usedTwice.has(binding.laneId))return null;const {instrumentType,...plain}=binding,type=instrumentType||null;
  const found=[...groups.values()].filter(row=>{if(row.binding?.kind!=='plugin'||row.memberships.some(member=>member.patternId===patternId))return false;const {instrumentType:_,...other}=row.binding;return key(other)===key(plain)&&row.memberships.every(member=>!type||!member.source.instrumentType||member.source.instrumentType===type);});
  return found.length===1?found[0]:null;
 }
 /** The row of one source. Sample sources with one `channelKey` are one channel, whatever else differs, and two keys are
  * two channels. The row keeps the id of its first source's binding, so it stays the same when the key arrives. */
 function rowOf(source,fl,binding,patternId,claimed){
  const groupKey=key(binding?['binding',binding]:['independent-source',patternId,String(source.id)]),shared=!fl&&(source.kind==='sample'||source.kind==='plugin'&&!binding)&&id(source.channelKey)&&!claimed.has(source.channelKey)?source.channelKey:null;
  if(!shared)return groups.get(groupKey)??sameInstrument(binding,patternId)??rowFor(groupKey,source.kind,binding);
  claimed.add(shared);let row=keyed.get(shared);if(row)return row;
  const taken=groups.get(groupKey);row=rowFor(taken&&(taken.channelKey||taken.memberships.some(member=>member.patternId===patternId))?key(['channel',shared]):groupKey,source.kind,binding);row.channelKey=shared;keyed.set(shared,row);return row;
 }
 for(const {entry,dto,patternId}of patterns){
  const claimed=new Set();
  // A new project's LABS channel without a track, beside one that plays on that track: one instrument, one row. Never one with notes.
  const heir=source=>source.kind==='plugin'&&!source.laneId&&!source.dawRef&&source.instrumentType&&!dto.pattern.events.some(event=>String(event.sourceId)===String(source.id))&&dto.pattern.sources.some(other=>other!==source&&other.kind==='plugin'&&other.laneId&&(other.instrumentType===source.instrumentType||!other.instrumentType&&other.name===source.name));
  for(const [index,source]of dto.pattern.sources.entries()){
   if(heir(source))continue;
   const fl=flSourceRef(source,dto),{binding,missing}=bindingFor(source,fl),row=rowOf(source,fl,binding,patternId,claimed);
   if(row.memberships.some(member=>member.patternId===patternId))throw error('A pattern has more than one source for the same explicit rack binding.','rack_membership_ambiguous');
   const membershipKey=key([projectId,patternId,String(source.id)]),membershipId=boundedId('rack-membership',membershipKey);
   if(memberKeys.has(membershipId)&&memberKeys.get(membershipId)!==membershipKey)throw error('Rack membership identity collision.','rack_row_id_collision');memberKeys.set(membershipId,membershipKey);
   const member={id:membershipId,projectId,patternId,sourceId:source.id,channelId:channelFor(project,entry,patternId,source.id),source:clone(source),events:clone(dto.pattern.events.filter(event=>event.sourceId!=null&&String(event.sourceId)===String(source.id))),overrides:overrides(source)};
   row.memberships.push(member);positions.set(membershipId,index);
   if(fl){row.fl=row.fl||{channel:fl.channel,name:null,group:null};if(fl.name&&!row.fl.name)row.fl.name=fl.name;if(fl.group&&!row.fl.group)row.fl.group=fl.group;}
   if(!binding&&!row.channelKey)addDiagnostic(row,diagnostics,'rack_binding_incomplete',{rowId:row.id,patternId,sourceId:source.id,missing});
   if(member.channelId===null)addDiagnostic(row,diagnostics,'rack_ui_binding_missing',{rowId:row.id,patternId,sourceId:source.id});
  }
 }
 const rawLanes=project.cloud?.rawProject?.lanes??project.lanes;
 if(rawLanes!==undefined&&!Array.isArray(rawLanes))throw error('Reload the canonical lane list before projecting unused instruments.');
 const lanes=rawLanes??[],seenLanes=new Set(),flProject=isFlProject(project.patterns,lanes);complete(lanes);
 const paired=new Set();
 /** True when a channel without a track of its own plays this lane's instrument type (by name while a new project's track has no
  * plug-in yet); each channel stands for one lane. */
 function unboundInstrument(lane){
  const types=new Set((Array.isArray(lane.pluginChain)?lane.pluginChain:[]).map(item=>item?.type).filter(type=>typeof type==='string'&&type&&!type.startsWith('native-')));
  const row=[...groups.values()].find(row=>row.kind==='plugin'&&!row.binding&&!paired.has(row)&&row.memberships.some(member=>!member.source.laneId&&(types.size?types.has(member.source.instrumentType):!!member.source.name&&member.source.name===lane.name)));
  if(row)paired.add(row);return !!row;
 }
 const listedChannels=flProject?flViewChannels(project.cloud?.rawProject??project):new Map();
 for(const lane of lanes){
  if(!record(lane)||!durable(lane.id)||seenLanes.has(lane.id))throw error('The project contains ambiguous durable lane identities.','rack_membership_ambiguous');seenLanes.add(lane.id);
  if(lane.kind==='audio'&&flProject){
   // FL lists an audio clip's channel in the rack (group "Audio"). It has no steps of its own here.
   const fl=flLaneRef(lane),groupKey=key(fl?['binding',{kind:'fl-channel',channel:fl.channel}]:['fl-audio-lane',lane.id]);
   const existing=groups.get(groupKey);if(existing){existing.lane=clone(lane);continue;}
   // With FL's own channel list (dawView.channels) every channel is already named there: an audio lane without a
   // channel number is another Playlist row of one of them (a take placed twice), never a channel of its own.
   if(!fl&&listedChannels.size)continue;
   const row=rowFor(groupKey,'audio',fl?{kind:'fl-channel',channel:fl.channel}:null);row.lane=clone(lane);row.fl={channel:fl?.channel??null,name:fl?.name??null,group:fl?.group??null};continue;
  }
  if(lane.kind!=='instrument')continue;
  // An FL channel's own lane (dawRef.channel, not a Playlist track) belongs to that channel's row: FL lists it once.
  const laneFl=flProject&&lane.dawRef?.track==null?flLaneRef(lane):null;
  if(laneFl){const same=[...groups.values()].find(row=>row.fl?.channel===laneFl.channel);if(same){if(!same.lane)same.lane=clone(lane);continue;}}
  // ...and when no pattern uses that channel yet (an audio take's or an automation clip's channel), the lane IS the
  // channel's row: Freestyle's FL channel list names it, so it must not appear a second time as a lane of its own.
  if(laneFl){const listed=flViewChannels(project.cloud?.rawProject??project).get(laneFl.channel);if(listed){const binding={kind:'fl-channel',channel:laneFl.channel},kind=listed.kind==='audio'?'audio':listed.kind==='sampler'||listed.kind==='sample'?'sample':'plugin',row=rowFor(key(['binding',binding]),kind,binding);row.fl={channel:laneFl.channel,name:laneFl.name??null,group:laneFl.group??null};row.lane=clone(lane);continue;}}
  // FL projects: the importer gives each sample channel's pattern a playback lane (no plug-in, named after the
  // channel). It is a Playlist row, not a channel: FL's rack lists the channel once, from its sources.
  if(flProject&&lane.trackType==='pattern'&&Array.isArray(lane.pluginChain)&&lane.pluginChain.length===0&&!flLaneRef(lane)&&![...groups.values()].some(row=>row.memberships.some(member=>member.source?.laneId===lane.id)))continue;
  const matching=[...groups.values()].filter(row=>row.binding?.kind==='plugin'&&row.binding.laneId===lane.id||row.binding?.kind==='fl-channel'&&row.memberships.some(member=>member.source?.laneId===lane.id));
  if(matching.length){for(const row of matching)row.lane=clone(lane);continue;}
  // The track a pattern plays through is a Playlist row and a Mixer insert, never a channel: the pattern IS the rack.
  if(!flProject&&lane.trackType==='pattern')continue;
  // The starter project has a LABS track beside its LABS channel (which names no track). It is that same instrument: one row.
  if(!flProject&&unboundInstrument(lane))continue;
  const {binding,missing}=bindingFor({...lane,kind:'plugin',laneId:lane.id}),groupKey=key(binding?['binding',binding]:['independent-lane',lane.id]),row=rowFor(groupKey,'plugin',binding);row.lane=clone(lane);
  if(!binding)addDiagnostic(row,diagnostics,'rack_lane_binding_incomplete',{rowId:row.id,laneId:lane.id,missing});
 }
 const rows=[...groups.values()],sameHandle=new Map();
 // An FL audio-clip channel Freestyle did not number takes the first free FL channel number, in lane order.
 // Display order only (marked inferred): identity and edits never depend on it.
 // Freestyle's FL channel list is the authority for names, filter groups and kinds.
 const viewChannels=flViewChannels(project.cloud?.rawProject??project);
 // FL's rack lists every channel of the project, used in the shown pattern or not: a listed channel with no row
 // yet gets one (no memberships; its sources arrive with the project as it is used).
 if(flProject&&viewChannels.size){const have=new Set(rows.map(row=>row.fl?.channel).filter(Number.isSafeInteger));for(const [channel,entry]of viewChannels){if(have.has(channel))continue;const kind=entry.kind==='audio'?'audio':entry.kind==='sampler'||entry.kind==='sample'?'sample':'plugin',binding={kind:'fl-channel',channel},row=rowFor(key(['binding',binding]),kind,binding);row.fl={channel,name:null,group:null};rows.push(row);have.add(channel);}}
 if(viewChannels.size)for(const row of rows){const entry=Number.isSafeInteger(row.fl?.channel)?viewChannels.get(row.fl.channel):null;if(!entry)continue;if(entry.name)row.fl.name=entry.name;if(entry.group)row.fl.group=entry.group;if(entry.kind)row.fl.kind=entry.kind;if(entry.color)row.fl.color=entry.color;if(entry.insert!=null)row.fl.insert=entry.insert;}
 if(viewChannels.size){const templates=flViewSourceTemplates(project.cloud?.rawProject??project);for(const row of rows){const template=Number.isSafeInteger(row.fl?.channel)?templates.get(row.fl.channel):null;if(template)row.fl.sourceTemplate=template;}}
 if(flProject){const taken=new Set(rows.map(row=>row.fl?.channel).filter(Number.isSafeInteger));let next=0;for(const row of rows.filter(item=>item.kind==='audio'&&item.fl&&!Number.isSafeInteger(item.fl.channel))){while(taken.has(next))next++;if(next>Math.max(-1,...taken))break;row.fl.channel=next;row.fl.inferred=true;taken.add(next);}}
 const starterRank=flProject?null:shownLabsRank(patterns.map(pattern=>pattern.dto.pattern.sources),patterns.find(pattern=>pattern.patternId===currentPatternId)?.dto.pattern.sources);
 for(const row of rows){
  row.memberships.sort((a,b)=>compare(key([a.patternId,String(a.sourceId)]),key([b.patternId,String(b.sourceId)])));
  row.current=resolveRackMembership(row,currentPatternId);const current=row.current.membership?.source;
  row.names=[...new Set(row.memberships.map(member=>member.source.name).filter(name=>typeof name==='string'&&name.length))].sort(compare);
  row.orders=[...new Set(row.memberships.map(member=>member.source.order).filter(value=>typeof value==='number'&&Number.isFinite(value)))].sort((a,b)=>a-b);
  row.name=typeof row.fl?.name==='string'?row.fl.name:typeof current?.name==='string'?current.name:row.names.length===1?row.names[0]:row.memberships.length===0&&typeof row.lane?.name==='string'?row.lane.name:null;
  row.order=typeof current?.order==='number'&&Number.isFinite(current.order)?current.order:row.orders.length===1?row.orders[0]:null;
  if(row.order===0&&starterRank!==null&&row.memberships.some(member=>starterLabs(member.source)))row.shownOrder=starterRank;
  if(row.names.length>1&&!row.fl?.name)addDiagnostic(row,diagnostics,'rack_names_differ',{rowId:row.id,names:row.names.slice()});
  if(row.orders.length>1)addDiagnostic(row,diagnostics,'rack_orders_differ',{rowId:row.id,orders:row.orders.slice()});
  row.overrideDifferences=overrideFields.filter(field=>new Set(row.memberships.map(member=>key([own(member.source,field),member.source[field]]))).size>1);
  if(row.overrideDifferences.length)addDiagnostic(row,diagnostics,'rack_pattern_overrides_differ',{rowId:row.id,fields:row.overrideDifferences.slice()});
  const handle=row.binding?.kind==='sample'&&!row.channelKey?key(['sample',row.binding.rackId]):row.binding?.kind==='plugin'?key(['plugin',row.binding.laneId]):null;
  if(handle){if(!sameHandle.has(handle))sameHandle.set(handle,[]);sameHandle.get(handle).push(row);}
 }
 for(const conflicting of sameHandle.values())if(conflicting.length>1){const code=conflicting[0].kind==='sample'?'rack_sample_binding_conflict':'rack_plugin_binding_conflict',rowIds=conflicting.map(row=>row.id).sort(compare);for(const row of conflicting)addDiagnostic(row,diagnostics,code,{rowId:row.id,rowIds});}
 // Only consistent explicit order can serve as a project-level display hint.
 // Current-pattern name/order remain available without changing stable row IDs.
 // FL channel order comes first: FL's rack is in channel order. Rows FL did not name follow, in the open pattern's order; a
 // channel this pattern does not use stands where another pattern has it.
 const flRank=row=>Number.isSafeInteger(row.fl?.channel)?row.fl.channel:Infinity,orderRank=row=>row.shownOrder??row.order??row.orders[0]??Infinity;
 // A channel saved without an order stands where its pattern lists it: a new one comes last, as in FL. Then the unused instruments, by track.
 const laneRank=new Map(lanes.map((lane,index)=>[lane.id,index])),listed=row=>row.current.membership?positions.get(row.current.membership.id)??Infinity:Infinity,trackRank=row=>laneRank.get(row.lane?.id)??Infinity;
 const by=(rank,a,b)=>{const x=rank(a),y=rank(b);return x===y?0:x<y?-1:1;};
 rows.sort((a,b)=>by(flRank,a,b)||by(orderRank,a,b)||by(listed,a,b)||by(trackRank,a,b)||compare(a.id,b.id));
 return{projectId,patternIds:patternIds.slice(),currentPatternId,rows,diagnostics};
}
