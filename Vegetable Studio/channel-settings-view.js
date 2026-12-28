/** Channel settings window for sample channels: Sampler, Envelope and Miscellaneous pages.
 *
 * DOM and wiring only: values and fields come from channel-settings.js. A control shows its new value at once. Its change is
 * laid over the saved channel (`pending`) and sent through the injected `update(channel, fields, label)`, one Undo step per
 * gesture, one request at a time; the newest value of a control replaces an unsent older one. `sync()` repaints from the
 * project, so edits made elsewhere (rack, menu, undo, another editor) show up here. */
import {ENGINE_CONTROLS,NEEDS_ENGINE,MAX_RELEASE_SEC,SAMPLE_PLAYBACK_MODES,STEP_LABELS,VOLUME,fieldsFor,gridStep,knobArc,knobPoint,pitchOf,pitchText,playbackModeLabel,rangeFromTurns,rangeTurns,releaseApplies,rootNoteName,sampleFile,samplerFieldsOf,samplerValue,settingsModel,turnOf,valueAt,wavePaths,withFields} from './channel-settings.js';

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const box=(x,y,w,h)=>`left:${x}px;top:${y}px;width:${w}px;height:${h}px`;
const WAVE={width:544,height:110},FULL_TURN_PX=190,NUMBER_STEP_PX=9,MAX_PITCH_RANGE=48,ENVELOPE={width:520,height:120};

// ---------------------------------------------------------------- pieces
const ICONS={
 wave:'<path d="M0 13l4.500-.8L7.500 8.500l2.500 3.500L13 1.500l3 10.500 2.500-3.500 3 3.700L26 13l-4.500.8-3 3.700L16 14l-3 10.500L10 14l-2.500 3.500-3-3.700z" fill="currentColor"/>',
 envelope:'<g fill="none" stroke="currentColor" stroke-width="1.700"><path d="M5.600 19.300L8.900 7M10.700 6.700C12.500 14 16 18.700 19.800 20.800"/><circle cx="9.400" cy="4.400" r="2.500"/><circle cx="5" cy="21.800" r="2.500"/><circle cx="22.100" cy="22.100" r="2.500"/></g>',
 wrench:'<path d="M21.500 7.300l-3.700 3.200-3-2.700 3.300-3.700c-3.200-1-6.700 1.200-6.600 4.900 0 .9.200 1.500.5 2.100L4.300 18.400c-1 1-1.100 2.500-.2 3.400s2.500.9 3.500-.1l7.300-7.900c3.700 1.500 7.700-1.900 6.600-6.500z" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linejoin="round"/>',
 wrenchSolid:'<path d="M21.500 7.300l-3.700 3.200-3-2.700 3.300-3.700c-3.200-1-6.700 1.200-6.600 4.900 0 .9.200 1.500.5 2.100L4.300 18.400c-1 1-1.100 2.500-.2 3.400s2.500.9 3.500-.1l7.300-7.900c3.700 1.500 7.700-1.900 6.600-6.500z" fill="currentColor"/>',
 plug:'<path d="M9 3h8v3h2v8l-3 4v5h-6v-5l-3-4V6h2zM11 6v7M15 6v7" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linejoin="round"/>',
 folder:'<path d="M3.500 6.500h7l2 3h10v12h-19z" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linejoin="round"/>',
 tree:'<path d="M5 2.500h6l1.700 2.500H21v9H5zM13 14v10M13 18.500h5M13 23.500h5" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linejoin="round"/>',
 cross:'<path d="M6 6l14 14M20 6L6 20" stroke="currentColor" stroke-width="2.200" stroke-linecap="round"/>',
 loop:'<g fill="none" stroke="currentColor" stroke-width="2.600"><path d="M8 5.500h7a6 6 0 0 1 6 6v3M18 20.500h-7a6 6 0 0 1-6-6v-3"/></g><path d="M17 13h8l-4 5zM1 13h8L5 8z" fill="currentColor"/>',
 bracket:'<g fill="none" stroke="currentColor" stroke-width="1.700"><path d="M6 7h14M6 7v14h14V7"/><circle cx="6" cy="6" r="2.200"/><circle cx="20" cy="6" r="2.200"/></g>'
};
const icon=(name,size=16)=>`<svg class="sw-icon" width="${size}" height="${size}" viewBox="0 0 26 26" aria-hidden="true">${ICONS[name]}</svg>`;
const caption=(text,x,y,dim=false)=>`<span class="sw-cap${dim?' dim':''}" style="left:${x}px;top:${y}px">${esc(text)}</span>`;
const text=(value,x,y,extra='')=>`<span class="sw-text ${extra}" style="left:${x}px;top:${y}px">${esc(value)}</span>`;
const panel=(x,y,w,h,title,tab=0,offset=0)=>`<section class="sw-panel" style="${box(x,y,w,h)}">${title?`<h3 style="width:${tab}px;padding-left:${offset||3}px">${esc(title)}</h3>`:''}</section>`;
const knob=(name,x,y,size,tint,cap,capY,capX=x)=>`<button type="button" class="sw-knob ${tint}" role="slider" data-knob="${name}" aria-orientation="vertical" style="${box(x-size/2,y-size/2,size,size)}"><svg viewBox="-16 -16 32 32" aria-hidden="true"><circle class="sw-groove" r="15"/><circle class="sw-body" r="12.600"/><path class="sw-ring"/><circle class="sw-dot" r="1.050"/></svg></button>${caption(cap,capX,capY)}`;
const led=(name,label,x,y,tint='grey')=>`<button type="button" class="sw-led ${tint}" role="switch" data-led="${name}" aria-label="${esc(label)}" style="left:${x-8}px;top:${y-8}px"><i></i><span>${esc(label)}</span></button>`;
const fixedLed=(label,x,y,{on=false,dim=false,why=''})=>`<span class="sw-led fixed red${on?' on':''}${dim?' dim':''}" title="${esc(why)}" style="left:${x-8}px;top:${y-8}px"><i></i><span>${esc(label)}</span></span>`;
const select=(name,label,x,y,w)=>`<button type="button" class="sw-select" data-select="${name}" aria-haspopup="menu" aria-label="${esc(label)}" style="${box(x,y,w,22)}"><span></span><i></i></button>`;
const number=(name,label,style)=>`<button type="button" class="sw-number" role="spinbutton" data-number="${name}" aria-label="${esc(label)}" style="${style}"><span></span><i>›<br>‹</i></button>`;

