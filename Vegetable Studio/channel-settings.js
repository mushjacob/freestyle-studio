/** FL Channel settings window (Sampler tab): pure field mapping. No DOM, no I/O.
 * Every editable field here is one the engine already reads from the pattern
 * source (sampleRange, rootPitch, samplePlaybackMode, sampleReleaseTauSec) or
 * the channel PATCH already accepts (name, color, volume, outputLaneId).
 * Settings the engine does not play yet are in ENGINE_CONTROLS. */
import {flNoteName} from './fl-note-name.js';
import {clampRootPitch,ownNote,pitchOf} from './step-piano.js';
export {clampRootPitch,ownNote,pitchOf,playbackRate} from './step-piano.js';

export const NEEDS_ENGINE='Freestyle’s sampler does not play this setting yet';
export const MIN_RANGE_SEC=.01;
export const DEFAULT_RELEASE_SEC=.083;
export const MAX_RELEASE_SEC=2;
const finite=value=>typeof value==='number'&&Number.isFinite(value);
const round3=value=>Math.round(value*1000)/1000;
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));

/** The modes Mozart's normalizedSamplePlaybackMode / planPatternSampleClip know. */
export const SAMPLE_PLAYBACK_MODES=Object.freeze([
 {value:'one-shot',label:'One shot',hint:'Plays the whole sample; the note length never cuts it.'},
 {value:'hold',label:'Hold',hint:'Note off at the note end, then the release.'},
 {value:'gate',label:'Gate',hint:'Gated like Hold; needs a pitched note.'},
 {value:'classic',label:'Classic',hint:'Gated like Hold; needs a pitched note.'},
 {value:'loop',label:'Loop (note length)',hint:'The note length truncates the sample. The sample itself does not loop.'}
]);
/** Same normalisation as the engine: lower case; empty / oneshot / one_shot mean one-shot. */
export function normalizePlaybackMode(mode){
 const text=typeof mode==='string'?mode.toLowerCase():'';
 return !text||text==='oneshot'||text==='one_shot'?'one-shot':text;
}
export function playbackModeLabel(mode){const normal=normalizePlaybackMode(mode);return SAMPLE_PLAYBACK_MODES.find(item=>item.value===normal)?.label??normal;}
export const isKnownPlaybackMode=mode=>SAMPLE_PLAYBACK_MODES.some(item=>item.value===normalizePlaybackMode(mode));
/** Release is read for gated modes only. */
export const releaseApplies=mode=>!['one-shot','loop'].includes(normalizePlaybackMode(mode));

/** Root note: an integer MIDI note 0..127 (default 60); FL names 60 as C5. */
export function rootNoteName(pitch){return flNoteName(clampRootPitch(pitch));}

/** Release time (seconds), 0..2. */
export function clampRelease(value,fallback=DEFAULT_RELEASE_SEC){const n=Number(value);return Number.isFinite(n)?round3(clamp(n,0,MAX_RELEASE_SEC)):fallback;}
export function releaseOf(source){return finite(source?.sampleReleaseTauSec)?clampRelease(source.sampleReleaseTauSec):DEFAULT_RELEASE_SEC;}

/** The sample's full length in seconds: the stored peaks' length, else the source's. */
export function fullDuration(source,waveform){
 if(finite(waveform?.durationSec)&&waveform.durationSec>0)return waveform.durationSec;
 // A trimmed source reports the trimmed length: its full length is only in the waveform.
 return !source?.sampleRange&&finite(source?.durationSec)&&source.durationSec>0?source.durationSec:null;
}
/** Start/end markers (seconds) for a source; no sampleRange = the whole sample. */
export function markerRange(source,full){
 if(!finite(full)||full<=0)return null;
 const range=source?.sampleRange;
 if(range&&typeof range==='object'&&finite(range.offsetSec)&&finite(range.durationSec)&&range.durationSec>0){
  const start=clamp(range.offsetSec,0,full-MIN_RANGE_SEC),end=clamp(range.offsetSec+range.durationSec,start+MIN_RANGE_SEC,full);
  return{startSec:round3(start),endSec:round3(Math.min(end,full)),fullSec:full};
 }
 return{startSec:0,endSec:full,fullSec:full};
}
/** `sampleRange` field for a marker pair; null (clears it) when it covers the whole sample. */
export function sampleRangeField(range){
 if(!range)return null;
 const start=round3(range.startSec),end=round3(range.endSec);
 if(start<=0&&end>=round3(range.fullSec))return null;
 return{offsetSec:start,durationSec:round3(end-start)};
}
export const sameRange=(a,b)=>!!a&&!!b&&a.startSec===b.startSec&&a.endSec===b.endSec;

