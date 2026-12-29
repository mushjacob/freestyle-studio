/** Channel settings window: what each control reads and writes. No DOM, no I/O.
 * Every editable field here is one the engine already reads from the pattern
 * source (sampleRange, rootPitch, samplePlaybackMode, sampleReleaseTauSec) or
 * the channel PATCH already accepts (name, color, volume, outputLaneId).
 * Settings the engine does not play yet are in ENGINE_CONTROLS. */
import {flNoteName} from './fl-note-name.js';
import {ARP_CHORDS,ARP_SCALES} from './arp-chords.js';
import {FL_STRETCH_MODES,flStretchBeatsText} from './fl-time-stretch.js';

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
/** Menu entries for the playback modes; `run` gets the chosen one. */
export const playbackModeItems=(mode,run)=>SAMPLE_PLAYBACK_MODES.map(item=>({label:item.label,title:item.hint,checked:item.value===normalizePlaybackMode(mode),run:()=>run(item.value)}));
/** Release is read for gated modes only. */
export const releaseApplies=mode=>!['one-shot','loop'].includes(normalizePlaybackMode(mode));

/** Root note: an integer MIDI note 0..127 (default 60); FL names 60 as C5. */
export function clampRootPitch(value,fallback=60){const n=Number(value??NaN);return Number.isFinite(n)?clamp(Math.round(n),0,127):fallback;}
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
  case'rootPitch':{const n=Number(value);return Number.isInteger(n)&&n>=0&&n<=127?{rootPitch:n}:null;}
  case'muted':return typeof value==='boolean'?{muted:value}:null;
  case'cutGroup':return value===null||Number.isInteger(value)&&value>0&&value<=64?{cutGroup:value}:null;
  case'samplePlaybackMode':return isKnownPlaybackMode(value)?{samplePlaybackMode:normalizePlaybackMode(value)}:null;
  case'sampleReleaseTauSec':{const n=Number(value);return Number.isFinite(n)&&n>=0&&n<=MAX_RELEASE_SEC?{sampleReleaseTauSec:round3(n)}:null;}
  default:return Object.hasOwn(ENGINE_CONTROLS,control)?samplerField(control,value):null;
 }
}
/** History step label per control (one undo step each). */
export const STEP_LABELS=Object.freeze({name:'Rename channel',color:'Change color',volume:'Channel volume',outputLaneId:'Route to mixer track',range:'Sample start/end',rootPitch:'Root note',samplePlaybackMode:'Sample playback mode',sampleReleaseTauSec:'Sample release',muted:'Channel on/off',cutGroup:'Cut group'});

/** Every value the window shows for one channel. */
export function settingsModel(channel,waveform=null){
 const source=channel?.cloudSource??null,full=fullDuration(source,waveform),mode=normalizePlaybackMode(source?.samplePlaybackMode);
 return{
  name:channel?.name??'',color:typeof source?.color==='string'?source.color:null,volume:finite(channel?.volume)?channel.volume:finite(source?.volume)?source.volume:1,muted:typeof channel?.mute==='boolean'?channel.mute:source?.muted===true,cutGroup:Number.isInteger(source?.cutGroup)&&source.cutGroup>0?source.cutGroup:null,pitch:samplerValue(source,'pitch'),
  outputLaneId:source?.outputLaneId??null,range:markerRange(source,full),full,
  rootPitch:clampRootPitch(source?.rootPitch),mode,modeKnown:isKnownPlaybackMode(source?.samplePlaybackMode),release:releaseOf(source),releaseEnabled:releaseApplies(mode)
 };
}

/** What the Sampler page edits.
 *
 * SAVED controls use channel fields the engine plays today. ENGINE controls are parts of one `sampler` object; each works as
 * soon as the host lists its name in `capabilities.channelSampler.fields` and is shown unavailable until then: a stored
 * value nobody plays would only look like a working knob. */
