/** FL Studio's live room picture, read and written by the page (docs/HOST_CONTRACT.md, "Live DAW room").
 *
 * An FL-shaped project's `daw-sync` room holds FL Studio's project as keys. The Studio API covers patterns, notes,
 * Playlist pattern clips, channel levels and insert faders; the keys below have no Studio API request yet, so the
 * page reads them from `host.dawRoom.state()` and writes them with `host.dawRoom.sendOps()` as a room member (the
 * server relays the ops to every FL Studio in the room and keeps them for one that joins later):
 *
 * | key | value |
 * | --- | --- |
 * | `mx/<track>/<slot 1-10>` | the effect in a mixer slot `{n: plug-in name, m: mix 0..1, st?: FL's reference to its state}`; null removes it (track 0 = Master) |
 * | `fx/<track>/<slot-1>/enabled` | `[plug-in name, 1|0]`: on or bypassed (a bare 1|0 from older members is read too). It can outlive a removed effect: `mx/<track>/<slot>` says what is loaded |
 * | `at/<channel>` | what an automation clip controls. A channel: `{c: channel, k}` with `k` `"channel_volume"` / `"channel_pan"` (its volume and pan) or `"vol"` / `"pan"` (FL's volume MULTIPLIER and pan OFFSET, not its knobs). A mixer track: `{mt: mixer track, k: "vol"|"pan"}` (its fader and pan). Apps list the newer words they know in their presence, `file.knows`; an FL without that channel makes the clip from it (the channel must be the next free one) |
 * | `am/<channel>` | the automation clip's points `[[tick, value 0..1, tension, shape], ...]`, ticks from the clip's start |
 * | `pl/<track>/<id>` | a Playlist clip; `{au: channel, s: start tick, l: length ticks}` is an automation clip, `{p: pattern, s, l, o?, m?}` a pattern clip (`o` = ticks trimmed off its start, `m` = 1 muted) |
 * | `pat/<n>/name` | a pattern's name |
 * | `ch/count`, `ch/<c>/name`, `ch/<c>/kind` | the Channel Rack: how many channels, their names and kinds |
 * | `ppq` | FL's ticks per beat (96 when absent) |
 * | `pt/muted` | the muted Playlist tracks: the whole list of 1-based track numbers `[2, 5]` (absent or `[]` = none) |
 * | `pt/solo` | the soloed Playlist tracks: the whole list of 1-based track numbers, numbered as in `pt/muted` (absent or `[]` = none) |
 * | `pt/names` | the renamed Playlist tracks: `{"<track number>": "name"}`, only tracks with a name of their own (absent or `{}` = none) |
 * | `ch/<c>/solo` | 1 or 0: Channel Rack channel `c` (zero-based) is soloed; beside FL's `ch/<c>/mute` |
 * | `mx/<n>/solo` | 1 or 0: mixer insert `n` (1..125) is soloed; beside FL's `mx/<n>/mute` |
 * | `cg/<channel>` | a channel's instrument `{g: FL's name for it, fm: "native"|…, st?: FL's reference to its state}`; on the next free channel an FL adds it (fl-generator-add.js) |
 * | `cs/<channel>` | a channel's sample `{f: "m:<sha256>.<ext>", k: "sampler"|"audio_clip", n?: file name}` (fl-audio-drop.js) |
 * | `ct/<channel>` | a Sampler or Audio Clip channel's time stretching `{m, ps, x, t}` (fl-time-stretch.js) |
 *
 * Everything here is pure except `createFlRoom`, which holds the membership.
 */
export const FL_EFFECT_SLOTS=10;
export const FL_MIXER_TRACK_MAX=126;
const record=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const int=value=>Number.isSafeInteger(value);
const finite=value=>typeof value==='number'&&Number.isFinite(value);
const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
const round=(value,places=6)=>{const scale=10**places;return Math.round(value*scale)/scale;};
const fail=(message,code='fl_room_invalid')=>Object.assign(new Error(message),{code});
const track=value=>{if(!int(value)||value<0||value>FL_MIXER_TRACK_MAX)throw fail('Choose an FL Studio mixer track (0 to 126).');return value;};
const slotNumber=value=>{if(!int(value)||value<1||value>FL_EFFECT_SLOTS)throw fail('Choose an effect slot (1 to 10).');return value;};

/** FL's ticks per beat in this room. */
export function flRoomPpq(state){const ppq=state?.ppq;return int(ppq)&&ppq>0&&ppq<=9600?ppq:96;}

/** How many Channel Rack channels FL has: `ch/count`, or one past the highest channel any key names. */
export function flRoomChannelCount(state){
 let highest=-1;
 for(const key of Object.keys(state||{})){const m=/^(?:ch|am|at|cs|cg)\/(\d+)(?:\/|$)/.exec(key);if(m)highest=Math.max(highest,Number(m[1]));}
 const count=state?.['ch/count'];
 return Math.max(int(count)&&count>=0?count:0,highest+1);
}

/** The ten effect slots of a mixer track: `[{slot, name, mix, enabled}]` (name null = empty). */
export function flEffectSlots(state,mixerTrack){
 track(mixerTrack);
 return Array.from({length:FL_EFFECT_SLOTS},(_,index)=>{
  const slot=index+1,value=state?.[`mx/${mixerTrack}/${slot}`],name=record(value)&&typeof value.n==='string'&&value.n.trim()?value.n:null,raw=state?.[`fx/${mixerTrack}/${index}/enabled`],same=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.trim().toLowerCase()===b.trim().toLowerCase(),enabled=Array.isArray(raw)?(same(raw[0],name)||typeof raw[0]!=='string'?raw[raw.length-1]:1):raw;
  return{slot,name,mix:name&&finite(value.m)?clamp(value.m,0,1):1,enabled:name?!(enabled===0||enabled===false):false,wrapped:!!name&&/^Fruity Wrapper$/i.test(name)};
 });
}
/** Ops that put a plug-in into a slot (an occupied slot is replaced, as in FL). */
export function flEffectAddOps({mixerTrack,slot,name,mix=1}){
 const clean=typeof name==='string'?name.trim():'';
 if(!clean||clean.length>128||/[\u0000-\u001f\u007f]/.test(clean))throw fail('Name the plug-in as FL Studio lists it.');
 if(/^Fruity Wrapper$/i.test(clean))throw fail('A VST or AU plug-in travels with the FL Studio project file; add it in FL Studio.');
 return[[`mx/${track(mixerTrack)}/${slotNumber(slot)}`,{n:clean,m:round(clamp(finite(mix)?mix:1,0,1))}]];
}
/** The effect key owns its format and state reference too. A mix edit must keep them and must
 * never load an old plug-in back into a slot that somebody else has replaced. */
export function flEffectMixOps(state,{mixerTrack,slot,name,mix}){
 const key=`mx/${track(mixerTrack)}/${slotNumber(slot)}`,current=state?.[key];
 if(!record(current)||typeof name!=='string'||!name.trim()||current.n!==name)throw fail('The effect in this slot changed. Try again.');
 if(!finite(mix)||mix<0||mix>1)throw fail('Choose an effect mix between 0 and 100%.');
 return [[key,{...current,m:round(mix)}]];
}
export function flEffectRemoveOps({mixerTrack,slot}){return[[`mx/${track(mixerTrack)}/${slotNumber(slot)}`,null]];}
/** Bypass or enable the plug-in in a slot: `[name, 1|0]`, the form FL Studio members publish. */
export function flEffectEnableOps({mixerTrack,slot,name,enabled}){if(typeof name!=='string'||!name.trim())throw fail('That slot is empty.');return[[`fx/${track(mixerTrack)}/${slotNumber(slot)-1}/enabled`,[name,enabled?1:0]]];}
/** Writes of this page that the room has not confirmed yet (an effect's on/off, `fx/<track>/<slot-1>/enabled`).
 *
 * The room's picture is optimistic: a write shows at once, before the server has it. Until the server's echo the
 * control is `pending`; the echo `confirms` it (the room holds it and has passed it to FL Studio). A different value
 * for the key from another member afterwards is FL Studio's own state (it publishes a bypass that changes there, and
 * its real state when it did not take ours): the control follows the room, and `room()` reports it as `overruled`
 * while this page's write is still the last one it made for that key. Pure: the caller sends, paints and tells. */