/** One saved edit per control. `value` is the control's value; null when it is not valid. */
export function fieldsFor(control,value,{full=null,source=null}={}){
 switch(control){
  case'name':{const text=typeof value==='string'?value.trim():'';return text&&text.length<=255?{name:text}:null;}
  case'color':return value===null?{color:null}:/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(String(value))?{color:String(value).toLowerCase()}:null;
  case'volume':return finite(value)&&value>=0&&value<=2?{volume:value}:null;
  case'outputLaneId':return value===null||(typeof value==='string'&&value&&value.length<=64)?{outputLaneId:value}:null;
  case'range':{const field=sampleRangeField(value);return value&&finite(value.fullSec)?{sampleRange:field}:null;}
  case'rootPitch':{const n=Number(value);return!Number.isInteger(n)||n<0||n>127?null:pitchOf(source)?tuneFields(source,{note:n}):{rootPitch:n};}
  case'pitch':return Number.isInteger(value)&&Math.abs(value)<=127?tuneFields(source,{pitch:value}):null;
  case'muted':return typeof value==='boolean'?{muted:value}:null;
  case'cutGroup':return value===null||Number.isInteger(value)&&value>0&&value<=64?{cutGroup:value}:null;
  case'samplePlaybackMode':return isKnownPlaybackMode(value)?{samplePlaybackMode:normalizePlaybackMode(value)}:null;
  case'sampleReleaseTauSec':{const n=Number(value);return Number.isFinite(n)&&n>=0&&n<=MAX_RELEASE_SEC?{sampleReleaseTauSec:round3(n)}:null;}
  default:return Object.hasOwn(ENGINE_CONTROLS,control)?samplerField(control,value):null;
 }
}
/** History step label per control (one undo step each). */
export const STEP_LABELS=Object.freeze({name:'Rename channel',color:'Change color',volume:'Channel volume',outputLaneId:'Route to mixer track',range:'Sample start/end',rootPitch:'Root note',pitch:'Channel pitch',samplePlaybackMode:'Sample playback mode',sampleReleaseTauSec:'Sample release',muted:'Channel on/off',cutGroup:'Cut group'});

/** Every value the window shows for one channel. */
export function settingsModel(channel,waveform=null){
 const source=channel?.cloudSource??null,full=fullDuration(source,waveform),mode=normalizePlaybackMode(source?.samplePlaybackMode);
 return{
  name:channel?.name??'',color:typeof source?.color==='string'?source.color:null,volume:finite(channel?.volume)?channel.volume:finite(source?.volume)?source.volume:1,muted:typeof channel?.mute==='boolean'?channel.mute:source?.muted===true,cutGroup:Number.isInteger(source?.cutGroup)&&source.cutGroup>0?source.cutGroup:null,pitch:pitchOf(source),
  outputLaneId:source?.outputLaneId??null,range:markerRange(source,full),full,
  rootPitch:ownNote(source),mode,modeKnown:isKnownPlaybackMode(source?.samplePlaybackMode),release:releaseOf(source),releaseEnabled:releaseApplies(mode)
 };
}

/** What the Sampler page edits.
 *
 * SAVED controls use channel fields the engine plays today. ENGINE controls are parts of one `sampler` object; each works as
 * soon as the host lists its name in `capabilities.channelSampler.fields` and is shown unavailable until then: a stored
 * value nobody plays would only look like a working knob. */