const pct=value=>`${Math.round(value*100)}%`,time=value=>value>0?`${value<1?`${Math.round(value*1000)} ms`:`${value.toFixed(2)} s`}`:'none',cents=value=>`${value>0?'+':''}${Math.round(value)} cents`;
const beatText=value=>`${Number(value.toFixed(3))} beat${value===1?'':'s'}`;
const flag=(label,rest=false)=>({label,flag:true,rest}),part=(label,rest=0,step=.001)=>({label,min:0,max:1,rest,step,text:pct}),signed=(label,span=1)=>({label,min:-span,max:span,rest:0,step:.01,text:value=>`${value>0?'+':''}${Math.round(value*100)}%`}),depth=label=>({label,min:0,max:4,rest:0,step:.01,text:pct});
// Times grow exponentially with the turn, as measured in the original: `grow` is how much faster the end of the turn moves
// than its start. `at`: where the knob rests, as a turn.
const grown=(at,grow)=>(grow**at-1)/(grow-1),secs=(label,{min=0,at=0}={})=>({label,min,max:64,rest:Number((min+(64-min)*grown(at,1000)).toFixed(3)),step:.001,grow:1000,seconds:true,text:time});
const beats=(label,rest,{min=0,max=1,grow=0,text=beatText}={})=>({label,min,max,rest,step:.001,grow,beats:true,text}),count=(label,min,max,rest,none='')=>({label,min,max,rest,step:1,integer:true,text:value=>none&&value===min?none:String(value)});
const panning={label:'Panning',min:-1,max:1,rest:0,step:.01,text:value=>Math.abs(value)<.005?'Centered':`${Math.round(Math.abs(value)*100)}% ${value<0?'left':'right'}`};
const under=(path,controls,owner='')=>Object.fromEntries(Object.entries(controls).map(([name,control])=>[`${path}.${name}`,owner?{...control,owner}:control]));
/** What an envelope or LFO can move. Panning has an LFO only. */
export const MOD_TARGETS=Object.freeze([['pan','Panning'],['volume','Volume'],['modX','Mod X'],['modY','Mod Y'],['pitch','Pitch']]);
// A new envelope or LFO starts where the original's knobs do; its files keep times as 1/65536 of a turn and levels as 1/128.
const amount=(target,label)=>target==='pitch'?{...signed(label),text:value=>cents(value*2400)}:signed(label);
const envelope=(target,label)=>under(`env.${target}`,{enabled:flag('Envelope'),delaySec:secs('Delay'),attackSec:secs('Attack',{at:20000/65536}),holdSec:secs('Hold',{at:20000/65536}),decaySec:secs('Decay',{at:30000/65536}),sustain:part('Sustain',.39,.01),releaseSec:secs('Release',{at:20000/65536}),
 attackTension:signed('Attack tension'),decayTension:signed('Decay tension'),releaseTension:{...signed('Release tension'),rest:target==='volume'?-.79:0},tempoSync:flag('Tempo'),...target==='volume'?{}:{amount:amount(target,'Envelope amount')}},label);
const lfo=(target,label)=>under(`lfo.${target}`,{shape:{label:'LFO shape',rest:'sine',options:[['sine','Sine'],['triangle','Triangle'],['square','Square']]},delaySec:secs('LFO delay'),attackSec:secs('LFO attack',{at:20000/65536}),amount:amount(target,'LFO amount'),
 periodSec:secs('LFO speed',{min:.01,at:32950/65536}),tempoSync:flag('Tempo'),global:flag('Global')},label);