export class FlPendingWrites{
 constructor(){this.writes=new Map();}
 /** This page sent `value` for `key`; `previous` is what the room held before (to put back if nobody confirms). */
 sent(key,value,previous){this.writes.set(key,{value,previous,confirmed:false});}
 /** The write for `key` still waits for the server's echo. */
 pending(key){const entry=this.writes.get(key);return !!entry&&!entry.confirmed;}
 /** The room changed (`createFlRoom` detail; `state` the picture now). Returns `[{key, outcome, value, previous}]`
  *  with outcome 'confirmed' (the echo) or 'overruled' (the room holds another value than this page wrote). */
 room({ops=[],own=false,local=false,reset=false}={},state={}){
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),out=[];
  if(reset){
   for(const [key,entry]of[...this.writes]){this.writes.delete(key);if(!same(state?.[key]??null,entry.value))out.push({key,outcome:'overruled',value:state?.[key]??null,previous:entry.previous});}
   return out;
  }
  if(own&&local)return out;
  for(const [key,value]of ops||[]){
   const entry=this.writes.get(key);if(!entry)continue;
   if(own){if(same(value,entry.value)&&!entry.confirmed){entry.confirmed=true;out.push({key,outcome:'confirmed',value,previous:entry.previous});}continue;}
   this.writes.delete(key);
   if(!same(value,entry.value))out.push({key,outcome:'overruled',value,previous:entry.previous});
  }
  return out;
 }
 /** The wait for `key`'s echo of `value` is over: the unconfirmed write (to put `previous` back), or null when it
  *  was confirmed, overruled or replaced by a newer write meanwhile. A confirmed write is forgotten here. */
 expire(key,value){
  const entry=this.writes.get(key);if(!entry||JSON.stringify(entry.value)!==JSON.stringify(value))return null;
  this.writes.delete(key);return entry.confirmed?null:entry;
 }
}
/** The first empty slot of a mixer track, or null when all ten are taken. */
export function flFreeEffectSlot(state,mixerTrack){return flEffectSlots(state,mixerTrack).find(entry=>!entry.name)?.slot??null;}

/** FL Studio's own effects, by the name its plug-in database uses. A plug-in that is not on this list can be typed. */
export const FL_STOCK_EFFECTS=Object.freeze(['Fruity Parametric EQ 2','Fruity Limiter','Fruity Compressor','Fruity Multiband Compressor','Maximus','Fruity Soft Clipper','Soundgoodizer','Transient Processor','Fruity Reeverb 2','Fruity Convolver','LuxeVerb','Fruity Delay 3','Fruity Delay Bank','Fruity Chorus','Fruity Flanger','Fruity Flangus','Fruity Phaser','Vintage Chorus','Vintage Phaser','Fruity Love Philter','Fruity Free Filter','Fruity Filter','EQUO','Fruity Stereo Enhancer','Fruity Stereo Shaper','Fruity Balance','Fruity Send','Fruity Blood Overdrive','Fruity Fast Dist','Fruity WaveShaper','Fruity Squeeze','Distructor','Hardcore','Effector','Gross Beat','Fruity Peak Controller','Fruity Formula Controller','Frequency Shifter','Pitcher','Fruity Vocoder','Vocodex','Edison','Wave Candy','Fruity Spectroman','Fruity dB Meter','Fruity NoteBook']);
/** Stock effects plus every plug-in name the room already uses, stock order first. */
export function flEffectNames(state){
 const used=new Set();
 for(const [key,value]of Object.entries(state||{}))if(/^mx\/\d+\/\d+$/.test(key)&&record(value)&&typeof value.n==='string'&&value.n.trim()&&!/^Fruity Wrapper$/i.test(value.n))used.add(value.n.trim());
 return[...FL_STOCK_EFFECTS,...[...used].filter(name=>!FL_STOCK_EFFECTS.includes(name)).sort()];
}

/** `[[tick, value, tension, shape], ...]` sorted by tick, or [] for anything else. */
export function flAutomationPoints(value){
 if(!Array.isArray(value))return[];
 return value.filter(point=>Array.isArray(point)&&finite(point[0])&&point[0]>=0&&finite(point[1])).map(point=>[point[0],clamp(point[1],0,1),finite(point[2])?clamp(point[2],-1,1):0,int(point[3])&&point[3]>=0?point[3]:0]).sort((a,b)=>a[0]-b[0]);
}
/** The words for a channel's own volume and pan. Apps from before them cannot make or keep such a clip. */
export const FL_CHANNEL_WORDS=Object.freeze(['channel_volume','channel_pan']);
/** Whether this view makes such clips at all. OFF until the live room keeps these words when an older app, which has no
 * word for them, reports that the clip controls nothing. Existing clips are drawn and named either way. */
export const FL_CHANNEL_AUTOMATION=false;
/** Whether every connected FL Studio member who may edit says it knows both words (`file.knows` in the presence), and
 * there is one. A member that has said nothing (yet) does not know them; viewers and other DAWs do not count. */
export function flChannelWordsKnown(peers){
 const members=(Array.isArray(peers)?peers:[]).filter(peer=>record(peer)&&peer.dawConnected===true&&peer.role!=='viewer'&&typeof peer.daw==='string'&&/^fl(?![a-z])/i.test(peer.daw.trim()));
 return members.length>0&&members.every(peer=>{const known=peer.file?.knows;return Array.isArray(known)&&FL_CHANNEL_WORDS.every(word=>known.includes(word));});
}
/** Where a channel's volume or pan knob stands, 0..1 as an automation point (FL's defaults when the room has none). */
export function flChannelKnobValue(state,channel,control){
 if(control==='channel_pan'){const pan=state?.[`ch/${channel}/pan`];return finite(pan)?clamp((pan+1)/2,0,1):.5;}
 const volume=state?.[`ch/${channel}/vol`];return finite(volume)?clamp(volume,0,1):.78125;
}
const CHANNEL_CONTROLS={channel_volume:'volume',channel_pan:'pan',vol:'volume multiplier',pan:'pan offset',sep:'stereo separation'},MIXER_CONTROLS={vol:'volume',pan:'pan',sep:'stereo separation'};
/** What an automation clip controls, in words, from its `at/<channel>` value. */
export function flAutomationTargetLabel(state,target){
 if(!record(target))return null;
 const control=(int(target.mt)?MIXER_CONTROLS:CHANNEL_CONTROLS)[target.k]||(int(target.p)?`parameter ${target.p+1}`:null);if(!control)return null;
 if(int(target.mt)){const name=state?.[`mx/${target.mt}/name`];const where=target.mt===0?'Master':typeof name==='string'&&name.trim()?name:`Insert ${target.mt}`;return int(target.sl)?`${where} slot ${target.sl} ${control}`:`${where} ${control}`;}
 if(int(target.c)){const name=state?.[`ch/${target.c}/name`];return `${typeof name==='string'&&name.trim()?name:`Channel ${target.c+1}`} ${control}`;}
 return null;
}
/** Every automation clip on FL's Playlist: `[{key, track, id, channel, start, length, roomLength, muted, name, points,
 * offset, target}]` (ticks; `track` is FL's 1-based Playlist track), in Playlist order. `length` (= `roomLength`) is
 * the clip's `l` and `offset` its `o`: the ticks trimmed off the envelope's start (0 when the key has none). The
 * clip's length is its own: it does not follow the envelope's last point. */