const pct=value=>`${Math.round(value*100)}%`,time=value=>value>0?`${value<1?`${Math.round(value*1000)} ms`:`${value.toFixed(2)} s`}`:'none',cents=value=>`${value>0?'+':''}${Math.round(value)} cents`;
export const ENGINE_CONTROLS=Object.freeze({
 pan:{label:'Panning',min:-1,max:1,rest:0,step:.01,text:value=>Math.abs(value)<.005?'Centered':`${Math.round(Math.abs(value)*100)}% ${value<0?'left':'right'}`},
 startOffset:{label:'Start offset',min:0,max:1,rest:0,step:.001,text:pct},
 'loop.start':{label:'Loop start',min:0,max:1,rest:0,step:.001,text:pct},'loop.end':{label:'Loop end',min:0,max:1,rest:1,step:.001,flip:true,text:pct},
 'loop.enabled':{label:'Use loop points',flag:true},'loop.pingPong':{label:'Ping pong loop',flag:true},
 declick:{label:'Declicking mode',rest:'out',options:[['none','None'],['out','Out only (no bleeding)'],['in_out','In and out']]},
 'stretch.pitchCents':{label:'Pitch',min:-1200,max:1200,rest:0,step:1,text:cents},
 'stretch.multiplier':{label:'Time multiplier',min:.25,max:4,rest:1,step:.01,log:true,text:value=>`${Math.round(value*100)}%`},
 'stretch.timeSec':{label:'Time',min:0,max:60,rest:0,step:.01,text:time},
 'stretch.mode':{label:'Stretching mode',rest:'resample',options:[['resample','Resample'],['stretch','Stretch']]},
 removeDc:{label:'Remove DC offset',flag:true},normalize:{label:'Normalize',flag:true},reverse:{label:'Reverse',flag:true},reversePolarity:{label:'Reverse polarity',flag:true},fadeStereo:{label:'Fade stereo',flag:true},swapStereo:{label:'Swap stereo',flag:true},
 fadeIn:{label:'Fade in',min:0,max:1,rest:0,step:.001,text:pct},fadeOut:{label:'Fade out',min:0,max:1,rest:0,step:.001,text:pct},crossfade:{label:'Crossfade',min:0,max:1,rest:0,step:.001,text:pct},trim:{label:'Trim threshold',min:0,max:1,rest:0,step:.001,text:pct},
 pitchCents:{label:'Pitch',min:-4800,max:4800,rest:0,step:1,text:cents},
 'envelope.delaySec':{label:'Volume delay',min:0,max:10,rest:0,step:.001,text:time},'envelope.attackSec':{label:'Volume attack',min:0,max:10,rest:0,step:.001,text:time},'envelope.holdSec':{label:'Volume hold',min:0,max:10,rest:0,step:.001,text:time},'envelope.decaySec':{label:'Volume decay',min:0,max:10,rest:0,step:.001,text:time},'envelope.sustain':{label:'Volume sustain',min:0,max:1,rest:1,step:.01,text:pct}
});
/** Names the running engine plays. */
export function samplerFieldsOf(capability){const fields=capability?.fields;return new Set(Array.isArray(fields)?fields.filter(name=>Object.hasOwn(ENGINE_CONTROLS,name)):[]);}
export function samplerValue(source,name){const control=ENGINE_CONTROLS[name],value=name.split('.').reduce((at,key)=>at?.[key],source?.sampler);if(control.flag)return value===true;if(control.options)return control.options.some(([key])=>key===value)?value:control.rest;return finite(value)?clamp(value,control.min,control.max):control.rest;}
/** The smallest PATCH for one engine control: only its own branch of `sampler`. */
export function samplerField(name,value){
 const control=ENGINE_CONTROLS[name];if(!control)return null;if(control.flag?typeof value!=='boolean':control.options?!control.options.some(([key])=>key===value):!finite(value)||value<control.min||value>control.max)return null;
 const stored=!control.flag&&!control.options?Math.round(value/control.step)*control.step:value;
 return{sampler:name.split('.').reduceRight((inner,key)=>({[key]:inner}),typeof stored==='number'?Number(stored.toFixed(4)):stored)};
}