const FIXED='Freestyle chooses this for every sample';
const samplerPage=()=>`<div class="sw-page" data-page="smp">
 ${panel(12,78,268,35)}${text('File',20,95,'strong')}<span class="sw-file" style="left:45px;top:95px"></span>
 <button type="button" class="sw-button" data-action="load" aria-label="Load a sample from your computer" title="Load a sample from your computer" style="${box(204,84,31,22)}">${icon('folder')}</button><button type="button" class="sw-button" data-action="project" aria-label="Choose a sample of this project" title="Choose a sample of this project" style="${box(236,84,18,22)}">${icon('tree')}</button><button type="button" class="sw-button" data-action="whole" aria-label="Clear the sample settings" title="Clear the sample settings: whole sample, original pitch" style="${box(255,84,18,22)}">${icon('cross',14)}</button>
 ${panel(12,120,268,111,'Content',46)}${fixedLed('Keep on disk',25,157,{why:FIXED})}${fixedLed('Resample',25,177,{on:true,why:FIXED})}${fixedLed('Load regions',153,157,{on:true,dim:true,why:FIXED})}${fixedLed('Load slice markers',153,177,{dim:true,why:FIXED})}
 ${text('Declicking mode',21,208,'strong')}${select('declick','Declicking mode',123,197,147)}
 ${panel(288,78,268,76,'Time stretching',83)}${knob('stretch.pitchCents',312,120,32,'amber','Pitch',142)}${knob('stretch.multiplier',356,120,32,'amber','Mul',142)}${knob('stretch.timeSec',392,120,32,'amber','Time',142)}${text('Mode',415,111,'strong')}${select('stretch.mode','Stretching mode',455,100,94)}
 ${panel(288,162,268,156,'Precomputed effects',157,49)}<span class="sw-pre on" style="${box(288,162,23,19)}">${icon('wrenchSolid',15)}</span><span class="sw-pre" style="${box(311,162,23,19)}">${icon('plug',14)}</span>
 ${led('removeDc','Remove DC offset',301,198)}${led('normalize','Normalize',301,220)}${led('reverse','Reverse',301,242)}${led('reversePolarity','Reverse polarity',430,198)}${led('fadeStereo','Fade stereo',430,220)}${led('swapStereo','Swap stereo',430,242)}
 ${knob('smpStart',312,283,32,'amber','Smp start',306)}${knob('length',354,283,32,'amber','Length',306)}${knob('fadeIn',408,283,32,'amber','In',306)}${knob('fadeOut',447,283,32,'amber','Out',306)}${knob('crossfade',494,283,32,'amber','Crossfade',306)}${knob('trim',533,283,32,'amber','Trim',306)}
 ${panel(12,239,268,79,'Playback',50)}${knob('startOffset',45,284,32,'amber','Start offset',307)}${knob('loop.start',98,284,32,'amber','Start',307)}${knob('loop.end',140,284,32,'amber','End',307)}<span class="sw-loop" style="left:114px;top:302px">${icon('loop',10)}</span>${led('loop.enabled','Use loop points',185,273)}${led('loop.pingPong','Ping pong loop',185,293)}
 <div class="sw-wave" role="button" tabindex="0" aria-label="Play the sample" title="Click to play. Scroll to zoom, or drop an audio file here." style="${box(12,326,WAVE.width,WAVE.height)}"><svg viewBox="0 0 ${WAVE.width} ${WAVE.height}" preserveAspectRatio="none" aria-hidden="true"><g class="sw-grid"></g><path class="sw-peak"/><path class="sw-mean"/></svg><b>Sampler</b><em></em><span>32${icon('bracket',13)}</span></div>
 <div class="sw-strip" style="${box(12,437,WAVE.width,16)}"><button type="button" data-scroll="-1" aria-label="Scroll left">‹</button><div><svg viewBox="0 0 ${WAVE.width} 16" preserveAspectRatio="none" aria-hidden="true"><path/></svg><i></i></div><button type="button" data-scroll="1" aria-label="Scroll right">›</button></div>
</div>`;
const envelopePage=()=>`<div class="sw-page" data-page="env" hidden>
 ${panel(12,78,544,238,'Volume envelope',90)}${led('envelope','Follow the note length',150,89,'green')}
 <svg class="sw-envelope" viewBox="0 0 ${ENVELOPE.width} ${ENVELOPE.height}" style="${box(24,112,ENVELOPE.width,ENVELOPE.height)}" aria-hidden="true"><path class="fill"/><path class="line"/><g></g></svg>
 ${[['envelope.delaySec','Delay'],['envelope.attackSec','Att'],['envelope.holdSec','Hold'],['envelope.decaySec','Dec'],['envelope.sustain','Sus'],['release','Rel']].map(([name,label],index)=>knob(name,70+index*84,262,32,'amber',label,286)).join('')}
 <p class="sw-note" style="left:24px;top:328px;width:520px">Off: the whole sample plays each time. On: it stops when the note ends, then fades out over REL. Step buttons have no note length, so their hits always play whole; draw them in the Piano roll to use the envelope.</p>
</div>`;
const miscPage=()=>`<div class="sw-page" data-page="misc" hidden>
 ${panel(12,78,268,76,'Channel',50)}${text('Name',22,121,'strong')}<input class="sw-name" type="text" maxlength="255" spellcheck="false" aria-label="Channel name" style="${box(62,110,150,22)}"><input class="sw-color" type="color" aria-label="Channel color" title="Channel color" style="${box(222,110,46,22)}">
 ${panel(288,78,268,76,'Cut group',56)}${number('cutGroup','Cut group',box(300,108,40,24))}${text('The same number cuts each other off',350,120)}
 ${panel(12,162,544,56,'Playback',50)}${text('Notes play the sample as',22,198,'strong')}${select('mode','Playback mode',160,187,150)}
 ${panel(12,226,544,112,'Root note',56)}${text('',88,237,'sw-root')}<svg class="sw-keys" viewBox="0 0 520 62" role="slider" tabindex="0" aria-label="Root note" aria-valuemin="0" aria-valuemax="127" style="${box(24,262,520,62)}"></svg>
</div>`;
/** 128 notes as piano keys across 520 px. */
const KEYS=(()=>{const whites=[0,2,4,5,7,9,11],rows=[];let at=0;for(let pitch=0;pitch<128;pitch++)if(whites.includes(pitch%12)){rows.push({pitch,x:at,black:false});at++;}const width=520/at;for(const row of rows)Object.assign(row,{x:row.x*width,width});for(let pitch=0;pitch<128;pitch++)if(!whites.includes(pitch%12)){const left=rows.find(row=>row.pitch===pitch-1);rows.push({pitch,x:left.x+width*.68,width:width*.64,black:true});}return rows;})();

