/** FL-style live recording clip: from the press on Record a clip sits on the take's track at its start; it grows with the
 *  playhead and a live waveform, stays in place while Freestyle saves the take, and hands its waveform to the saved clip,
 *  which shows it until its stored waveform has arrived. Display only: levels come from Freestyle's recorder (or the
 *  uplink's own WebRTC statistics), never from decoding or processing audio in the browser. */
export const LIVE_RATE=1000;               // virtual "frames" per second of the live peak block
export const LEVELS_PER_SECOND=40;

/** Put one level (0..1) at its time in the take. A late frame fills what it skipped, so the wave has no holes. */
export function pushLevel(levels,level,elapsedMs){
 const value=Number.isFinite(level)?Math.max(0,Math.min(1,level)):0,index=Math.max(0,Math.floor(elapsedMs/1000*LEVELS_PER_SECOND));
 while(levels.length<index)levels.push(levels.length?levels[levels.length-1]:value);
 if(levels.length===index)levels.push(value);else if(value>levels[index])levels[index]=value;return value;
}
export function livePeaks(levels,elapsedMs){
 const count=Math.max(1,levels.length),min=new Array(count),max=new Array(count),rms=new Array(count);
 for(let index=0;index<count;index++){const value=levels[index]??0;max[index]=value;min[index]=-value;rms[index]=value*.4;}
 return{sampleRate:LIVE_RATE,frameCount:Math.max(count,Math.round(elapsedMs)),bucketCount:count,channels:[{min,max,rms}]};
}
/** Clip geometry in beats for a take that started at `startSec` and has run `elapsedMs`. */
export function liveClipGeometry({startSec,elapsedMs,bpm}){
 const beatsPerSecond=(Number(bpm)>0?Number(bpm):120)/60;
 return{start:Math.max(0,Number(startSec)||0)*beatsPerSecond,length:Math.max(.05,elapsedMs/1000*beatsPerSecond)};
}
/** Read the microphone level from a sender peer's statistics (null when unavailable). */
export async function uplinkLevel(peer){
 if(!peer||typeof peer.getStats!=='function')return null;
 try{for(const report of (await peer.getStats()).values())if(report.type==='media-source'&&report.kind==='audio'&&Number.isFinite(report.audioLevel))return report.audioLevel;}catch{}
 return null;
}