export function flAutomationClips(state){
 const clips=[];
 for(const [key,value]of Object.entries(state||{})){
  const m=/^pl\/(\d+)\/([^/]+)$/.exec(key);if(!m||!record(value)||!int(value.au)||value.au<0)continue;
  const playlistTrack=Number(m[1]),start=Number(value.s),length=Number(value.l);if(playlistTrack<1||playlistTrack>500||!(start>=0)||!(length>0))continue;
  const channel=value.au,target=record(state[`at/${channel}`])?state[`at/${channel}`]:null,named=state[`ch/${channel}/name`],points=flAutomationPoints(state[`am/${channel}`]),last=points.length?points[points.length-1][0]:0;
  clips.push({key,track:playlistTrack,id:m[2],channel,start,length,roomLength:length,offset:finite(value.o)&&value.o>0?Math.round(value.o):0,muted:value.m===1||value.m===true,name:typeof named==='string'&&named.trim()?named:flAutomationTargetLabel(state,target)||`Automation ${channel+1}`,points,target});
 }
 return clips.sort((a,b)=>a.track-b.track||a.start-b.start||a.id.localeCompare(b.id));
}
// `o` and `m` are always written, as FL Studio writes them: a value without them leaves FL's trim and mute as they were.
const clipValue=clip=>({au:clip.channel,s:Math.round(clip.start),l:Math.max(1,Math.round(clip.length)),o:clip.offset>0?Math.round(clip.offset):0,m:clip.muted===true});
/** Ops that make a new automation clip: its channel (the next free one), what it controls, its points and its
 * Playlist clip, in the order an FL Studio needs them. The channel's count, name and kind are FL's to report (it
 * names the clip itself), so they are not sent. `target` is `{channel, control}` with control `channel_volume` or
 * `channel_pan` (only when `flChannelWordsKnown`), or `{mixerTrack, control}` with control `vol` or `pan`.
 * Returns `{ops, channel, key}`. */
export function flAutomationCreateOps(state,{target,playlistTrack,start,length,value=.5,id,name=null}){
 const control=target?.control,words=int(target?.mixerTrack)?['vol','pan']:FL_CHANNEL_WORDS;if(!words.includes(control))throw fail('Automation clips from the browser control volume or pan.');
 let at;
 if(int(target.mixerTrack))at={mt:track(target.mixerTrack),k:control};
 else if(int(target.channel)&&target.channel>=0)at={c:target.channel,k:control};
 else throw fail('Choose the channel or mixer track to automate.');
 if(!int(playlistTrack)||playlistTrack<1||playlistTrack>500)throw fail('Choose a Playlist track for the automation clip.');
 if(typeof id!=='string'||!/^[A-Za-z0-9_-]{4,64}$/.test(id))throw fail('The automation clip needs an id.');
 const ticks=Math.max(1,Math.round(length)),begin=Math.max(0,Math.round(start)),level=round(clamp(finite(value)?value:.5,0,1)),channel=flRoomChannelCount(state),key=`pl/${playlistTrack}/${id}`;
 const label=typeof name==='string'&&name.trim()?name.trim().slice(0,128):flAutomationTargetLabel(state,at);
 return{channel,key,label,ops:[[`at/${channel}`,at],[`am/${channel}`,[[0,level,0,0],[ticks,level,0,0]]],[key,{au:channel,s:begin,l:ticks,o:0,m:false}]]};
}
/** Ops for a moved, trimmed, muted or re-tracked automation clip (a clip changing track is null at the old key plus
 * the same id at the new one, in one batch). `length` is the clip's `l`; `offset` its `o`, the ticks trimmed off the
 * envelope's start (a left trim moves `start` and `offset` together and shortens `length`); `o` is left out at 0. */
export function flAutomationClipOps(clip,{playlistTrack=clip.track,start=clip.start,length=clip.roomLength??clip.length,offset=clip.offset??0,muted=clip.muted}={}){
 if(!int(playlistTrack)||playlistTrack<1||playlistTrack>500)throw fail('Choose a Playlist track for the automation clip.');
 if(!finite(length)||length<1)throw fail('An automation clip is at least one tick long.');
 const next=clipValue({channel:clip.channel,start:Math.max(0,start),length,offset:finite(offset)?Math.max(0,offset):0,muted}),key=`pl/${playlistTrack}/${clip.id}`;
 return key===clip.key?[[key,next]]:[[clip.key,null],[key,next]];
}
// Both windows still address the original automation channel. Splitting
// a placement must not rewrite the envelope or change another occurrence.
export function flAutomationSliceOps(clip,cut,id){
 const left=Math.round(cut)-clip.start;
 if(!int(left)||left<=0||left>=clip.length)throw fail('Choose a split point inside the automation clip.');
 if(typeof id!=='string'||!/^[A-Za-z0-9_-]{4,64}$/.test(id)||id===clip.id)throw fail('The second automation clip needs a new ID.');
 const right={...clip,id,start:clip.start+left,length:clip.length-left,offset:clip.offset+left};
 return [...flAutomationClipOps(clip,{length:left}),[`pl/${clip.track}/${id}`,clipValue(right)]];
}
export function flAutomationClipDeleteOps(clip){return[[clip.key,null]];}
/** Ops that replace an automation clip's points. The first point stays at tick 0, as FL keeps it. */
export function flAutomationPointsOps(channel,points){
 if(!int(channel)||channel<0)throw fail('Choose an automation clip.');
 const clean=flAutomationPoints(points).map(point=>[Math.round(point[0]),round(point[1]),round(point[2]),point[3]]);
 if(clean.length<1)throw fail('An automation clip keeps at least one point.');
 const unique=[];for(const point of clean){if(unique.length&&unique[unique.length-1][0]===point[0])unique[unique.length-1]=point;else unique.push(point);}
 unique[0][0]=0;
 return[[`am/${channel}`,unique]];
}
/** The envelope's value at a tick (straight segments; a hold shape is drawn by the caller). */
export function flAutomationValueAt(points,tick){
 const list=flAutomationPoints(points);if(!list.length)return null;if(tick<=list[0][0])return list[0][1];
 for(let i=1;i<list.length;i++)if(tick<=list[i][0]){const [t0,v0]=list[i-1],[t1,v1]=list[i];return t1===t0?v1:v0+(v1-v0)*(tick-t0)/(t1-t0);}
 return list[list.length-1][1];
}

/** FL's muted Playlist tracks (`pt/muted`): a Set of 1-based track numbers. */
export function flMutedTracks(state){const list=state?.['pt/muted'];return new Set(Array.isArray(list)?list.filter(value=>int(value)&&value>=1&&value<=500):[]);}
/** Ops that mute or unmute one Playlist track: the key holds the whole list, so the whole list is written (ascending).
 * `muted` omitted toggles. */
export function flTrackMuteOps(state,playlistTrack,muted){
 if(!int(playlistTrack)||playlistTrack<1||playlistTrack>500)throw fail('Choose an FL Studio Playlist track (1 to 500).');
 const list=flMutedTracks(state),next=muted===undefined?!list.has(playlistTrack):muted===true;
 if(next)list.add(playlistTrack);else list.delete(playlistTrack);
 return[['pt/muted',[...list].sort((a,b)=>a-b)]];
}

const playlistTrack=value=>{if(!int(value)||value<1||value>500)throw fail('Choose an FL Studio Playlist track (1 to 500).');return value;};
/** FL's soloed Playlist tracks (`pt/solo`): a Set of 1-based track numbers, numbered as in `pt/muted`. */
export function flSoloTracks(state){const list=state?.['pt/solo'];return new Set(Array.isArray(list)?list.filter(value=>int(value)&&value>=1&&value<=500):[]);}
/** Ops that solo or unsolo one Playlist track: the whole list is written (ascending), as `pt/muted` is. `soloed`
 * omitted toggles. `exclusive` (FL's own solo: one track at a time) leaves only this track in the list. */
export function flTrackSoloOps(state,track,soloed,{exclusive=false}={}){
 playlistTrack(track);
 const list=flSoloTracks(state),next=soloed===undefined?!list.has(track):soloed===true;
 if(exclusive&&next)list.clear();
 if(next)list.add(track);else list.delete(track);
 return[['pt/solo',[...list].sort((a,b)=>a-b)]];
}
/** Whether a Playlist track is heard: not muted, and soloed when any track is. */
export function flTrackAudible(state,track){const solo=flSoloTracks(state);return !flMutedTracks(state).has(track)&&(!solo.size||solo.has(track));}
/** The renamed Playlist tracks (`pt/names`): a Map from the 1-based track number to its name. Only tracks someone
 * named are there; every other track shows FL's "Track N". */
