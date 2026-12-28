/** Trashlab MIDI editor: what the editor shows and where a new note goes (pure; no DOM, no writes).
 *
 * The editor belongs to a TRACK, not to a loose pattern: it shows the track's region on the song timeline and
 * always writes to that track's own instrument. A track without a region shows an empty grid (a "draft"); the
 * first note creates the region around itself.
 */
const EPS=1e-6;
const finite=value=>typeof value==='number'&&Number.isFinite(value);

/** The playable channel of an instrument lane (the lane itself, not a pattern's own source row). */
export function laneInstrument(channels,laneId){
 if(!laneId)return null;
 return (channels||[]).find(channel=>!channel.patternSource&&channel.laneId===laneId&&(channel.type==='instrument'||!!channel.instrumentType))||null;
}

/** The channel whose notes the editor edits. A row the user picked in this pattern stays; otherwise the source on the
 * region's own lane, any source of the pattern, then the lane's instrument (a region that has no notes yet). */
export function pianoChannel({channels,pattern,laneId,selectedId}){
 const ids=Object.keys(pattern?.cloudSources||{}),sources=(channels||[]).filter(channel=>ids.includes(channel.id));
 return sources.find(channel=>channel.id===selectedId)||sources.find(channel=>laneId&&channel.laneId===laneId)||sources[0]||laneInstrument(channels,laneId);
}

/** Beats between the song start and the pattern's own beat 0 (a region trimmed at its start begins later in its pattern). */
export function regionOrigin(clip,bpm=120){const offset=Math.max(0,Number(clip?.cloudRaw?.offsetMs??clip?.cloudRaw?.offset_ms)||0)*bpm/60000;return (Number(clip?.start)||0)-offset;}

const covers=(clip,beat)=>beat>=clip.start-EPS&&beat<clip.start+clip.length-EPS;
/** The region of `clips` to show: the one under `beat`, else the closest. */
export function nearestRegion(clips,beat=0){
 let best=null,distance=Infinity;
 for(const clip of clips||[]){if(covers(clip,beat))return clip;const gap=beat<clip.start?clip.start-beat:beat-(clip.start+clip.length);if(gap<distance){best=clip;distance=gap;}}
 return best;
}

/**
 * What the editor shows.
 * focus: {row} (a track was selected), {patternId} (a pattern was opened) or null.
 * Returns {state,row,laneId,clip,pattern,channel}; state is
 *  'region'  a region of the track (clip + pattern)          'draft'  an instrument track without a region
 *  'pattern' a pattern that is not placed on the timeline    'audio'  a track that has no instrument
 *  'none'    nothing to edit
 */
export function resolvePiano({laneIds=[],clips=[],channels=[],patterns=[],focus=null,selectedClipId=null,clipId=null,selectedChannelId=null,beat=0}={}){
 const regions=clips.filter(clip=>clip.patternId&&patterns.some(pattern=>pattern.id===clip.patternId)),byId=id=>id?regions.find(clip=>clip.id===id)||null:null;
 const finish=(state,row,clip,pattern)=>{const laneId=Number.isInteger(row)?laneIds[row]||null:null;return{state,row:Number.isInteger(row)?row:null,laneId,clip:clip||null,pattern:pattern||null,channel:state==='audio'||state==='none'?null:pianoChannel({channels,pattern,laneId,selectedId:selectedChannelId})};};
 const region=clip=>finish('region',clip.track,clip,patterns.find(pattern=>pattern.id===clip.patternId));
 if(focus?.patternId){
  const pattern=patterns.find(item=>item.id===focus.patternId&&item.id!=='empty'),placed=regions.filter(clip=>clip.patternId===focus.patternId);
  if(pattern){const clip=placed.find(item=>item.id===selectedClipId)||placed.find(item=>item.id===clipId)||placed.find(item=>item.track===focus.row)||nearestRegion(placed,beat);return clip?region(clip):finish('pattern',null,null,pattern);}
 }
 let row=Number.isInteger(focus?.row)&&laneIds[focus.row]?focus.row:null;
 const selected=byId(selectedClipId);
 if(row===null)row=selected?selected.track:laneIds.findIndex((id,index)=>laneInstrument(channels,id)||regions.some(clip=>clip.track===index));
 if(row===null||row<0)return finish(laneIds.length?'audio':'none',laneIds.length?0:null);
 if(selected?.track===row)return region(selected);
 const own=regions.filter(clip=>clip.track===row),kept=byId(clipId),clip=kept?.track===row?kept:nearestRegion(own,beat);
 if(clip)return region(clip);
 return laneInstrument(channels,laneIds[row])?finish('draft',row):finish('audio',row);
}