export class LiveRecordingClip{
 /** getLaneGrid(laneId, startBeat): the track's row, or the row a track not known yet will get. getSongSec(): the drawn
  *  playhead in seconds while the song runs, else null. onGrow(clip, element): once per drawn frame. */
 constructor({pyramid,painter,getLaneGrid,getPeer,getLevel=null,getBpm,getLaneId=()=>null,getSongSec=()=>null,onGrow=null,audioWaveMarkup,now=()=>performance.now(),raf=fn=>requestAnimationFrame(fn),caf=id=>cancelAnimationFrame(id),document:doc=globalThis.document}={}){
  if(!pyramid||!painter||typeof getLaneGrid!=='function')throw new TypeError('LiveRecordingClip needs pyramid, painter and getLaneGrid.');
  Object.assign(this,{pyramid,painter,getLaneGrid,getPeer,getLevel,getBpm,getLaneId,getSongSec,onGrow,audioWaveMarkup,now,raf,caf,doc});this.take=null;
 }
 get active(){return !!this.take;}
 /** Record was pressed: the clip is there at once and waits for run(). */
 start({laneId=null,startSec=0,name='Recording'}={}){
  this.remove();
  const take={id:`live:${Date.now()}-${this.count=(this.count||0)+1}`,laneId,startSec:Math.max(0,Number(startSec)||0),name,startedAt:null,elapsed:0,levels:[],frozen:false,element:null,frame:null,asking:false};this.take=take;
  const tick=()=>{if(this.take!==take)return;this.grow(take);this.paint();take.frame=this.raf(tick);};take.frame=this.raf(tick);this.paint();return take.id;
 }
 /** The take records from now on, at the start Freestyle gave it. */
 run({laneId=null,startSec}={}){
  const take=this.take;if(!take||take.startedAt!==null||take.frozen)return false;
  if(laneId)take.laneId=laneId;if(Number.isFinite(Number(startSec))&&startSec!==null&&startSec!==undefined)take.startSec=Math.max(0,Number(startSec));take.startedAt=this.now();this.paint();return true;
 }
 grow(take){
  const lane=this.getLaneId?.();if(lane&&!take.frozen)take.laneId=lane;
  if(take.startedAt===null||take.frozen)return;
  // The right edge is the playhead. The take's own time stands in for a clock that is late, stopped or somewhere else.
  const wall=Math.max(0,this.now()-take.startedAt),song=Number(this.getSongSec?.()??NaN),bySong=(song-take.startSec)*1000;
  take.elapsed=Math.max(take.elapsed,Number.isFinite(bySong)&&bySong>=0&&bySong<=wall+750&&bySong>=wall-1500?bySong:wall);
  if(typeof this.getLevel==='function')pushLevel(take.levels,this.getLevel()??take.levels.at(-1)??0,take.elapsed);
  else if(!take.asking){take.asking=true;uplinkLevel(this.getPeer?.()).then(level=>{take.asking=false;if(this.take===take&&!take.frozen)pushLevel(take.levels,level??0,take.elapsed);});}
 }
 elapsedMs(){return this.take?.elapsed??0;}
 clip(){const take=this.take;if(!take)return null;return{id:take.id,liveWaveformId:take.id,name:take.name,volume:1,offset:0,offsetKnown:true,...liveClipGeometry({startSec:take.startSec,elapsedMs:take.elapsed,bpm:this.getBpm?.()})};}
 /** Draw (or re-attach after a playlist re-render) the growing clip. */
 paint(){
  const take=this.take;if(!take)return false;const clip=this.clip(),grid=this.getLaneGrid(take.laneId,clip.start);if(!grid)return false;
  if(!take.element||!take.element.isConnected||take.element.parentElement!==grid){
   const element=take.element||this.doc.createElement('div');
   if(!take.element){element.className='clip audio-clip recording-clip';element.dataset.liveRecording=take.id;element.setAttribute('aria-label','Recording in progress');element.innerHTML=`<div class="clip-title"><span class="recording-dot" aria-hidden="true"></span><span class="recording-name"></span></div>${this.audioWaveMarkup?this.audioWaveMarkup():'<canvas class="audio-wave-canvas"></canvas>'}`;element.querySelector('.recording-name').textContent=take.name;element.querySelector('.audio-clip-label')?.remove();}
   grid.append(element);take.element=element;
  }
  const style=take.element.style,left=`calc(${clip.start/4} * var(--bar))`,width=`calc(${clip.length/4} * var(--bar))`;
  if(style.left!==left)style.left=left;if(style.width!==width)style.width=width;
  if(take.levels.length){this.pyramid.setLive(take.id,livePeaks(take.levels,take.elapsed));this.painter.paint(take.element,clip);}
  this.onGrow?.(clip,take.element);return true;
 }
 /** Stop was pressed: the clip keeps its shape until the saved one is there. */
 freeze(){const take=this.take;if(!take||take.frozen)return;this.grow(take);take.frozen=true;take.element?.classList.add('recording-clip-saving');this.paint();}
 /** Freestyle put the take on its track: exact start and length from now on. */
 place({startSec,durationSec}={}){
  const take=this.take;if(!take||!(Number(durationSec)>0))return false;
  if(Number.isFinite(Number(startSec))&&Number(startSec)>=0)take.startSec=Number(startSec);take.elapsed=Number(durationSec)*1000;take.frozen=true;this.paint();return true;
 }
 /** The saved clip is in the project: it shows this waveform until its stored one has arrived. */
 handOver(clipId){
  const take=this.take;if(!take)return false;
  if(clipId&&take.levels.length&&!this.pyramid.clips?.get?.(clipId)?.overview)this.pyramid.setLive(clipId,livePeaks(take.levels,take.elapsed),{until:'stored'});
  this.remove();return true;
 }
 remove(){
  const take=this.take;if(!take)return;this.take=null;
  if(take.frame!=null)this.caf(take.frame);take.element?.remove();
  try{this.pyramid.clearLive?.(take.id);this.pyramid.sync?.([...this.pyramid.clips.keys()].filter(id=>id!==take.id));}catch{}
 }
}