const tracking=(source,label,mid)=>under(`track.${source}`,{pan:signed(`${label} to panning`),modX:signed(`${label} to Mod X`),modY:signed(`${label} to Mod Y`),mid});
export const ENGINE_CONTROLS=Object.freeze({
 pan:panning,pitch:{label:'Channel pitch',min:-48,max:48,rest:0,step:.01,text:value=>pitchText(value)},
 startOffset:part('Start offset'),'loop.start':part('Loop start'),'loop.end':part('Loop end',1),'loop.enabled':flag('Use loop points'),'loop.pingPong':flag('Ping pong loop'),
 declick:{label:'Declicking mode',rest:'out',options:[['out','Out only (no bleeding)'],['transient','Transient (no bleeding)'],['transient_bleed','Transient (bleeding)'],['generic_bleed','Generic (bleeding)'],['smooth_bleed','Smooth (bleeding)'],['crossfade_bleed','Crossfade (bleeding)'],['none','No declicking']]},
 'stretch.pitchCents':{label:'Pitch',min:-1200,max:1200,rest:0,step:1,text:cents},
 'stretch.multiplier':{label:'Time multiplier',min:.25,max:4,rest:1,step:.001,log:true,centered:true,text:value=>`${Math.round(value*100)}%`},
 'stretch.timeBeats':{label:'Time',min:0,max:192,rest:0,step:1/192,text:value=>value>0?flStretchBeatsText(Number(value.toFixed(2))):'(none)'},
 'stretch.mode':{label:'Stretching mode',rest:'resample',options:FL_STRETCH_MODES.map(({id,label})=>[id,label.replace(/^E/,'e').replace('pro','Pro')]),
  menu:[{heading:'Realtime'},'resample','stretch','stretch_pro',{heading:'Offline'},'e3_generic','e3_mono',{heading:'Special'},'slice_stretch','slice_map',null,'auto',{heading:'Legacy'},'e2_generic','e2_transient','e2_mono','e2_speech']},
 removeDc:flag('Remove DC offset'),normalize:flag('Normalize'),reverse:flag('Reverse'),reversePolarity:flag('Reverse polarity'),fadeStereo:flag('Fade stereo'),swapStereo:flag('Swap stereo'),
 fadeIn:depth('Fade in'),fadeOut:depth('Fade out'),crossfade:part('Crossfade'),trim:part('Trim threshold'),
 ...under('fx',{boost:part('Boost',0,.01),clip:flag('Clip'),eq:signed('EQ'),ringMix:part('Ring modulation mix',0,.01),ringFreq:part('Ring modulation frequency',0,.01),cut:part('Filter cutoff',1,.01),res:part('Filter resonance',0,.01),reverb:part('Reverb',0,.01),reverbType:{label:'Reverb type',rest:'a',options:[['a','A'],['b','B']]},stereoDelay:signed('Stereo delay'),pogo:signed('Pogo')}),
 ...Object.assign({},...MOD_TARGETS.filter(([target])=>target!=='pan').map(([target,label])=>envelope(target,label)),...MOD_TARGETS.map(([target,label])=>lfo(target,label))),
 'filter.type':{label:'Filter type',rest:'fast_lp',options:[['fast_lp','Fast LP'],['lp','LP'],['bp','BP'],['hp','HP'],['bs','BS'],['lpx2','LPx2'],['svf_lp','SVF LP'],['svf_lpx2','SVF LPx2']]},'filter.modX':part('Filter Mod X (cutoff)',1),'filter.modY':part('Filter Mod Y (resonance)'),
 ...under('levels',{pan:panning,volume:{label:'Volume',min:0,max:2,rest:1,step:.01,centered:true,text:pct},modX:signed('Mod X'),modY:signed('Mod Y')}),
 ...under('poly',{max:count('Maximum polyphony',0,64,0,'---'),mono:flag('Mono'),porta:flag('Porta'),slideBeats:beats('Slide time',.038,{max:2,grow:211})}),
 ...under('time',{gateBeats:beats('Gate',1,{min:1/32,grow:25.2,text:value=>value>=1?'off':beatText(value)}),shift:{...part('Shift'),grow:27.2},swing:part('Swing',1,.01),fullPorta:flag('Full porta',true)}),
 ...tracking('velocity','Velocity',part('Velocity middle',.78,.01)),...tracking('key','Key',{label:'Middle key',min:0,max:127,rest:60,step:1,text:value=>rootNoteName(value)}),
 cut:count('Cut',0,64,0,'---'),cutBy:count('Cut by',0,64,0,'---'),
 ...under('arp',{direction:{label:'Arpeggiator',rest:'off',options:[['off','Off'],['up','Up'],['down','Down'],['up_down','Up-down'],['up_down_twice','Up-down, ends twice'],['random','Random']]},timeBeats:beats('Arpeggiator time',.25,{min:1/32,grow:25.2}),gate:part('Arpeggiator gate',1,.01),range:count('Range in octaves',1,8,1),repeat:count('Repeat',1,8,1,'---'),slide:flag('Slide'),chord:{label:'Chord',rest:'auto_sustain',options:[['none','(none)'],['auto','Auto'],['auto_sustain','Auto (sustain)'],...[...ARP_CHORDS,...ARP_SCALES].filter(Boolean).map(([key,label])=>[key,label])],
  menu:[{heading:'Automatic'},'auto','auto_sustain','none',{heading:'Chords'},...ARP_CHORDS.map(row=>row&&row[0]),{heading:'Scales'},...ARP_SCALES.map(row=>row[0])]}}),
 ...under('echo',{feed:{label:'Echo feedback',min:0,max:2,rest:0,step:.01,text:value=>value?pct(value):'off'},pan:signed('Echo panning',2),modX:signed('Echo Mod X'),modY:signed('Echo Mod Y'),pitchCents:{label:'Echo pitch',min:-1200,max:1200,rest:0,step:1,text:cents},timeBeats:beats('Echo time',.75,{max:2}),count:count('Echoes',1,10,4),pingPong:flag('Ping pong'),fat:flag('Fat mode')}),
 ...under('key',{fineCents:{label:'Fine tune',min:-100,max:100,rest:0,step:1,text:cents},mainPitch:flag('Enable main pitch',true),addToKey:flag('Add to key'),low:count('Lowest key',0,127,0),high:count('Highest key',0,127,127)})
});
/** Names the running engine plays. */
export function samplerFieldsOf(capability){const fields=capability?.fields;return new Set(Array.isArray(fields)?fields.filter(name=>Object.hasOwn(ENGINE_CONTROLS,name)):[]);}
export function samplerValue(source,name){const control=ENGINE_CONTROLS[name],value=name.split('.').reduce((at,key)=>at?.[key],source?.sampler);if(control.flag)return typeof value==='boolean'?value:control.rest;if(control.options)return control.options.some(([key])=>key===value)?value:control.rest;return finite(value)?clamp(value,control.min,control.max):control.rest;}
/** Menu entries the engine plays: `options` in the capability names them per control; without it every entry of a listed control works. */
export function playableOptions(capability,name){const own=capability?.options?.[name];return new Set(Array.isArray(own)?own:ENGINE_CONTROLS[name]?.options?.map(([key])=>key));}
/** The smallest PATCH for one engine control: only its own branch of `sampler`. */
export function samplerField(name,value){
 const control=ENGINE_CONTROLS[name];if(!control)return null;if(control.flag?typeof value!=='boolean':control.options?!control.options.some(([key])=>key===value):!finite(value)||value<control.min||value>control.max)return null;
 const stored=!control.flag&&!control.options?Math.round(value/control.step)*control.step:value;
 return{sampler:name.split('.').reduceRight((inner,key)=>({[key]:inner}),typeof stored==='number'?Number(stored.toFixed(4)):stored)};
}