/** Editing grid (beats) at a zoom: the finest musical step that is still at least ~24 px wide, as the drawn grid lines. */
export function pianoGridBeats(pxPerBar,{minPx=24,beatsPerBar=4}={}){
 const beat=(finite(pxPerBar)&&pxPerBar>0?pxPerBar:1)/beatsPerBar;let step=beatsPerBar;
 for(const next of [2,1,.5,.25,.125,.0625]){if(next*beat<minPx)break;step=next;}
 return step;
}
/** The grid cell a click falls into (never the next one). grid 0: exactly where it was clicked. */
export function cellStart(beat,grid){const at=Math.max(0,Number(beat)||0);return grid>0?Math.floor(at/grid+EPS)*grid:at;}
/** Length of a note drawn from `start` with the pointer at `beat`: whole cells, at least one. */
export function drawnLength(start,beat,grid,minimum=1/96){const raw=beat-start;return grid>0?Math.max(grid,Math.ceil(raw/grid-EPS)*grid):Math.max(minimum,raw);}

/** The region that holds these song-timeline notes: it starts on their bar and is whole bars long. Notes are rebased to it. */
export function regionForNotes(notes,{beatsPerBar=4}={}){
 const list=(notes||[]).filter(note=>finite(note?.start)&&finite(note?.duration)&&note.duration>0);if(!list.length)return null;
 const start=Math.floor(Math.min(...list.map(note=>note.start))/beatsPerBar+EPS)*beatsPerBar,end=Math.max(...list.map(note=>note.start+note.duration)),bars=Math.max(1,Math.ceil((end-start)/beatsPerBar-EPS));
 return{start,bars,length:bars*beatsPerBar,notes:list.map(note=>({...note,start:note.start-start}))};
}

/** What changed in a draft while its region was being created: null when the created notes are still right. */
export function draftDifference(sent,current,start){
 const rebased=(current||[]).map(note=>({...note,start:note.start-start})),before=new Map((sent||[]).map(note=>[note.id,note])),same=(a,b)=>a.pitch===b.pitch&&Math.abs(a.start-b.start)<EPS&&Math.abs(a.duration-b.duration)<EPS&&Math.abs((a.velocity??.8)-(b.velocity??.8))<EPS;
 const inside=rebased.filter(note=>note.start>-EPS),before0=rebased.filter(note=>note.start<=-EPS).map(note=>({...note,start:note.start+start}));
 if(!before0.length&&inside.length===before.size&&inside.every(note=>before.has(note.id)&&same(before.get(note.id),note)))return null;
 return{notes:inside.map(note=>({...note,start:Math.max(0,note.start)})),earlier:before0};
}

/** Velocities of the selection as the panel shows them (0–127); null with no selection. */
export function selectionVelocity(notes){const list=(notes||[]).map(note=>Math.round((finite(note.velocity)?note.velocity:.8)*127));return list.length?Math.round(list.reduce((a,b)=>a+b,0)/list.length):null;}
/** Randomize: every note gets its own velocity around the present one (± a quarter of the range). */
export function randomizeVelocity(notes,random=Math.random){return (notes||[]).map(note=>{const midi=Math.round((finite(note.velocity)?note.velocity:.8)*127),next=Math.max(1,Math.min(127,midi+Math.round((random()*2-1)*32)));return{...note,velocity:next/127};});}
/** Shift the whole selection so its average velocity is `midi`; relative differences stay until a note hits the end. */
export function setSelectionVelocity(notes,midi){const now=selectionVelocity(notes);if(now===null)return[];const delta=Math.round(midi)-now;return notes.map(note=>({...note,velocity:Math.max(1,Math.min(127,Math.round((finite(note.velocity)?note.velocity:.8)*127)+delta))/127}));}

/** Ruler of the editor: bar numbers, "1.2" beat labels while they fit, a tick on every grid cell. */
export function pianoRulerMarkup(bars,pxPerBar,{beatsPerBar=4}={}){
 const grid=pianoGridBeats(pxPerBar,{beatsPerBar}),beatPx=pxPerBar/beatsPerBar;let every=1;while(every*pxPerBar<45)every*=2;
 return Array.from({length:bars},(_,bar)=>{let sub='';for(let at=grid;at<beatsPerBar-EPS;at+=grid){const beat=Math.abs(at-Math.round(at))<EPS,label=beat&&beatPx>=35?`${bar+1}.${Math.round(at)+1}`:'';sub+=`<span class="ruler-sub${label?'':' ruler-sub-tick'}" style="left:${at/beatsPerBar*100}%">${label}</span>`;}
  return`<div class="ruler-bar">${bar%every?'':bar+1}${sub}</div>`;}).join('');
}