export function flTrackNames(state){
 const names=new Map(),value=state?.['pt/names'];if(!record(value))return names;
 for(const [key,name]of Object.entries(value)){const number=/^[1-9]\d{0,2}$/.test(key)?Number(key):0;if(number>=1&&number<=500&&typeof name==='string'&&name.trim())names.set(number,name.trim().slice(0,128));}
 return names;
}
/** A Playlist track's own name in the room, or null (it shows "Track N"). */
export function flTrackName(state,track){return flTrackNames(state).get(track)??null;}
/** Ops that name one Playlist track: the whole object is written (keys ascending). An empty name, or FL's default
 * "Track N" for that track, removes the entry. */
export function flTrackNameOps(state,track,name){
 playlistTrack(track);
 const clean=typeof name==='string'?name.trim().slice(0,128):'';
 if(/[\u0000-\u001f\u007f]/.test(clean))throw fail('A track name is plain text.');
 const names=flTrackNames(state);
 if(!clean||clean===`Track ${track}`)names.delete(track);else names.set(track,clean);
 return[['pt/names',Object.fromEntries([...names].sort((a,b)=>a[0]-b[0]).map(([number,value])=>[String(number),value]))]];
}
const switchOn=value=>value===1||value===true;
/** Channel Rack solo (`ch/<c>/solo`, 1|0; `c` is FL's zero-based channel): true, false, or null when the room does
 * not say. */
export function flChannelSolo(state,channel){if(!int(channel)||channel<0)return null;const value=state?.[`ch/${channel}/solo`];return value===undefined||value===null?null:switchOn(value);}
export function flChannelSoloOps(channel,soloed){
 if(!int(channel)||channel<0||channel>9999)throw fail('Choose an FL Studio channel.');
 return[[`ch/${channel}/solo`,soloed?1:0]];
}
/** FL's channel solo (one channel at a time): solo this channel and unsolo every other one; on the only soloed
 * channel it unsolos. One batch. */
export function flChannelSoloExclusiveOps(state,channel){
 const soloed=flSoloChannels(state),others=soloed.filter(n=>n!==channel);
 if(soloed.includes(channel)&&!others.length)return flChannelSoloOps(channel,false);
 return[...(soloed.includes(channel)?[]:flChannelSoloOps(channel,true)),...others.flatMap(n=>flChannelSoloOps(n,false))];
}
/** Every channel the room marks soloed, ascending. */
export function flSoloChannels(state){const out=[];for(const [key,value]of Object.entries(state||{})){const m=/^ch\/(\d+)\/solo$/.exec(key);if(m&&switchOn(value))out.push(Number(m[1]));}return out.sort((a,b)=>a-b);}
/** Mixer insert solo (`mx/<n>/solo`, 1|0; inserts 1..125, the Master has no solo): true, false, or null when the
 * room does not say. */
export function flInsertSolo(state,insert){if(!int(insert)||insert<1||insert>125)return null;const value=state?.[`mx/${insert}/solo`];return value===undefined||value===null?null:switchOn(value);}
const insertNumber=value=>{if(!int(value)||value<1||value>125)throw fail('Choose an FL Studio insert (1 to 125) to solo.');return value;};
export function flInsertSoloOps(insert,soloed){return[[`mx/${insertNumber(insert)}/solo`,soloed?1:0]];}
/** Every insert the room marks soloed, ascending. */
export function flSoloInserts(state){const out=[];for(const [key,value]of Object.entries(state||{})){const m=/^mx\/(\d+)\/solo$/.exec(key);if(m&&switchOn(value)&&Number(m[1])>=1&&Number(m[1])<=125)out.push(Number(m[1]));}return out.sort((a,b)=>a-b);}
/** FL's solo from the mute switch (one insert at a time): solo this insert and unsolo every other one; a click on
 * the only soloed insert unsolos it. One batch. */
export function flInsertSoloExclusiveOps(state,insert){
 insertNumber(insert);
 const soloed=flSoloInserts(state),others=soloed.filter(n=>n!==insert);
 if(soloed.includes(insert)&&!others.length)return flInsertSoloOps(insert,false);
 return[...(soloed.includes(insert)?[]:flInsertSoloOps(insert,true)),...others.flatMap(n=>flInsertSoloOps(n,false))];
}

/** FL's pattern numbers a project already uses (`dawView.patterns`, each pattern's `importSource.patternId`, and the
 * room's `pat/<n>/…` and `pn/<n>/…` keys). */