export class ChannelSettingsView{
 /** deps: openWindow(title,html)->dialog, getChannel(id), getProjectId(), waveforms{get} (fine peaks), roughWaveform(projectId,fileId)->peaks|null,
  *  lanes()->[{id,name}], update(channel,fields,label)->Promise<bool>, editable(channel)->bool, mixerNumber(channel)->string, menu(event,items),
  *  channelMenu(event,id), audition(channel), samples(channel)->[{name,...}], useSample(channel,sample), uploadSample(channel,file)->Promise,
  *  capability()->{fields}, raise(dialog), hint(text) */
 constructor(deps){this.deps=deps;this.dialog=null;this.channelId=null;this.waveform=null;this.gesture=null;this.tab='smp';this.token=0;this.pending=new Map();this.sending=null;this.ranges=new Map();this.zoom={from:0,to:1};}
 get isOpen(){return!!this.dialog?.isConnected&&this.dialog.open;}
 open(channelId){
  const channel=this.deps.getChannel(channelId);if(!channel||channel.type!=='sample')return false;
  if(this.isOpen&&this.channelId===channelId){this.deps.raise?.(this.dialog);return true;}
  const last=this.isOpen?{left:this.dialog.style.left,top:this.dialog.style.top}:this.place;this.close();
  this.channelId=channelId;this.tab='smp';this.zoom={from:0,to:1};
  const html=`<div class="sampler-window"><svg class="sw-defs" width="0" height="0" aria-hidden="true"><linearGradient id="sw-knob-face" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#474f56"/><stop offset=".5" stop-color="#3b4248"/><stop offset="1" stop-color="#2b3035"/></linearGradient></svg>
   <div class="sw-tabs" role="tablist">${[['smp','wave','Sampler'],['env','envelope','Envelope'],['misc','wrench','Miscellaneous']].map(([key,name,label])=>`<button type="button" role="tab" data-tab="${key}" aria-label="${label}" title="${label}">${icon(name,26)}</button>`).join('')}</div>
   ${led('on','On',349,44,'green lone')}${caption('On',349,64)}${knob('pan',383,43,28,'cyan','Pan',64)}${knob('volume',415,43,28,'green','Vol',64)}
   ${number('range','Pitch range in semitones',box(453,32,43,23))}${knob('pitch',453,43,28,'red','Pitch',64)}${caption('Range',480,64,true)}${number('track','Mixer track',box(515,32,40,23))}${caption('Track',535,64)}
   ${samplerPage()}${envelopePage()}${miscPage()}<input class="sw-upload" type="file" accept="audio/*,.wav,.mp3,.aif,.aiff,.flac,.ogg,.m4a" hidden><p class="sw-status" role="status"></p></div>`;
  const dialog=this.dialog=this.deps.openWindow('Channel settings',html);dialog.classList.add('channel-settings-window');
  // Its own sheet, outside the skin the other dialogs share.
  const sheet=dialog.querySelector('.dialog-content');sheet.className='sw-sheet';sheet.tabIndex=-1;sheet.focus({preventScroll:true});
  if(last)Object.assign(dialog.style,last);
  const header=dialog.querySelector('header'),close=header.querySelector('button');for(const node of [...header.childNodes])if(node!==close)node.remove();
  close.innerHTML=icon('cross',14);close.insertAdjacentHTML('beforebegin','<button type="button" class="sw-arrow" aria-label="Channel menu" title="Channel menu"></button><strong></strong><small></small><button type="button" class="sw-fold" aria-label="Collapse" title="Collapse">–</button>');
  dialog.addEventListener('close',()=>{if(this.dialog===dialog)this.teardown();});
  const channelPeaks=this.deps.roughWaveform?.(this.deps.getProjectId(),channel.audioFileId);this.waveform=channelPeaks&&!channelPeaks.unavailable?channelPeaks:null;this.waveFile=channel.audioFileId;
  this.bind();this.load();this.paint();return true;
 }
 close(){const dialog=this.dialog;this.teardown();if(dialog?.open)dialog.close();}
 teardown(){if(this.dialog)this.place={left:this.dialog.style.left,top:this.dialog.style.top};this.gesture=null;this.dialog=null;this.channelId=null;this.token++;}
 $(selector){return this.dialog?.querySelector(selector)??null;}
 $$(selector){return[...this.dialog?.querySelectorAll(selector)??[]];}