/** Knob turn (0…1, both ends at the bottom) ↔ value. */
export function turnOf(control,value){const {min,max,log}=control;return log?Math.log(value/min)/Math.log(max/min):(value-min)/(max-min);}
export function valueAt(control,turn){const {min,max,log,step}=control,at=clamp(turn,0,1),raw=log?min*(max/min)**at:min+(max-min)*at;return clamp(Number((Math.round(raw/step)*step).toFixed(6)),min,max);}
/** Channel volume: 100% (0 dB) sits at 78% of the turn, the top is twice as loud. */
export const VOLUME_REST=.78125;
export const VOLUME={label:'Volume',min:0,max:2,rest:1,turn:value=>value<=1?value*VOLUME_REST:VOLUME_REST+(value-1)*(1-VOLUME_REST),at:turn=>round3(turn<=VOLUME_REST?turn/VOLUME_REST:1+(turn-VOLUME_REST)/(1-VOLUME_REST)),text:value=>`${Math.round(VOLUME.turn(value)*100)}% / ${value>0?`${(20*Math.log10(value)).toFixed(1)} dB`:'−∞ dB'}`};
/** Channel fields for a pitch and the note that plays the sample at its own speed. */
export function tuneFields(source,{pitch=pitchOf(source),note=ownNote(source)}={}){const root=clamp(note-pitch,0,127);return{rootPitch:root,sampler:{...source?.sampler,pitch:note-root}};}
const MIN_SPEED=.25,MAX_SPEED=4,speed=semitones=>clamp(2**(semitones/12),MIN_SPEED,MAX_SPEED);
/** The hits of one channel after its source changes from `before` to `after`, or null when they can stay as they are.
 * A step without a note plays at the sample's own speed whatever the root is; once the channel is tuned it gets the sample's own
 * note. A drawn note whose stored speed only repeats its note and the root loses that copy, so it follows the channel too;
 * a speed somebody chose is moved by the same amount. */
export function retunedEvents(events,channelId,before,after){
 if(!Array.isArray(events))return null;const root=clampRootPitch(before?.rootPitch),own=ownNote(before),next=ownNote(after),pitch=pitchOf(after),delta=pitch-pitchOf(before);let changed=false;
 const out=events.map(event=>{
  if(event?.type!=='sample'||String(event.sourceId)!==String(channelId))return event;
  const note=event.note??event.pitch,noted=finite(note),step=event.durationTick==null,put=value=>({...event,note:value,...event.pitch==null?{}:{pitch:value}});let next_=event;
  if(finite(event.playbackRate)){
   if(!noted||event.rootPitch!=null&&event.rootPitch!==root||Math.abs(event.playbackRate-speed(note-root))>1e-6)next_=delta?{...event,playbackRate:clamp(event.playbackRate*2**(delta/12),MIN_SPEED,MAX_SPEED)}:event;
   else{const{playbackRate,rootPitch,...rest}=event;next_=rest;}
  }else if(event.rootPitch!=null&&event.rootPitch!==root)next_=delta?{...event,rootPitch:clampRootPitch(event.rootPitch-delta)}:event;
  else if(!noted)next_=pitch?put(next):event;
  else if(step&&note===own&&next!==own)next_=put(next);
  if(next_!==event)changed=true;return next_;
 });
 return changed?out:null;
}
export const pitchText=semitones=>`${semitones>0?'+':''}${semitones} semitone${Math.abs(semitones)===1?'':'s'}`;
/** Sample start and length as knob turns: the length is the part of what is left after the start. */
export function rangeTurns(range){if(!range)return{start:0,length:1};const left=range.fullSec-range.startSec;return{start:range.startSec/range.fullSec,length:left>0?clamp((range.endSec-range.startSec)/left,0,1):1};}
export function rangeFromTurns({start,length},full){if(!finite(full)||full<=0)return null;const startSec=round3(clamp(start,0,1)*Math.max(0,full-MIN_RANGE_SEC)),endSec=clamp(startSec+clamp(length,0,1)*(full-startSec),startSec+Math.min(MIN_RANGE_SEC,full),full);return{startSec,endSec:round3(endSec),fullSec:full};}