/** Knob turn (0…1, both ends at the bottom) ↔ value. */
export function turnOf(control,value){const {min,max,log,grow,curve=1}=control,part=(value-min)/(max-min);return log?Math.log(value/min)/Math.log(max/min):grow?Math.log(1+part*(grow-1))/Math.log(grow):part**(1/curve);}
export function valueAt(control,turn){const {min,max,log,step,grow,curve=1}=control,at=clamp(turn,0,1),raw=log?min*(max/min)**at:min+(max-min)*(grow?grown(at,grow):at**curve);return clamp(Number((Math.round(raw/step)*step).toFixed(6)),min,max);}
/** Channel volume, on the original's curve: 0 dB at 78% of the turn, +5.2 dB at the top. */
export const VOLUME_REST=.78125;
const LOUD=(11**VOLUME_REST-1)/10;
export const VOLUME={label:'Volume',min:0,max:2,rest:1,turn:value=>Math.min(1,Math.log(1+10*LOUD*value)/Math.log(11)),at:turn=>round3((11**turn-1)/10/LOUD),text:value=>`${Math.round(VOLUME.turn(value)*100)}% / ${value>0?`${(20*Math.log10(value)).toFixed(1)} dB`:'−∞ dB'}`};
export const pitchText=semitones=>`${semitones>0?'+':''}${Number(semitones.toFixed(2))} semitone${Math.abs(semitones)===1?'':'s'}`;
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
const CURVE=24;
/** Level at `part` of a rise whose tension is −1…1: below 0 it starts slowly, above 0 it starts fast. A fall is the same curve
 * read backwards. Measured in the original. */