 // -------------------------------------------------------------- values
 /** The channel as it will be once every change of this window is saved. */
 channel(){
  const saved=this.channelId==null?null:this.deps.getChannel(this.channelId);if(!saved)return null;
  const own=[this.sending,...this.pending.values(),this.gesture].filter(change=>change?.fields&&change.channelId===this.channelId);if(!own.length)return saved;
  const source=own.reduce((at,change)=>withFields(at,change.fields),saved.cloudSource??{}),fields=Object.assign({},...own.map(change=>change.fields));
  return{...saved,cloudSource:source,cloudRaw:source,...'name'in fields?{name:fields.name}:{},...'volume'in fields?{volume:fields.volume}:{},...'muted'in fields?{mute:fields.muted}:{},...'outputLaneId'in fields?{laneId:fields.outputLaneId}:{}};
 }
 model(){const channel=this.channel();return channel?settingsModel(channel,this.waveform?.unavailable?null:this.waveform):null;}
 editable(){const channel=this.deps.getChannel(this.channelId);try{return!!channel&&this.deps.editable(channel)===true;}catch{return false;}}
 engine(){return samplerFieldsOf(this.deps.capability?.());}
 pitchRange(model=this.model()){return clamp(Math.max(this.ranges.get(this.channelId)??2,Math.abs(model?.pitch??0)),1,MAX_PITCH_RANGE);}
 /** One knob: where it stands, where its ring starts, what a turn means, and whether it can be used. */
 knob(name){
  const model=this.model(),editable=this.editable(),source=this.channel()?.cloudSource,engine=this.engine();if(!model)return null;
  if(name==='volume')return{turn:VOLUME.turn(model.volume),origin:0,rest:VOLUME.turn(1),label:'Channel volume',text:VOLUME.text(model.volume),ready:editable,change:turn=>['volume',VOLUME.at(turn)],step:.01};
  if(name==='pitch'){
   if(engine.has('pitchCents')){const cents=samplerValue(source,'pitchCents'),span=this.pitchRange(model)*100;return{turn:clamp(.5+cents/span/2,0,1),origin:.5,rest:.5,label:'Channel pitch',text:ENGINE_CONTROLS.pitchCents.text(cents),ready:editable,change:turn=>['pitchCents',Math.round((turn-.5)*2*span)],step:10/span/2};}
   const span=this.pitchRange(model);return{turn:.5+model.pitch/span/2,origin:.5,rest:.5,label:'Channel pitch',text:pitchText(model.pitch),ready:editable,change:turn=>['pitch',Math.round((turn-.5)*2*span)],step:1/span/2};
  }
  if(name==='smpStart'||name==='length'){
   const turns=rangeTurns(model.range),start=name==='smpStart';
   return{turn:start?turns.start:turns.length,origin:0,rest:start?0:1,label:start?'Sample start':'Sample length',text:model.range?`${(start?model.range.startSec:model.range.endSec-model.range.startSec).toFixed(3)} s`:'Reading the sample…',ready:editable&&!!model.range,change:turn=>['range',rangeFromTurns(start?{start:turn,length:turns.length}:{start:turns.start,length:turn},model.full)],step:.005};
  }
  if(name==='release')return{turn:model.release/MAX_RELEASE_SEC,origin:0,rest:0,label:'Release',text:`${model.release.toFixed(3)} s`,ready:editable&&releaseApplies(model.mode),why:releaseApplies(model.mode)?'':'Switch the envelope on to use the release',change:turn=>['sampleReleaseTauSec',turn*MAX_RELEASE_SEC],step:.005};
  const control=ENGINE_CONTROLS[name],value=samplerValue(source,name);
  return{turn:turnOf(control,value),origin:control.log||control.min<0?.5:control.flip?1:0,rest:turnOf(control,control.rest),label:control.label,text:control.text(value),ready:editable&&engine.has(name),why:engine.has(name)?'':NEEDS_ENGINE,change:turn=>[name,valueAt(control,turn)],step:.01};
 }
 ledState(name){
  const model=this.model(),editable=this.editable();if(!model)return null;
  if(name==='on')return{on:!model.muted,ready:editable,change:()=>['muted',!model.muted]};
  if(name==='envelope'){const on=releaseApplies(model.mode);return{on,ready:editable,change:()=>['samplePlaybackMode',on?'one-shot':'hold']};}
  const engine=this.engine().has(name),on=engine&&samplerValue(this.channel()?.cloudSource,name);return{on,ready:editable&&engine,why:engine?'':NEEDS_ENGINE,change:()=>[name,!on]};
 }
 selectState(name){
  const model=this.model(),editable=this.editable();if(!model)return null;
  if(name==='mode')return{text:playbackModeLabel(model.mode),ready:editable,items:SAMPLE_PLAYBACK_MODES.map(mode=>({label:mode.label,title:mode.hint,checked:mode.value===model.mode,run:()=>this.save('samplePlaybackMode',mode.value)}))};
  const control=ENGINE_CONTROLS[name],value=samplerValue(this.channel()?.cloudSource,name),engine=this.engine().has(name);
  return{text:control.options.find(([key])=>key===value)?.[1]??'',ready:editable&&engine,why:engine?'':NEEDS_ENGINE,items:control.options.map(([key,label])=>({label,checked:key===value,run:()=>this.save(name,key)}))};
 }
 numberState(name){
  const model=this.model(),editable=this.editable();if(!model)return null;
  if(name==='range'){const value=this.pitchRange(model);return{text:String(value),ready:editable,label:`${value} semitones up and down`,step:delta=>{this.ranges.set(this.channelId,clamp(value+delta,Math.max(1,Math.abs(model.pitch)),MAX_PITCH_RANGE));return null;}};}
  if(name==='cutGroup'){const value=model.cutGroup??0;return{text:value?String(value):'-',ready:editable,label:value?`Cut group ${value}`:'No cut group',step:delta=>['cutGroup',clamp(value+delta,0,64)||null]};}
  const lanes=[null,...this.deps.lanes().map(lane=>lane.id)],index=Math.max(0,lanes.indexOf(model.outputLaneId)),shown=this.deps.mixerNumber?.(this.channel())??'-',lane=this.deps.lanes().find(item=>item.id===model.outputLaneId);
  return{text:shown,ready:editable,label:lane?`Mixer track: ${lane.name||'Track'}`:'Mixer track of the pattern clip',step:delta=>{const next=clamp(index+delta,0,lanes.length-1);return next===index?null:['outputLaneId',lanes[next]];},items:()=>lanes.map(id=>({label:id===null?'Pattern clip’s track':this.deps.lanes().find(item=>item.id===id)?.name||'Track',checked:id===lanes[index],run:()=>this.save('outputLaneId',id)}))};
 }