export function flPatternNumbers(rawProject,patterns,state){
 const used=new Set(),take=value=>{if(int(value)&&value>=1&&value<=9999)used.add(value);};
 for(const entry of Array.isArray(rawProject?.dawView?.patterns)?rawProject.dawView.patterns:[])take(entry?.number);
 for(const entry of Array.isArray(patterns)?patterns:[]){const dto=entry?.cloudRaw?.data?.pattern?entry.cloudRaw.data:entry?.cloudRaw??entry;const imported=dto?.pattern?.importSource??dto?.importSource;if(imported?.format==='flp')take(imported.patternId);}
 for(const key of Object.keys(state||{})){const m=/^(?:pat|pn)\/(\d+)\//.exec(key);if(m)take(Number(m[1]));}
 return used;
}
export function flNextPatternNumber(used){let next=1;for(const value of used)next=Math.max(next,value+1);return next;}
export function flPatternNameOps(number,name){
 if(!int(number)||number<1||number>9999)throw fail('That is not an FL Studio pattern.');
 const clean=typeof name==='string'?name.trim().slice(0,128):'';if(!clean)throw fail('Name the pattern.');
 return[[`pat/${number}/name`,clean]];
}
/** A pattern deleted for everyone: `pat/<N>/del` = 1 (every FL Studio deletes pattern N with its clips, and publishes
 * the same mark when a person deletes one there). Only the mark: a `pat/<N>/name` written after it, even null, made
 * FL Studio create pattern N again without a name (seen on the real rig). */
export function flPatternDeleteOps(number){
 if(!int(number)||number<1||number>9999)throw fail('That is not an FL Studio pattern.');
 return[[`pat/${number}/del`,1]];
}
/** A pattern the view creates with number N: its name, and the delete mark of an earlier pattern N cleared. */
export function flPatternCreateOps(number,name){return[...flPatternNameOps(number,name),[`pat/${number}/del`,null]];}
/** Only FL-assigned pattern numbers travel in pat/sel. */
export function flSelectedPattern(state){
 const value=state?.['pat/sel'];
 return int(value)&&value>=1&&value<=9999?value:null;
}
export function flSelectPatternOps(number){
 if(!int(number)||number<1||number>9999)throw fail('That is not an FL Studio pattern.');
 return [['pat/sel',number]];
}
/** FL pattern numbers the room marks deleted (`pat/<N>/del` = 1), ascending. */
export function flDeletedPatterns(state){
 const out=[];for(const [key,value]of Object.entries(state||{})){const m=/^pat\/(\d+)\/del$/.exec(key);if(m&&(value===1||value===true))out.push(Number(m[1]));}
 return out.sort((a,b)=>a-b);
}
/** The room key and value of a pattern clip the Studio made (`s-<placement id>`), with FL's trim and mute:
 * `{key, value}`. Ticks are rounded to whole FL ticks. */
export function flPatternClipOp({playlistTrack,placementId,patternNumber,startTick,lengthTick,offsetTick=0,muted=false}){
 if(!int(playlistTrack)||playlistTrack<1||playlistTrack>500||typeof placementId!=='string'||!placementId||!int(patternNumber)||patternNumber<1)throw fail('That clip is not on an FL Studio Playlist track.');
 const offset=Math.max(0,Math.round(offsetTick));
 return{key:`pl/${playlistTrack}/s-${placementId}`,value:{p:patternNumber,s:Math.max(0,Math.round(startTick)),l:Math.max(1,Math.round(lengthTick)),...(offset?{o:offset}:{}),...(muted?{m:1}:{})}};
}
/** A saved pattern placement's trim as FL's clip offset (`o`, whole ticks from the pattern's start). A loop phase is
 * a position inside one cycle of the pattern, so a phase that rounds to the cycle's full length (2999 ms of 3000 is
 * tick 384 of 384) is the pattern's start: 0, never the pattern's end. */
export function flPlacementOffsetTicks(placement,{bpm=120,ppq=96}={}){
 const tick=60000/(Number(bpm)>0?Number(bpm):120)/(int(ppq)&&ppq>0?ppq:96),ms=value=>Number.isFinite(Number(value))&&Number(value)>0?Number(value):0;
 const phase=ms(placement?.loopPhaseMs??placement?.loop_phase_ms),source=ms(placement?.offsetMs??placement?.offset_ms),offset=Math.round(Math.max(phase,source)/tick);
 if(phase<=source)return offset;
 const cycle=Math.round(ms(placement?.durationMs??placement?.duration_ms)/tick);
 return cycle>0&&offset>=cycle?offset%cycle:offset;
}

/** How long edits made while the room is briefly not joined are kept for the rejoin, and how many. */
export const FL_ROOM_GAP_MS=20_000,FL_ROOM_QUEUE_MAX=512;
/** How often an unconnected room is asked for again once the quick attempts are used up. */
export const FL_ROOM_RETRY_MS=15_000;
export const FL_ROOM_VIEWER_MESSAGE='You can view this project but not edit it: ask the owner for edit access.';
const STEP_ROW_KEY=/^ch\/\d+\/g\/\d+$/,STEP_ROW=/^[01]{0,64}$/;

/** What a room key is, in words for the person ("the steps of channel 3 in pattern 2"). */
export function flRoomKeyLabel(key){
 const text=String(key??''),insert=n=>Number(n)===0?'the Master track':`mixer track ${n}`;
 let m;
 if((m=/^ch\/(\d+)\/g\/(\d+)$/.exec(text)))return `the steps of channel ${Number(m[1])+1} in pattern ${m[2]}`;
 if((m=/^pn\/(\d+)\/(\d+)\//.exec(text)))return `a note of channel ${Number(m[2])+1} in pattern ${m[1]}`;
 if((m=/^ch\/(\d+)\/(vol|pan|mute|solo|name)$/.exec(text)))return `channel ${Number(m[1])+1}'s ${({vol:'volume',pan:'pan',mute:'mute',solo:'solo',name:'name'})[m[2]]}`;
 if((m=/^mx\/(\d+)\/(vol|pan|mute|solo)$/.exec(text)))return `the ${({vol:'volume',pan:'pan',mute:'mute',solo:'solo'})[m[2]]} of ${insert(m[1])}`;
 if((m=/^mx\/(\d+)\/eq\//.exec(text)))return `the EQ of ${insert(m[1])}`;
 if((m=/^mx\/(\d+)\/(\d+)$/.exec(text)))return `effect slot ${m[2]} of ${insert(m[1])}`;
 if((m=/^fx\/(\d+)\/(\d+)\/enabled$/.exec(text)))return `the on/off switch of effect slot ${Number(m[2])+1} of ${insert(m[1])}`;
 if((m=/^fx\/(\d+)\/(\d+)\//.exec(text)))return `a plug-in control in effect slot ${Number(m[2])+1} of ${insert(m[1])}`;
 if((m=/^gen\/(\d+)\//.exec(text)))return `a plug-in control of channel ${Number(m[1])+1}`;
 if((m=/^pl\/(\d+)\//.exec(text)))return `a clip on Playlist track ${m[1]}`;
 if((m=/^pat\/(\d+)\/name$/.exec(text)))return `the name of pattern ${m[1]}`;
 if((m=/^pat\/(\d+)\/del$/.exec(text)))return `the removal of pattern ${m[1]}`;
 if(text==='pat/sel')return 'the selected pattern';
 if((m=/^a[tm]\/(\d+)$/.exec(text)))return `the automation clip on channel ${Number(m[1])+1}`;
 if((m=/^ct\/(\d+)$/.exec(text)))return `the time stretching of channel ${Number(m[1])+1}`;
 if((m=/^cg\/(\d+)$/.exec(text)))return `the instrument on channel ${Number(m[1])+1}`;
 if((m=/^cs\/(\d+)$/.exec(text)))return `the audio file on channel ${Number(m[1])+1}`;
 if(text==='pt/muted')return 'the Playlist track mutes';
 if(text==='pt/solo')return 'the Playlist track solos';
 if(text==='pt/names')return 'the Playlist track names';
 if(text==='tempo')return 'the tempo';
 return text?`"${text}"`:'an edit';
}
/** The keys of a batch in words: the first `most`, then "and N more". */
export function flRoomKeysLabel(keys,most=2){
 const labels=[...new Set((Array.isArray(keys)?keys:[]).map(flRoomKeyLabel))];
 if(!labels.length)return 'an edit';
 const shown=labels.slice(0,most),last=shown.pop(),text=shown.length?`${shown.join(', ')} and ${last}`:last;
 return labels.length>most?`${text} and ${labels.length-most} more`:text;
}
/** A Channel Rack row written while the room was away, put onto the row the room holds now: only the steps this
 *  page changed (`ours` against `base`) are taken, every other step stays as the room has it. Non-rows: `ours`. */
export function flMergeStepRow(base,ours,theirs){
 const row=value=>value==null?'':value;
 if(![base,ours,theirs].every(value=>value==null||typeof value==='string'&&STEP_ROW.test(value)))return ours;
 const b=row(base),o=row(ours),t=row(theirs);let out='';
 for(let i=0;i<64;i++){const mine=o[i]==='1',was=b[i]==='1';out+=mine!==was?(mine?'1':'0'):(t[i]==='1'?'1':'0');}
 return out.replace(/0+$/,'')||null;
}

/**
 * The page's membership of the FL room. `host.dawRoom` must offer `state`, `onOps` and `sendOps` (the standalone host
 * does; an older host does not, and then `available` is false and nothing is sent).
 *
 *  - `start()` joins (keeps the membership until `stop()`); safe to call again after a project change. A room that
 *    cannot be joined now (no live session, the network) is asked for again: 1 s doubling five times, then every
 *    15 s; only a refusal of this person (401, 403, a fatal error) ends it.
 *  - `state()` the room's keys; `{}` until joined.
 *  - `send(ops)` publishes; throws `fl_room_unavailable` / `fl_room_not_joined` / `fl_room_viewer` with words for
 *    the person.
 *  - `onChange(cb)` cb({ops, own, reset, refused}) after the picture changed.
 *  - `onNotice(cb)` cb({kind, ...}) for what the person must hear of: 'reconnecting', 'restored' ({sent}),
 *    'dropped' ({keys, reason: 'timeout'|'viewer'|'overflow'|'left'}), 'refused' ({code, message, keys, reverted}),
 *    'status' (role or connection changed).
 *
 * A gap. The host's socket drops now and then and is joined again within seconds. Through such a gap (up to
 * `gapMs`) this membership stays `joined` for its callers: `state()` is the last picture with the edits made
 * meanwhile on top, and `send()` keeps them, in order, and publishes them on the rejoin (a Channel Rack row is put
 * onto the row the room holds by then). When the room is not back in time, or this member is a viewer by then, they
 * are dropped and a 'dropped' notice names them; nothing is lost silently. `connected` is the socket's own state.
 */
export function createFlRoom({getRoom,log=()=>{},later=setTimeout,cancel=clearTimeout,gapMs=FL_ROOM_GAP_MS,queueMax=FL_ROOM_QUEUE_MAX,retryMs=FL_ROOM_RETRY_MS,random=Math.random,page=globalThis.document}={}){
 const listeners=new Set(),noticeListeners=new Set();
 let linked=false,everJoined=false,holding=false,role=null,stopOps=null,stopState=null,stopError=null,bound=null,lastState=null,waiting=null;
 // gap: {timer, retry, queue: [{ops, base: Map}], count, overlay}
 let gap=null;
 const room=()=>{try{return getRoom?.()||null;}catch{return null;}};
 const capable=target=>!!target&&typeof target.join==='function'&&typeof target.state==='function'&&typeof target.onOps==='function'&&typeof target.sendOps==='function';
 const emit=detail=>{for(const cb of [...listeners]){try{cb(detail);}catch(error){log('fl room listener failed',error);}}};
 const notify=detail=>{for(const cb of [...noticeListeners]){try{cb(detail);}catch(error){log('fl room notice failed',error);}}};
 const resetDetail=()=>({ops:[],own:false,reset:true,from:null});
 const read=target=>{try{return target.state()||{};}catch{return{};}};
 const hostRole=target=>{try{const self=target.selfId?.(),peer=self&&target.peers?.().find(entry=>entry?.id===self);return peer?.role||null;}catch{return null;}};
 const queuedKeys=()=>gap?[...new Set(gap.queue.flatMap(batch=>batch.ops.map(op=>op[0])))]:[];
 function beginGap(){
  if(gap)return;
  gap={queue:[],count:0,overlay:null,timer:null,retry:null};
  gap.timer=later(()=>{if(gap){gap.timer=null;endGap('timeout');}},gapMs);
  log('fl-room-gap',{linked});notify({kind:'reconnecting'});
 }
 /** Leaves the gap. 'flushed': everything was sent. Any other reason drops what is still queued, with a notice. */
 function endGap(reason){
  const was=gap;if(!was)return;gap=null;
  if(was.timer!==null)cancel(was.timer);if(was.retry!==null)cancel(was.retry);
  const keys=[...new Set(was.queue.flatMap(batch=>batch.ops.map(op=>op[0])))];
  log('fl-room-gap-end',{reason,dropped:keys.length,sent:was.sent||0});
  if(keys.length)notify({kind:'dropped',keys,reason});
  else if(reason==='flushed')notify({kind:'restored',sent:was.sent||0});
  else notify({kind:'status'});
  // The picture the callers saw (the last one plus their queued edits) is over either way: draw the room's own.
  emit(resetDetail());
 }
 function enqueue(ops,base){
  const before=new Map();
  for(const [key]of ops){
   // The value under this page's first queued write of the key: what a row merge starts from.
   let known=false;
   for(const batch of gap.queue){if(batch.base.has(key)){before.set(key,batch.base.get(key));known=true;break;}}
   if(!known)before.set(key,base[key]);
   // A later write of a key replaces the queued one: one value a key, in the order of the last write.
   for(const batch of gap.queue){const kept=batch.ops.filter(op=>op[0]!==key);gap.count-=batch.ops.length-kept.length;batch.ops=kept;}
  }
  gap.queue=gap.queue.filter(batch=>batch.ops.length);
  gap.queue.push({ops:ops.map(op=>[op[0],op[1]]),base:before});gap.count+=ops.length;gap.overlay=null;
  const lost=[];
  while(gap.count>queueMax&&gap.queue.length>1){const oldest=gap.queue.shift();gap.count-=oldest.ops.length;lost.push(...oldest.ops.map(op=>op[0]));}
  if(lost.length){log('fl-room-queue-overflow',{dropped:lost.length});notify({kind:'dropped',keys:lost,reason:'overflow'});}
  log('fl-room-queued',{ops:ops.length,queued:gap.count});
 }
 /** Sends what is queued, oldest first. False when the host still does not take it. */
 function flush(target){
  if(!gap||!linked)return false;
  if(role==='viewer'){endGap('viewer');return true;}
  while(gap.queue.length){
   const batch=gap.queue[0],fresh=read(target);
   const ops=batch.ops.map(([key,value])=>STEP_ROW_KEY.test(key)?[key,flMergeStepRow(batch.base.get(key),value,fresh[key])]:[key,value])
    // A merged row that is what the room already holds needs no write.
    .filter(([key,value])=>!(STEP_ROW_KEY.test(key)&&(fresh[key]??null)===value));
   let sent=!ops.length;
   if(!sent)try{sent=target.sendOps(ops)===true;}catch(error){log('fl room flush failed',error);}
   if(!sent){
    if(hostRole(target)==='viewer'){role='viewer';endGap('viewer');return true;}
    if(gap.retry===null)gap.retry=later(()=>{if(!gap)return;gap.retry=null;const now=room();if(capable(now))flush(now);},1000);
    return false;
   }
   gap.queue.shift();gap.count-=batch.ops.length;gap.sent=(gap.sent||0)+ops.length;gap.overlay=null;
  }
  lastState=read(target);endGap('flushed');return true;
 }
 function bind(target){
  if(bound===target)return;stopOps?.();stopState?.();stopError?.();bound=target;
  // `local`: this page's own write as the host applied it at once; the server's echo of it comes without.
  // `refused`: the room did not take a write of this page and the host put the old values back.
  stopOps=target.onOps((ops,meta={})=>{
   if(linked){lastState=read(target);if(gap)gap.overlay=null;}
   if(meta.refused===true&&typeof target.onError!=='function')notify({kind:'refused',code:meta.code??null,message:null,keys:(ops||[]).map(op=>op[0]),reverted:true});
   // During a gap the callers keep the picture they have; the rejoin draws the room's.
   if(gap&&!linked)return;
   emit({ops,own:meta.own===true,local:meta.local===true,reset:meta.reset===true,refused:meta.refused===true,from:meta.from??null});
  });
  stopState=typeof target.onState==='function'?target.onState(snapshot=>{
   if(typeof snapshot?.role==='string'&&snapshot.role!==role){role=snapshot.role;notify({kind:'status'});}
   const next=snapshot?.joined===true?null:snapshot?.unavailable===true?'unavailable':snapshot?.retrying===true?'retrying':snapshot?.error?'refused':null;
   if(next!==waiting){waiting=next;notify({kind:'status'});}
   const now=snapshot?.joined===true;if(now===linked)return;
   linked=now;
   if(now){everJoined=true;lastState=read(target);if(gap)flush(target);else{notify({kind:'status'});emit(resetDetail());}return;}
   if(holding&&everJoined&&role!=='viewer'&&gapMs>0){if(!gap){lastState??={};beginGap();}return;}
   notify({kind:'status'});emit(resetDetail());
  }):null;
  // A whole frame the room refused (`invalid_op`, `invalid_value`, `editor_required`) or never had (`connection_lost`):
  // never silent. The report names its edits as `key`, `keys` or both.
  stopError=typeof target.onError==='function'?target.onError(error=>{
   if(error?.code==='editor_required'&&role!=='viewer'){role='viewer';if(gap)endGap('viewer');}
   const keys=[...new Set([error?.key,...Array.isArray(error?.keys)?error.keys:[]])].filter(key=>typeof key==='string'&&key);
   log('fl-room-refused',{code:error?.code??null,keys,reverted:error?.reverted===true});
   notify({kind:'refused',code:error?.code??null,message:typeof error?.message==='string'?error.message:null,keys,reverted:error?.reverted===true});
  }):null;
 }
 let generation=0,retry=null,attempt=0;
 function reset(){
  generation++;if(retry!==null)cancel(retry);retry=null;attempt=0;
  holding=false;if(gap)endGap('left');
  linked=false;everJoined=false;role=null;lastState=null;waiting=null;stopOps?.();stopState?.();stopError?.();bound=stopOps=stopState=stopError=null;
 }
 // The host reconnects established sockets. Before the first welcome, the host or its ticket endpoint may still be
 // starting when the project loads, and the room itself may not be there (its session ended): keep asking.
 function retryStart(){
  if(retry!==null)return;
  const mine=generation,wait=attempt<5?1000*2**attempt:Math.round(retryMs*(1+random()*.2));attempt++;
  retry=later(()=>{
   if(mine!==generation)return;retry=null;if(!page?.hidden||typeof page.addEventListener!=='function'){void start();return;}
   // Nobody looks at a hidden page: it asks again as soon as it is shown.
   const shown=()=>{if(page.hidden)return;page.removeEventListener('visibilitychange',shown);if(mine===generation)void start();};page.addEventListener('visibilitychange',shown);
  },wait);
 }
 async function start(){
  if(holding||retry!==null)return linked;
  const target=room();if(!capable(target)||target.available===false){if(attempt<5)retryStart();return false;}
  const mine=generation;bind(target);holding=true;
  try{
   const welcome=await target.join();
   if(mine!==generation)return false;
   attempt=0;role=welcome?.role||hostRole(target)||role;waiting=null;
   if(!linked){linked=true;everJoined=true;lastState=read(target);if(gap)flush(target);}
   notify({kind:'status'});emit(resetDetail());return role!=='viewer';
  }catch(error){
   if(mine!==generation)return false;
   holding=false;linked=false;log('fl room join failed',error?.code||error);
   const refusal=error?.fatal===true||[401,403].includes(error?.status);
   waiting=refusal?'refused':error?.unavailable===true||error?.status===404?'unavailable':'retrying';notify({kind:'status'});
   if(!refusal&&error?.code!=='superseded')retryStart();
   return false;
  }
 }
 const overlay=()=>{
  if(!gap.overlay){const picture={...(lastState||{})};for(const batch of gap.queue)for(const [key,value]of batch.ops){if(value===null)delete picture[key];else picture[key]=value;}gap.overlay=Object.freeze(picture);}
  return gap.overlay;
 };
 return Object.freeze({
  get available(){return capable(room());},
  /** Joined, or briefly away with the edits kept (see "A gap"). */
  get joined(){return linked||!!gap;},
  /** The host's socket is joined right now. */
  get connected(){return linked;},
  /** Away for a moment: edits are kept for the rejoin. */
  get reconnecting(){return !!gap&&!linked;},
  /** How many edits wait for the rejoin. */
  get queued(){return gap?gap.count:0;},
  /** This member's role in the room ('owner', 'editor', 'viewer'), null until known. */
  get role(){return role;},
  get viewer(){return role==='viewer';},
  /** Why the room is not joined although the view wants it: 'unavailable' (no live session now: asked for again),
   *  'retrying' (not reachable: asked for again), 'refused' (this person may not join), 'lost' (it was joined and
   *  the gap ran out) or null. */
  get waiting(){return linked||gap?null:waiting||(holding&&everJoined?'lost':null);},
  get canSend(){const target=room();return capable(target)&&(linked||!!gap)&&role!=='viewer';},
  start,
  stop(){const target=holding?bound:null;reset();try{target?.leave();}catch{}},
  reset,
  state(){const target=room();if(!capable(target))return{};if(gap&&(!linked||gap.queue.length))return overlay();if(!linked)return{};return lastState=read(target);},
  send(ops){
   const target=room();
   if(!capable(target))throw fail('This Freestyle host does not pass FL Studio edits from the browser yet.','fl_room_unavailable');
   if(role==='viewer')throw fail(FL_ROOM_VIEWER_MESSAGE,'fl_room_viewer');
   if(!linked&&!gap)throw fail('FL Studio’s live room is not connected. Try again in a moment.','fl_room_not_joined');
   if(!Array.isArray(ops)||ops.some(op=>!Array.isArray(op)||op.length!==2||typeof op[0]!=='string'||!op[0]||op[0].length>512||op[1]===undefined))throw fail('That edit is not one the live room takes.','fl_room_invalid_op');
   if(!ops.length)return true;
   if(linked&&!gap){
    if(target.sendOps(ops)){lastState=read(target);return true;}
    if(hostRole(target)==='viewer'){role='viewer';notify({kind:'status'});throw fail(FL_ROOM_VIEWER_MESSAGE,'fl_room_viewer');}
    // The host did not take it although it says it is joined: its socket is closing. Keep the edit for the rejoin.
    if(!(gapMs>0))throw fail('The live room did not take the change.','fl_room_refused');
    lastState=read(target);beginGap();
   }
   // Everything waits behind what is already queued, so the order holds.
   enqueue(ops,overlay());
   if(linked)flush(target);
   return true;
  },
  onChange(cb){listeners.add(cb);return()=>listeners.delete(cb);},
  onNotice(cb){noticeListeners.add(cb);return()=>noticeListeners.delete(cb);},
 });
}

/** Audio clips. FL Studio publishes each as `pl/<track>/<id>` = `{a:<channel>, s, l, ss, se, m}` (ticks; `ss`/`se` the
 * part of the sample played). The project's audio clips carry no room id, so a clip is matched once to the key with
 * its channel, track and start, and from then on a change of the SAVED clip (start, length, offset, mute, track,
 * removal) that the room does not already show is written to that key. Unknown fields of the value are kept.
 * `clips`: `[{id, channel, track (1-based), startMs, durationSec, offsetSec, muted}]`; `tracked`: Map from the last
 * call (empty at first). Returns `{ops, tracked, adopt}`; `adopt` lists paired clips FL Studio moved or trimmed (the
 * room shows another start, length or offset than the unchanged saved clip) for the caller to save. A clip no key
 * matches is left alone: nothing is invented. */
export function flAudioClipSync(state,tracked,clips,{ppq=flRoomPpq(state),bpm=120}={}){
 // A missing collection or unidentified row cannot prove that a saved clip was removed.
 if(!Array.isArray(clips)||clips.some(clip=>typeof clip?.id!=='string'||!clip.id.trim())){
  return {ops:[],tracked:new Map(tracked),adopt:[]};
 }
 const tick=60000/(Number(bpm)>0?Number(bpm):120)/ppq,round2=value=>Math.round(value*100)/100,next=new Map(),ops=[],claimed=new Set([...(tracked||new Map()).values()].map(entry=>entry.key));
 const keys=Object.entries(state||{}).filter(([key,value])=>/^pl\/\d+\/[^/]+$/.test(key)&&value&&typeof value==='object'&&Number.isSafeInteger(value.a));
 const seen=new Set(),adopt=[],unpaired=[];
 for(const clip of clips){
  seen.add(clip.id);
  // A take can exist before its audio metadata or lane is ready. Keep the last known pairing so
  // this partial read cannot erase the clip in FL, and the next complete read can still sync it.
  if(!Number.isSafeInteger(clip.channel)||clip.channel<0||!Number.isSafeInteger(clip.track)||clip.track<1||!Number.isFinite(clip.startMs)||!Number.isFinite(clip.durationSec)||clip.durationSec<=0){
   const previous=tracked?.get(clip.id);
   if(previous)next.set(clip.id,previous);
   continue;
  }
  const lengthTicks=clip.durationSec*1000/tick,offsetTicks=Math.max(0,Number(clip.offsetSec)||0)*1000/tick,current={track:clip.track,s:Math.round(clip.startMs/tick),l:Math.round(lengthTicks),ss:round2(offsetTicks),m:clip.muted===true};
  let entry=tracked?.get(clip.id);
  if(!entry){
   const match=keys.find(([key,value])=>!claimed.has(key)&&value.a===clip.channel&&Number(key.split('/')[1])===current.track&&value.s===current.s);
   if(match){claimed.add(match[0]);next.set(clip.id,{key:match[0],channel:clip.channel,...current});}
   else unpaired.push({clip,current});
   continue;
  }
  const value=state?.[entry.key];
  if(!value||typeof value!=='object'||value.a!==clip.channel)continue; // FL removed or replaced it: forget the pairing
  const same=entry.track===current.track&&entry.s===current.s&&entry.l===current.l&&entry.ss===current.ss&&entry.m===current.m;
  if(same){
   // FL Studio moved or trimmed it (the room shows another place than the saved clip, which has not changed).
   if(Number(entry.key.split('/')[1])===current.track&&Number.isFinite(value.s)&&Number.isFinite(value.l)&&value.l>0&&(value.s!==current.s||value.l!==current.l||Math.abs((Number(value.ss)||0)-current.ss)>=1))adopt.push({id:clip.id,key:entry.key,startTick:value.s,lengthTicks:value.l,offsetTicks:Math.max(0,Number(value.ss)||0)});
   next.set(clip.id,entry);continue;
  }
  const shown=Number(entry.key.split('/')[1])===current.track&&value.s===current.s&&value.l===current.l&&Math.abs((Number(value.ss)||0)-current.ss)<1&&(value.m===true||value.m===1)===current.m;
  let key=entry.key;
  if(!shown){
   key=`pl/${current.track}/${entry.key.split('/')[2]}`;const written={...value,s:current.s,m:current.m};
   if(current.l!==entry.l||current.ss!==entry.ss){written.l=current.l;written.ss=current.ss;written.se=round2(offsetTicks+lengthTicks);}
   if(key!==entry.key)ops.push([entry.key,null]);ops.push([key,written]);
  }
  next.set(clip.id,{key,channel:clip.channel,...current});
 }
 // The only clip of a channel on a track that found no key, and the only key of that channel and track no clip took:
 // the same clip, which FL Studio has since moved. It is paired and FL's place adopted.
 for(const {clip,current} of unpaired){
  const sameSpot=item=>item.clip.channel===clip.channel&&item.current.track===current.track;if(unpaired.filter(sameSpot).length!==1)continue;
  const free=keys.filter(([key,value])=>!claimed.has(key)&&value.a===clip.channel&&Number(key.split('/')[1])===current.track);if(free.length!==1)continue;
  const [key,value]=free[0];claimed.add(key);next.set(clip.id,{key,channel:clip.channel,...current});
  if(Number.isFinite(value.s)&&value.l>0)adopt.push({id:clip.id,key,startTick:value.s,lengthTicks:value.l,offsetTicks:Math.max(0,Number(value.ss)||0)});
 }
 for(const [id,entry] of tracked||[]){if(seen.has(id))continue;const value=state?.[entry.key];if(value&&typeof value==='object'&&value.a===entry.channel)ops.push([entry.key,null]);}
 return {ops,tracked:next,adopt};
}

/** Every audio clip on FL's Playlist as the room has it: `[{key, track, id, channel, start, length, muted, name}]`
 * (ticks; `track` 1-based), in Playlist order. The name is the channel's (`ch/<a>/name`). */
export function flRoomAudioClips(state){
 const clips=[];
 for(const [key,value]of Object.entries(state||{})){
  const m=/^pl\/(\d+)\/([^/]+)$/.exec(key);if(!m||!record(value)||!int(value.a)||value.a<0)continue;
  const track=Number(m[1]),start=Number(value.s),length=Number(value.l);if(track<1||track>500||!(start>=0)||!(length>0))continue;
  const named=state[`ch/${value.a}/name`];
  clips.push({key,track,id:m[2],channel:value.a,start,length,muted:value.m===1||value.m===true,name:typeof named==='string'&&named.trim()?named.trim():`Audio ${value.a+1}`});
 }
 return clips.sort((a,b)=>a.track-b.track||a.start-b.start||a.id.localeCompare(b.id));
}

// The confirmed split is the only evidence that a new clip must be
// created. Never infer a new native clip merely from an unmatched lane.
export function flSliceOps(state,key,{before,left,childId},child,bpm){
 const match=/^pl\/(\d+)\/[^/]+$/.exec(key),old=state[key];
 if(!match||!int(old?.a)||!(bpm>0)||!/^[a-zA-Z0-9_-]{1,62}$/.test(childId))throw fail('Unavailable FL split source.');
 const unit=flRoomPpq(state)*bpm/60,start=Math.round(before.start_ms*unit/1000);
 const length=Math.round(before.duration_sec*unit),cut=Math.round(left.duration_sec*unit);
 const offset=Math.round(before.audio_offset_sec*unit*100)/100;
 if(cut<1||cut>=length||old.s!==start||Math.abs((old.ss??0)-offset)>=1||
    Math.abs(old.l-length)>1&&Math.abs(old.l-cut)>1)throw fail('The FL source changed during the split.');
 const ref=child.dawRef,childKey=ref?.daw==='fl'&&ref.key!==key?ref.key:`pl/${match[1]}/s-${childId}`;
 if(typeof childKey!=='string'||!childKey.startsWith(`pl/${match[1]}/`)||childKey===key)throw fail('Invalid FL split target.');
 const end=offset+cut,second={...old,s:start+cut,l:length-cut,ss:end,se:offset+length,m:child.clipMuted??old.m??false};
 if(state[childKey]!=null&&(state[childKey].a!==old.a||state[childKey].s!==second.s))throw fail('FL split target is occupied.');
 return [[key,{...old,l:cut,ss:offset,se:end}],[childKey,second]];
}

/** Paired audio clips. Freestyle pairs a Studio audio clip with FL's clip and says so on the clip card:
 * `dawRef = {daw: "fl", key: "pl/<T>/<id>", clipId, track: T, channel}`. FL Studio moves a clip to another Playlist
 * track by nulling `pl/<T>/<id>` and setting `pl/<T'>/<id>` with the same id, so the clip is on the track whose key
 * the room holds. Returns `[{id, key, track}]` for every clip whose `dawRef.key` the room no longer holds while exactly
 * one audio key with the same id (and channel) is on another track: the clip's new key and 1-based Playlist track.
 * A clip whose id the room does not hold at all, or holds twice, is left where its card says. */
export function flPairedClipMoves(state,clips){
 const audio=value=>record(value)&&int(value.a)&&value.a>=0,byId=new Map(),moves=[];
 for(const [key,value]of Object.entries(state||{})){const m=/^pl\/(\d+)\/([^/]+)$/.exec(key);if(!m||!audio(value))continue;const row=Number(m[1]);if(row<1||row>500)continue;if(!byId.has(m[2]))byId.set(m[2],[]);byId.get(m[2]).push({key,track:row,channel:value.a});}
 for(const clip of Array.isArray(clips)?clips:[]){
  const ref=clip?.dawRef;
  if(!ref&&typeof clip?.id==='string'){
   // Restore the split child from its durable ID after a Studio refresh.
   const entries=byId.get('s-'+clip.id);
   if(entries?.length===1)moves.push({id:clip.id,...entries[0],split:true});
   continue;
  }
  if(!record(ref)||ref.daw!=='fl'||typeof ref.key!=='string'||typeof clip.id!=='string')continue;
  const m=/^pl\/(\d+)\/([^/]+)$/.exec(ref.key);if(!m||audio(state?.[ref.key]))continue;
  const found=(byId.get(m[2])||[]).filter(entry=>!int(ref.channel)||entry.channel===ref.channel);
  if(found.length===1)moves.push({id:clip.id,key:found[0].key,track:found[0].track});
 }
 return moves;
}
/** Ops that move the audio clip at `key` to another Playlist track, as FL Studio does it: one batch that nulls the old
 * key and sets `pl/<playlistTrack>/<same id>` to the same value (every field of the room's value is kept, unknown
 * ones too) with the new start. `startTick` omitted keeps the start. The same track is a plain move. */
export function flAudioClipTrackOps(state,key,{playlistTrack,startTick}={}){
 const m=/^pl\/(\d+)\/([^/]+)$/.exec(typeof key==='string'?key:''),value=m?state?.[key]:null;
 if(!m||!record(value)||!int(value.a)||value.a<0)throw fail('FL Studio no longer has this audio clip where the project says. Try again in a moment.','fl_room_clip_missing');
 if(!int(playlistTrack)||playlistTrack<1||playlistTrack>500)throw fail('Choose a Playlist track for the audio clip.');
 if(startTick!==undefined&&!(finite(startTick)&&startTick>=0))throw fail('Choose where the audio clip starts.');
 const next={...value,...(startTick===undefined?{}:{s:Math.round(startTick)})},target=`pl/${playlistTrack}/${m[2]}`;
 if(target===key)return[[key,next]];
 if(state[target]!=null)throw fail('FL Studio already has a clip with this id on that track.','fl_room_clip_conflict');
 return[[key,null],[target,next]];
}