export function tensionLevel(part,tension){const bend=Math.log(1+.1*(6335**Math.abs(tension)-1));if(bend<.001)return part;const k=tension<0?bend:-bend;return(Math.exp(k*part)-1)/(Math.exp(k)-1);}
/** An envelope drawn in a box: its line and its points. Each time takes `unit` pixels per full turn of its knob; the decay
 * is the time from full level to silence, so it is drawn only as far as the sustain level. */
export function envelopePath(value,{width,height},fixed=0){
 const top=2,floor=height-2,left=2,turn=name=>turnOf(ENGINE_CONTROLS['env.volume.delaySec'],clamp(value(name),0,64)),sustain=value('sustain'),parts=[turn('delaySec'),turn('attackSec'),turn('holdSec'),turn('decaySec')*(1-sustain),turn('releaseSec')];
 const unit=fixed||Math.min(width*.33,(width-left-4)/Math.max(.01,parts.reduce((sum,part)=>sum+part,0)));
 // The original draws the whole curve between two points, also for a decay that stops at the sustain level.
 const bend=(a,b,tension)=>{if(!tension)return`L${b[0].toFixed(1)} ${b[1].toFixed(1)}`;const falls=b[1]>a[1];let line='';for(let step=1;step<=CURVE;step++){const at=step/CURVE,level=falls?1-tensionLevel(1-at,tension):tensionLevel(at,tension);line+=`L${(a[0]+(b[0]-a[0])*at).toFixed(1)} ${(a[1]+(b[1]-a[1])*level).toFixed(1)}`;}return line;};
 let x=left;const at=index=>x+=parts[index]*unit,delay=[at(0),floor],attack=[at(1),top],hold=[at(2),top],decay=[at(3),floor-(floor-top)*sustain],release=[at(4),floor];
 return{unit,points:{delay,attack,hold,decay,release},line:`M${left} ${floor}L${delay[0].toFixed(1)} ${floor}${bend(delay,attack,value('attackTension'))}L${hold[0].toFixed(1)} ${top}${bend(hold,decay,value('decayTension'))}${bend(decay,release,value('releaseTension'))}`};
}
/** An LFO as the original draws it, by knob turns and not by time: still during the delay, growing during the attack. */
export function lfoPath({shape,delaySec,attackSec,amount,periodSec},{width,height}){
 const turn=(name,value)=>turnOf(ENGINE_CONTROLS[`lfo.volume.${name}`],value),delay=turn('delaySec',delaySec)*width/2,attack=turn('attackSec',attackSec)*width/2,period=8+64*turn('periodSec',periodSec);
 const mid=height/2,wave=at=>shape==='square'?at%1<.5?1:-1:shape==='triangle'?1-4*Math.abs((at+.25)%1-.5):Math.sin(at*2*Math.PI);let line='';
 for(let x=0;x<=width;x+=.5){const at=x-delay,level=at<=0?0:amount*(attack>0?Math.min(1,at/attack):1);line+=`${x?'L':'M'}${x} ${(mid-(level?wave(at/period)*level*(mid-2):0)).toFixed(1)}`;}return line;
}
/** Seconds between the vertical grid lines: the smallest round step that leaves at most four parts. */
export function gridStep(span){return[.005,.01,.025,.05,.1,.25,.5,1,2.5,5,10,25,60].find(step=>span/step<=4)??120;}
/** "Basic 808 Clap" + ".wav" for the File line. */
export function sampleFile(source,name=''){const text=String(source?.filename||source?.name||name||'Sample'),match=/^(.*?)(\.[a-z0-9]{2,5})$/i.exec(text);if(match)return{name:match[1],ext:match[2]};const ext={'audio/wav':'.wav','audio/x-wav':'.wav','audio/mpeg':'.mp3','audio/mp3':'.mp3','audio/ogg':'.ogg','audio/flac':'.flac','audio/aiff':'.aif','audio/mp4':'.m4a'}[String(source?.mimeType||'').toLowerCase()]||'';return{name:text,ext};}