 // -------------------------------------------------------------- saving
 fields(control,value){
  const source=this.channel()?.cloudSource,fields=fieldsFor(control,value,{full:this.model()?.full,source});
  // The whole `sampler` object is sent: a channel save replaces the fields it names.
  if(fields?.sampler)fields.sampler=withFields(source?.sampler,fields.sampler);
  return fields;
 }
 save(control,value,extra){
  const fields=extra??this.fields(control,value);if(!fields){this.status('That value cannot be saved.');this.paint();return;}
  if(!this.editable()){this.status('Save this pattern in Freestyle before changing its channels.');this.paint();return;}
  this.status('');const key=`${this.channelId}:${control}`;this.pending.delete(key);this.pending.set(key,{channelId:this.channelId,control,fields,label:extra?'Sample settings':STEP_LABELS[control]??ENGINE_CONTROLS[control]?.label??'Channel settings'});
  this.paint();this.pump();
 }
 async pump(){
  if(this.sending)return;
  for(;;){
   const [key,change]=this.pending.entries().next().value??[];if(!change)break;this.pending.delete(key);this.sending=change;
   const channel=this.deps.getChannel(change.channelId);
   try{if(channel)await this.deps.update(channel,change.fields,change.label);}catch(error){this.status(error?.message||'The change was not saved.');}
   this.sending=null;this.paint();
  }
 }
 status(message){const out=this.$('.sw-status');if(out)out.textContent=message||'';}
 load(){
  const channel=this.deps.getChannel(this.channelId),audioFileId=channel?.audioFileId,token=++this.token;if(!audioFileId)return;
  const done=waveform=>{if(token!==this.token||!this.isOpen)return;this.waveform=waveform;this.paint();};
  Promise.resolve(this.deps.waveforms.get(this.deps.getProjectId(),audioFileId)).then(done,()=>done({unavailable:true}));
 }
 play(){const channel=this.channel();if(channel)this.deps.audition(channel);}
 async loadFile(file){
  const channel=this.deps.getChannel(this.channelId);if(!file||!channel)return;if(!this.editable()){this.status('Save this pattern in Freestyle before changing its channels.');return;}
  this.status(`Loading ${file.name}…`);try{await this.deps.uploadSample(channel,file);this.status('');}catch(error){this.status(error?.message||'The sample was not loaded.');}
 }