/** Outline of part of the sample (0…1) from its stored peaks: `peak` is the loudest and `body` the average level of each column. */
export function wavePaths(peaks,{from=0,to=1,width=544,height=110,columns=1088}={}){
 if(!Array.isArray(peaks)||peaks.length<2||!(to>from))return null;const mid=height/2,fmt=value=>Math.round(value*100)/100,trace=size=>{let top='',bottom='';for(let x=0;x<columns;x++){const h=Math.max(.35,Math.min(1,size[x])*mid),at=fmt((x+.5)*width/columns);top+=`${x?'L':'M'}${at} ${fmt(mid-h)}`;bottom=`L${at} ${fmt(mid+h)}${bottom}`;}return`${top}${bottom}Z`;};
 const loud=[],mean=[];
 for(let x=0;x<columns;x++){const a=(from+(to-from)*x/columns)*peaks.length,b=(from+(to-from)*(x+1)/columns)*peaks.length,first=Math.min(peaks.length-1,Math.floor(a)),last=Math.max(first,Math.min(peaks.length-1,Math.ceil(b)-1));let top=0,sum=0;for(let i=first;i<=last;i++){const value=Number(peaks[i])||0;top=Math.max(top,value);sum+=value;}loud.push(top);mean.push(sum/(last-first+1)*.7);}
 return{peak:trace(loud),body:trace(mean)};
}
/** Seconds between the vertical grid lines: the smallest round step that leaves at most four parts. */
export function gridStep(span){return[.005,.01,.025,.05,.1,.25,.5,1,2.5,5,10,25,60].find(step=>span/step<=4)??120;}
/** "Basic 808 Clap" + ".wav" for the File line. */
export function sampleFile(source,name=''){const text=String(source?.filename||source?.name||name||'Sample'),match=/^(.*?)(\.[a-z0-9]{2,5})$/i.exec(text);if(match)return{name:match[1],ext:match[2]};const ext={'audio/wav':'.wav','audio/x-wav':'.wav','audio/mpeg':'.mp3','audio/mp3':'.mp3','audio/ogg':'.ogg','audio/flac':'.flac','audio/aiff':'.aif','audio/mp4':'.m4a'}[String(source?.mimeType||'').toLowerCase()]||'';return{name:text,ext};}

/** Channel fields laid over a saved source; `sampler` keeps the settings a change does not name. */
export function withFields(source,fields){const out={...source};for(const[key,value]of Object.entries(fields||{}))out[key]=value&&typeof value==='object'&&!Array.isArray(value)&&key!=='sampleRange'?withFields(source?.[key],value):value;return out;}
/** A point on a knob's edge: turn 0 and 1 are at the bottom, .5 is at the top. */
export function knobPoint(turn,radius){const angle=turn*2*Math.PI;return[-Math.sin(angle)*radius,Math.cos(angle)*radius];}
export function knobArc(from,to,radius){
 const a=Math.min(from,to),b=Math.max(from,to),fmt=value=>Math.round(value*1000)/1000;if(b-a<.002)return'';const arc=(m,n)=>`A${radius} ${radius} 0 ${n-m>.5?1:0} 1 ${knobPoint(n,radius).map(fmt).join(' ')}`,start=`M${knobPoint(a,radius).map(fmt).join(' ')}`;
 return b-a>.998?`${start}${arc(a,a+.5)}${arc(a+.5,a+.9999)}Z`:start+arc(a,b);
}