/** Channel fields laid over a saved source; `sampler` keeps the settings a change does not name. */
export function withFields(source,fields){const out={...source};for(const[key,value]of Object.entries(fields||{}))out[key]=value&&typeof value==='object'&&!Array.isArray(value)&&key!=='sampleRange'?withFields(source?.[key],value):value;return out;}
/** One change as flat names for the live message, {'sampler.env.volume.attackSec':.2}, and what is saved under those names. */
export function liveFields(fields,path=''){const out={};for(const[key,value]of Object.entries(fields||{})){const name=path?`${path}.${key}`:key;if(value&&typeof value==='object'&&!Array.isArray(value)&&key!=='sampleRange')Object.assign(out,liveFields(value,name));else out[name]=value;}return out;}
/** What is saved under those names, to go back to after a cancelled or refused change. */
export function savedFields(channel,names){const source=channel?.cloudSource,own={volume:channel?.volume,muted:channel?.mute===true};return Object.fromEntries(names.map(name=>[name,name in own?own[name]:name.startsWith('sampler.')?samplerValue(source,name.slice(8)):source?.[name]??null]));}
/** Changes that are heard; a name, a colour or a mixer track is only saved. */
export const heardFields=fields=>Object.fromEntries(Object.entries(liveFields(fields)).filter(([name])=>!['name','color','outputLaneId'].includes(name)));
/** A changed envelope, LFO, arpeggio or echo is saved with all its settings, so nobody has to know what an unsaved one means. */
export function completeSampler(sampler,changed,plays){
 let out=sampler;const branch=name=>/^(env|lfo)\./.test(name)?name.split('.').slice(0,2).join('.'):/^(arp|echo)\./.test(name)?name.split('.')[0]:null,touched=new Set(Object.keys(liveFields(changed)).map(branch).filter(Boolean));
 if(touched.size)for(const name of plays)if(touched.has(branch(name))&&name.split('.').reduce((at,key)=>at?.[key],out)===undefined)out=withFields(out,samplerField(name,ENGINE_CONTROLS[name].rest).sampler);
 return out;
}
/** Note lengths for the "Set" menu, in beats. With the tempo switch on, stored times are seconds at 120 BPM. */
/** The Time knob's own menu: the sample lasts that many beats. `project` is its present length at the present tempo. */
export function stretchTimeSteps({bpm,partSec,beatsPerBar=4}={}){
 const project=bpm>0&&partSec>0?clamp(Math.round(partSec*bpm/60*192)/192,1/192,192):null;
 return[['(none)',0],['Project tempo',project],null,['1 beat',1],['2 beats',2],...[1,2,3,4].map(bars=>[`${bars} bar${bars>1?'s':''}`,bars*beatsPerBar])];
}
export const BEAT_STEPS=Object.freeze([[1/16,'1/64 note'],[1/8,'1/32 note'],[1/4,'1/16 note (step)'],[1/2,'1/8 note'],[1,'1/4 note (beat)'],[2,'1/2 note'],[4,'Bar']]);
export const beatSeconds=beat=>beat*.5;
export const secondsText=(value,synced)=>synced?beatText(value*2):time(value);
/** A point on a knob's edge: turn 0 and 1 are at the bottom, .5 is at the top. */
export function knobPoint(turn,radius){const angle=turn*2*Math.PI;return[-Math.sin(angle)*radius,Math.cos(angle)*radius];}
export function knobArc(from,to,radius){
 const a=Math.min(from,to),b=Math.max(from,to),fmt=value=>Math.round(value*1000)/1000;if(b-a<.002)return'';const arc=(m,n)=>`A${radius} ${radius} 0 ${n-m>.5?1:0} 1 ${knobPoint(n,radius).map(fmt).join(' ')}`,start=`M${knobPoint(a,radius).map(fmt).join(' ')}`;
 return b-a>.998?`${start}${arc(a,a+.5)}${arc(a+.5,a+.9999)}Z`:start+arc(a,b);
}