 // -------------------------------------------------------------- input
 bind(){
  const dialog=this.dialog,root=this.$('.sampler-window'),header=dialog.querySelector('header'),on=(selector,type,fn,options)=>this.$(selector)?.addEventListener(type,fn,options);
  header.querySelector('.sw-arrow').onclick=event=>this.deps.channelMenu?.({clientX:0,clientY:0,anchor:event.currentTarget,currentTarget:event.currentTarget,target:event.currentTarget,preventDefault(){},stopPropagation(){}},this.channelId);
  header.querySelector('.sw-fold').onclick=()=>{dialog.classList.toggle('folded');};
  for(const tab of this.$$('[data-tab]'))tab.onclick=()=>{this.tab=tab.dataset.tab;this.paint();};
  for(const node of this.$$('[data-knob]'))this.bindKnob(node);
  for(const node of this.$$('[data-number]'))this.bindNumber(node);
  for(const node of this.$$('[data-led]'))node.onclick=()=>{const state=this.ledState(node.dataset.led);if(!state?.ready){this.deps.hint?.(state?.why||'');return;}this.save(...state.change());};
  for(const node of this.$$('[data-select]'))node.onclick=()=>{const state=this.selectState(node.dataset.select);if(!state?.ready){this.deps.hint?.(state?.why||'');return;}this.openMenu(node,state.items);};
  on('[data-action="load"]','click',()=>this.$('.sw-upload').click());
  on('.sw-upload','change',event=>{const file=event.target.files?.[0];event.target.value='';this.loadFile(file);});
  on('[data-action="project"]','click',event=>{const channel=this.deps.getChannel(this.channelId),samples=channel?this.deps.samples(channel):[];this.openMenu(event.currentTarget,samples.length?samples.map(sample=>({label:sample.name,run:()=>this.deps.useSample(channel,sample)})):[{label:'No other samples in this project',disabled:true}]);});
  on('[data-action="whole"]','click',()=>this.save('whole',null,{sampleRange:null,...pitchOf(this.channel()?.cloudSource)?this.fields('pitch',0):{}}));
  on('.sw-name','change',event=>this.save('name',event.target.value));on('.sw-name','keydown',event=>{if(event.key==='Enter')event.target.blur();});
  on('.sw-color','change',event=>this.save('color',event.target.value));
  const wave=this.$('.sw-wave');wave.addEventListener('pointerdown',event=>{if(event.button===0)this.play();});wave.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();this.play();}});
  wave.addEventListener('wheel',event=>{event.preventDefault();const rect=wave.getBoundingClientRect();if(Math.abs(event.deltaX)>Math.abs(event.deltaY))this.scroll(event.deltaX/rect.width);else this.zoomAt(clamp((event.clientX-rect.left)/rect.width,0,1),Math.exp(event.deltaY*.004));},{passive:false});
  root.addEventListener('dragover',event=>{if([...event.dataTransfer?.types||[]].includes('Files')){event.preventDefault();event.stopPropagation();wave.classList.add('drop');}});root.addEventListener('dragleave',()=>wave.classList.remove('drop'));
  root.addEventListener('drop',event=>{wave.classList.remove('drop');const file=event.dataTransfer?.files?.[0];if(!file)return;event.preventDefault();event.stopPropagation();this.loadFile(file);});
  for(const node of this.$$('[data-scroll]'))node.onclick=()=>this.scroll(Number(node.dataset.scroll)*.25);
  const strip=this.$('.sw-strip>div');strip.addEventListener('pointerdown',event=>{if(event.button!==0)return;strip.setPointerCapture?.(event.pointerId);const jump=moved=>{const rect=strip.getBoundingClientRect(),size=this.zoom.to-this.zoom.from,from=clamp((moved.clientX-rect.left)/rect.width-size/2,0,1-size);this.zoom={from,to:from+size};this.paintWave();},stop=()=>{strip.removeEventListener('pointermove',jump);strip.removeEventListener('pointerup',stop);strip.removeEventListener('pointercancel',stop);};jump(event);strip.addEventListener('pointermove',jump);strip.addEventListener('pointerup',stop);strip.addEventListener('pointercancel',stop);});
  const keys=this.$('.sw-keys');keys.innerHTML=KEYS.map(key=>`<rect data-pitch="${key.pitch}" class="${key.black?'black':'white'}" x="${key.x.toFixed(2)}" y="0" width="${(key.width-(key.black?0:.6)).toFixed(2)}" height="${key.black?38:62}"/>`).join('');
  keys.addEventListener('click',event=>{const pitch=event.target.dataset?.pitch;if(pitch!==undefined&&this.editable())this.save('rootPitch',Number(pitch));});
  keys.addEventListener('keydown',event=>{const step={ArrowRight:1,ArrowUp:1,ArrowLeft:-1,ArrowDown:-1}[event.key];if(!step||!this.editable())return;event.preventDefault();this.save('rootPitch',clamp(this.model().rootPitch+step,0,127));});
 }
 openMenu(anchor,items){this.deps.menu({clientX:0,clientY:0,anchor,currentTarget:anchor,target:anchor,preventDefault(){},stopPropagation(){}},items);}
 /** Drag up or down (Ctrl: fine), wheel, arrow keys, double-click or Alt-click to reset, right-click for a typed value. */
 bindKnob(node){
  const name=node.dataset.knob,refuse=state=>{if(state?.why)this.deps.hint?.(`${state.label}: ${state.why}`);};
  const preview=turn=>{const state=this.knob(name),[control,value]=state.change(clamp(turn,0,1));Object.assign(this.gesture,{control,value,fields:this.gesture.moved?this.fields(control,value):null});this.paint();this.deps.hint?.(`${state.label}: ${this.knob(name).text}`);};
  const reset=()=>{const state=this.knob(name);if(!state?.ready){refuse(state);return;}this.gesture=null;const[control,value]=state.change(state.rest);this.save(control,value);};
  node.addEventListener('pointerdown',event=>{
   if(event.button!==0)return;event.preventDefault();node.focus();const state=this.knob(name);if(!state?.ready){refuse(state);return;}if(event.altKey){reset();return;}
   node.setPointerCapture?.(event.pointerId);this.gesture={channelId:this.channelId,name,pointerId:event.pointerId,y:event.clientY,turn:state.turn,moved:false,fields:null};});
  node.addEventListener('pointermove',event=>{const gesture=this.gesture;if(gesture?.name!==name||gesture.pointerId!==event.pointerId)return;const delta=(gesture.y-event.clientY)/FULL_TURN_PX*(event.ctrlKey?.1:1);if(!delta)return;gesture.y=event.clientY;gesture.moved=true;gesture.turn=clamp(gesture.turn+delta,0,1);gesture.fields=null;preview(gesture.turn);});
  const end=commit=>event=>{const gesture=this.gesture;if(gesture?.name!==name||gesture.pointerId!==event.pointerId)return;this.gesture=null;if(commit&&gesture.moved&&gesture.fields)this.save(gesture.control,gesture.value);else this.paint();};
  node.addEventListener('pointerup',end(true));node.addEventListener('pointercancel',end(false));node.addEventListener('lostpointercapture',end(true));
  const nudge=turn=>{const state=this.knob(name);if(!state?.ready){refuse(state);return;}const[control,value]=state.change(clamp(turn,0,1));this.save(control,value);this.deps.hint?.(`${state.label}: ${this.knob(name).text}`);};
  node.addEventListener('dblclick',event=>{event.preventDefault();reset();});
  node.addEventListener('wheel',event=>{event.preventDefault();const state=this.knob(name);if(!event.deltaY||!state)return;nudge(state.turn-Math.sign(event.deltaY)*state.step);},{passive:false});
  node.addEventListener('keydown',event=>{const state=this.knob(name),turn={ArrowUp:state?.turn+state?.step,ArrowRight:state?.turn+state?.step,ArrowDown:state?.turn-state?.step,ArrowLeft:state?.turn-state?.step,Home:0,End:1}[event.key];if(event.key==='Escape'&&this.gesture?.name===name){event.preventDefault();event.stopPropagation();this.gesture=null;this.paint();return;}if(turn===undefined||event.metaKey)return;event.preventDefault();event.stopPropagation();nudge(turn);});
  node.addEventListener('contextmenu',event=>{event.preventDefault();event.stopPropagation();const state=this.knob(name);if(!state)return;this.deps.menu(event,[{label:'Reset',disabled:!state.ready,title:state.why||'',run:reset}]);});
 }
 bindNumber(node){
  const name=node.dataset.number;let drag=null;const apply=delta=>{const state=this.numberState(name),change=state?.ready?state.step(delta):null;if(change)this.save(...change);else this.paint();if(state?.ready)this.deps.hint?.(this.numberState(name).label);};
  node.addEventListener('pointerdown',event=>{if(event.button!==0||!this.numberState(name)?.ready)return;event.preventDefault();node.focus();node.setPointerCapture?.(event.pointerId);drag={id:event.pointerId,y:event.clientY,moved:false};});
  node.addEventListener('pointermove',event=>{if(drag?.id!==event.pointerId)return;const steps=Math.trunc((drag.y-event.clientY)/NUMBER_STEP_PX);if(!steps)return;drag.y-=steps*NUMBER_STEP_PX;drag.moved=true;apply(steps);});
  node.addEventListener('pointerup',event=>{if(drag?.id!==event.pointerId)return;const moved=drag.moved;drag=null;const items=this.numberState(name)?.items;if(!moved&&items)this.openMenu(node,items());});node.addEventListener('pointercancel',()=>{drag=null;});
  node.addEventListener('wheel',event=>{event.preventDefault();if(event.deltaY)apply(-Math.sign(event.deltaY));},{passive:false});
  node.addEventListener('keydown',event=>{const step={ArrowUp:1,ArrowRight:1,ArrowDown:-1,ArrowLeft:-1}[event.key],items=this.numberState(name)?.items;if(step){event.preventDefault();event.stopPropagation();apply(step);}else if(event.key==='Enter'&&items){event.preventDefault();this.openMenu(node,items());}});
 }
 zoomAt(point,scale){const {from,to}=this.zoom,size=clamp((to-from)*scale,.01,1),center=from+(to-from)*point,start=clamp(center-size*point,0,1-size);this.zoom={from:start,to:start+size};this.paintWave();}
 scroll(part){const size=this.zoom.to-this.zoom.from,from=clamp(this.zoom.from+part*size,0,1-size);this.zoom={from,to:from+size};this.paintWave();}

 // -------------------------------------------------------------- painting
 paint(){
  const dialog=this.dialog;if(!dialog)return;const channel=this.channel();if(!channel||channel.type!=='sample'){this.close();return;}
  const model=this.model(),active=dialog.ownerDocument.activeElement,number=this.deps.mixerNumber?.(channel)??'-';
  const header=dialog.querySelector('header');header.querySelector('strong').textContent=model.name;header.querySelector('small').textContent=number==='-'?'(Master)':`(Insert ${number})`;
  for(const tab of this.$$('[data-tab]'))tab.setAttribute('aria-selected',String(tab.dataset.tab===this.tab));for(const page of this.$$('.sw-page'))page.hidden=page.dataset.page!==this.tab;
  const usable=(node,state,label)=>{node.setAttribute('aria-disabled',String(!state.ready));node.classList.toggle('waiting',!!state.why);node.title=state.why?`${label}: ${state.why}`:label;};
  for(const node of this.$$('[data-knob]')){
   const state=this.knob(node.dataset.knob),[x,y]=knobPoint(state.turn,9.6);node.setAttribute('aria-label',state.label);node.setAttribute('aria-valuemin','0');node.setAttribute('aria-valuemax','100');node.setAttribute('aria-valuenow',String(Math.round(state.turn*100)));node.setAttribute('aria-valuetext',state.text);
   usable(node,state,`${state.label}: ${state.text}`);if(state.why)node.title=`${state.label}: ${state.why}`;
   node.querySelector('.sw-ring').setAttribute('d',knobArc(state.origin,state.turn,14.4));const dot=node.querySelector('.sw-dot');dot.setAttribute('cx',x.toFixed(2));dot.setAttribute('cy',y.toFixed(2));
  }
  for(const node of this.$$('[data-led]')){const state=this.ledState(node.dataset.led);node.setAttribute('aria-checked',String(state.on));usable(node,state,node.getAttribute('aria-label'));}
  for(const node of this.$$('[data-select]')){const state=this.selectState(node.dataset.select);node.firstElementChild.textContent=state.text;usable(node,state,node.getAttribute('aria-label'));}
  for(const node of this.$$('[data-number]')){const state=this.numberState(node.dataset.number);node.firstElementChild.textContent=state.text;node.setAttribute('aria-valuetext',state.label);usable(node,state,state.label);}
  const file=sampleFile(channel.cloudSource,model.name);this.$('.sw-file').innerHTML=`${esc(file.name)}<i>${esc(file.ext)}</i>`;
  const set=(selector,value)=>{const node=this.$(selector);if(node!==active&&node.value!==value)node.value=value;};set('.sw-name',model.name);set('.sw-color',/^#[0-9a-f]{6}$/i.test(model.color||'')?model.color:'#5f8dc4');
  this.$('.sw-root').textContent=`${rootNoteName(model.rootPitch)} plays the sample at its own speed`;const keys=this.$('.sw-keys');keys.setAttribute('aria-valuenow',String(model.rootPitch));keys.setAttribute('aria-valuetext',rootNoteName(model.rootPitch));keys.querySelector('.root')?.classList.remove('root');keys.querySelector(`[data-pitch="${model.rootPitch}"]`)?.classList.add('root');
  this.paintEnvelope(model);this.paintWave(model);
 }
 paintWave(model=this.model()){
  const wave=this.$('.sw-wave');if(!wave||!model)return;const range=model.range,peaks=this.waveform?.peaks,note=wave.querySelector('em'),{width,height}=WAVE;
  note.textContent=this.waveform?.unavailable?'Freestyle could not draw this sample':'';
  const start=range?range.startSec/range.fullSec:0,length=range?(range.endSec-range.startSec)/range.fullSec:1,key=JSON.stringify([start,length,this.zoom,peaks?.length??0,this.waveFile,range?.fullSec]);if(this.drawn?.wave===wave&&this.drawn.key===key)return;this.drawn={wave,key};
  const paths=wavePaths(peaks,{from:start+length*this.zoom.from,to:start+length*this.zoom.to,width,height});wave.querySelector('.sw-peak').setAttribute('d',paths?.peak??'');wave.querySelector('.sw-mean').setAttribute('d',paths?.body??'');
  let grid=`<path d="M0 ${height*.245}H${width}M0 ${height*.75}H${width}"/>`;
  if(range){const seconds=range.endSec-range.startSec,from=seconds*this.zoom.from,span=seconds*(this.zoom.to-this.zoom.from),step=gridStep(span);for(let at=Math.ceil(from/step+1e-6)*step;at<from+span;at+=step)grid+=`<path d="M${((at-from)/span*width).toFixed(1)} 0V${height}"/>`;}
  wave.querySelector('.sw-grid').innerHTML=grid;
  const strip=this.$('.sw-strip'),whole=wavePaths(peaks,{from:start,to:start+length,width,height:16,columns:544});strip.querySelector('path').setAttribute('d',whole?.peak??'');const view=strip.querySelector('i');view.style.left=`${this.zoom.from*100}%`;view.style.width=`${(this.zoom.to-this.zoom.from)*100}%`;strip.classList.toggle('zoomed',this.zoom.to-this.zoom.from<.999);
 }
 paintEnvelope(model){
  const svg=this.$('.sw-envelope'),source=this.channel()?.cloudSource,value=name=>this.engine().has(name)?samplerValue(source,name):ENGINE_CONTROLS[name].rest,on=releaseApplies(model.mode),{width,height}=ENVELOPE,floor=height-6,part=seconds=>Math.min(1,Math.sqrt(seconds/4))*90;
  const points=[[6,floor]];let x=6+part(value('envelope.delaySec'));points.push([x,floor]);x+=part(value('envelope.attackSec'));points.push([x,8]);x+=part(value('envelope.holdSec'));points.push([x,8]);const sustain=floor-(floor-8)*value('envelope.sustain');x+=part(value('envelope.decaySec'));points.push([x,sustain]);x=Math.max(x+20,280);points.push([x,sustain]);x+=8+part(model.release)*1.6;points.push([x,floor]);
  const line=points.map(([px,py],index)=>`${index?'L':'M'}${px.toFixed(1)} ${py.toFixed(1)}`).join('');svg.classList.toggle('off',!on);svg.querySelector('.line').setAttribute('d',line);svg.querySelector('.fill').setAttribute('d',`${line}L6 ${floor}Z`);svg.querySelector('g').innerHTML=points.slice(1).map(([px,py])=>`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="3"/>`).join('');
 }
 /** Called after any project repaint. */
 sync(){
  if(!this.isOpen){if(this.dialog)this.teardown();return;}const saved=this.deps.getChannel(this.channelId);if(!saved){this.close();return;}
  if(saved.audioFileId!==this.waveFile){this.waveFile=saved.audioFileId;this.waveform=null;this.zoom={from:0,to:1};this.load();}
  this.paint();
 }
}
