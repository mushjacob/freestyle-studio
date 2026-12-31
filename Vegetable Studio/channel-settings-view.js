/** Channel settings window for sample channels: Sampler, Envelope and Miscellaneous pages.
 *
 * A control shows its new value at once. While it moves, the value also goes to the running engine through the injected
 * `live(channel, fields)`; letting go saves it with `update(channel, fields, label)`, one Undo step per gesture, one request
 * at a time, the newest value of a control replacing an unsent older one. Until it is saved a change is laid over the saved
 * channel (`pending`). A cancelled or refused change sends the saved value back to the engine. `sync()` repaints from the
 * project, so edits made elsewhere (rack, menu, undo, another editor) show up here. */
import {stretchTimeSteps,BEAT_STEPS,ENGINE_CONTROLS,NEEDS_ENGINE,MAX_RELEASE_SEC,STEP_LABELS,VOLUME,beatSeconds,completeSampler,envelopePath,fieldsFor,gridStep,heardFields,knobArc,knobPoint,lfoPath,pitchText,playableOptions,playbackModeItems,rangeFromTurns,rangeTurns,releaseApplies,rootNoteName,sampleFile,samplerFieldsOf,samplerValue,secondsText,settingsModel,turnOf,valueAt,withFields} from './channel-settings.js';
import {PlayCursor,outlinePath,outlines,sameSides,shapeOf,shapedSound,soundFromColumns} from './sample-shape.js';
import {GRAPH,KEYS,WAVE,esc,icon,keyAt,keyLeft,keyboardSvg,keyboardWidth,windowHtml} from './channel-settings-pages.js';

const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const FULL_TURN_PX=190,NUMBER_STEP_PX=9,MAX_PITCH_RANGE=48,LOOP_GAP=.001;
/** What the engine does with the volume before it plays the full volume envelope: Freestyle's own hold and release. */
const PLAIN_ENVELOPE={delaySec:0,attackSec:0,holdSec:0,decaySec:0,sustain:1,attackTension:0,decayTension:0,releaseTension:0,tempoSync:false};

export class ChannelSettingsView{
 /** deps: openWindow(title,html)->dialog, getChannel(id), getProjectId(), waveforms{get} (fine peaks), roughWaveform(projectId,fileId)->peaks|null,
  *  lanes()->[{id,name}], update(channel,fields,label)->Promise<bool>, live(channel,fields,{last})->bool, editable(channel)->bool,
  *  mixerNumber(channel)->string, freeCutGroup(channel)->number|null, menu(event,items), channelMenu(event,id), audition(channel),
  *  playKey(channel,velocity)->{play(pitch),stop()}, samples(channel)->[{name,...}], useSample(channel,sample),
  *  uploadSample(channel,file)->Promise, capability()->{fields,options,live}, presets{load(kind),save(kind,list)}, askName(title,callback),
  *  raise(dialog), hint(text), sound(channel)->Promise<{sides,rate}|null> (the sample itself, for the picture),
 *  prime(channel) (get it ready to play), heardLag()->seconds between sending and hearing */
 constructor(deps){this.deps=deps;this.dialog=null;this.channelId=null;this.waveform=null;this.gesture=null;this.token=0;this.pending=new Map();this.sending=null;this.ranges=new Map();this.modes=new Map();this.zoom={from:0,to:1};this.frame=null;this.tabs={page:'smp',target:'volume',tracking:'key',fxTab:'tools'};this.whiteKey=KEYS.small;this.keysLeft=0;this.sound=null;this.cursor=new PlayCursor();this.plays=0;}
 get isOpen(){return!!this.dialog?.isConnected&&this.dialog.open;}
 open(channelId){
  const channel=this.deps.getChannel(channelId);if(!channel||channel.type!=='sample')return false;
  if(this.isOpen&&this.channelId===channelId){this.deps.raise?.(this.dialog);return true;}
  const last=this.isOpen?{left:this.dialog.style.left,top:this.dialog.style.top}:this.place;this.close();
  this.channelId=channelId;this.tabs.page='smp';this.zoom={from:0,to:1};this.drawn=null;
  const dialog=this.dialog=this.deps.openWindow('Channel settings',windowHtml());dialog.classList.add('channel-settings-window');
  // Its own sheet, outside the skin the other dialogs share.
  const sheet=dialog.querySelector('.dialog-content');sheet.className='sw-sheet';sheet.tabIndex=-1;sheet.focus({preventScroll:true});
  if(last)Object.assign(dialog.style,last);
  const header=dialog.querySelector('header'),close=header.querySelector('button');for(const node of [...header.childNodes])if(node!==close)node.remove();
  close.innerHTML=icon('cross',14);close.insertAdjacentHTML('beforebegin','<button type="button" class="sw-arrow" aria-label="Channel menu" title="Channel menu"></button><strong></strong><small></small><button type="button" class="sw-fold" aria-label="Collapse" title="Collapse">–</button>');
  dialog.addEventListener('close',()=>{if(this.dialog===dialog)this.teardown();});
  const channelPeaks=this.deps.roughWaveform?.(this.deps.getProjectId(),channel.audioFileId);this.waveform=channelPeaks&&!channelPeaks.unavailable?channelPeaks:null;this.waveFile=channel.audioFileId;
  this.sound=null;this.bind();this.drawKeys();this.load();this.paint();return true;
 }
 close(){const dialog=this.dialog;this.teardown();if(dialog?.open)dialog.close();}
 teardown(){if(this.dialog)this.place={left:this.dialog.style.left,top:this.dialog.style.top};const gesture=this.gesture;this.gesture=null;if(gesture?.fields)this.takeBack(gesture,[this.sending,...this.pending.values()]);this.stopKey();this.cursor.stop();this.plays++;this.dialog=null;this.channelId=null;this.token++;}
 $(selector){return this.dialog?.querySelector(selector)??null;}
 $$(selector){return[...this.dialog?.querySelectorAll(selector)??[]];}

 // -------------------------------------------------------------- values
 /** The channel as it will be once every change of this window is saved. */
 channel(){return this.frame?this.frame.channel:this.overlaid();}
 overlaid(changes=[this.sending,...this.pending.values(),this.gesture]){
  const saved=this.channelId==null?null:this.deps.getChannel(this.channelId);if(!saved)return null;
  const own=changes.filter(change=>change?.fields&&change.channelId===this.channelId);if(!own.length)return saved;
  const source=own.reduce((at,change)=>withFields(at,change.fields),saved.cloudSource??{}),fields=Object.assign({},...own.map(change=>change.fields));
  return{...saved,cloudSource:source,cloudRaw:source,...'name'in fields?{name:fields.name}:{},...'volume'in fields?{volume:fields.volume}:{},...'muted'in fields?{mute:fields.muted}:{},...'outputLaneId'in fields?{laneId:fields.outputLaneId}:{}};
 }
 model(){if(this.frame)return this.frame.model;const channel=this.channel();return channel?settingsModel(channel,this.waveform?.unavailable?null:this.waveform):null;}
 editable(){if(this.frame)return this.frame.editable;const channel=this.deps.getChannel(this.channelId);try{return!!channel&&this.deps.editable(channel)===true;}catch{return false;}}
 engine(){return this.frame?.engine??samplerFieldsOf(this.deps.capability?.());}
 /** Runs `work` with the channel read once: a repaint asks for some forty values. */
 reading(work){if(this.frame)return work();const channel=this.channel();this.frame={channel,model:this.model(),editable:this.editable(),engine:this.engine()};try{return work();}finally{this.frame=null;}}
 pitchRange(model=this.model()){return clamp(Math.max(this.ranges.get(this.channelId)??2,Math.abs(model?.pitch??0)),1,MAX_PITCH_RANGE);}
 /** `env.@.attackSec` → the envelope of the chosen target. */
 named(name){return name.replace('@',name.startsWith('track.')?this.tabs.tracking:this.tabs.target);}
 /** What a setting is while it plays: the stored value where the engine plays it, else what the engine does anyway. */
 value(name){
  if(this.engine().has(name))return samplerValue(this.channel()?.cloudSource,name);
  const plain=/^env\.volume\.(\w+)$/.exec(name)?.[1],model=this.model();
  if(plain==='releaseSec')return model.release;if(plain==='enabled')return releaseApplies(model.mode);if(plain)return PLAIN_ENVELOPE[plain];
  if(name==='cut'||name==='cutBy')return model.cutGroup??0;return ENGINE_CONTROLS[name].rest;
 }
 /** One knob or slider: where it stands, where its ring starts, what a turn changes, and whether it can be used. */
 knob(name){
  const model=this.model(),editable=this.editable(),engine=this.engine();if(!model)return null;
  if(name==='volume')return{turn:VOLUME.turn(model.volume),origin:0,rest:VOLUME.turn(1),label:'Channel volume',text:VOLUME.text(model.volume),ready:editable,change:turn=>[['volume',VOLUME.at(turn)]],step:.01};
  if(name==='pitch'){
   const span=this.pitchRange(model),ready=engine.has('pitch');return{turn:clamp(.5+model.pitch/span/2,0,1),origin:.5,rest:.5,label:'Channel pitch',text:pitchText(model.pitch),ready:editable&&ready,why:ready?'':NEEDS_ENGINE,change:turn=>[['pitch',Number(((turn-.5)*2*span).toFixed(2))]],step:1/span/2};
  }
  if(name==='smpStart'||name==='length'){
   const turns=rangeTurns(model.range),start=name==='smpStart';
   return{turn:start?turns.start:turns.length,origin:0,rest:start?0:1,label:start?'Sample start':'Sample length',text:model.range?`${(start?model.range.startSec:model.range.endSec-model.range.startSec).toFixed(3)} s`:'Reading the sample…',ready:editable&&!!model.range,change:turn=>[['range',rangeFromTurns(start?{start:turn,length:turns.length}:{start:turns.start,length:turn},model.full)]],step:.005};
  }
  if(name==='env.volume.releaseSec'&&!engine.has(name)){const on=releaseApplies(model.mode);return{turn:model.release/MAX_RELEASE_SEC,origin:0,rest:0,label:'Release',text:`${model.release.toFixed(3)} s`,ready:editable&&on,why:on?'':'Switch the envelope on to use the release',change:turn=>[['sampleReleaseTauSec',turn*MAX_RELEASE_SEC]],step:.005};}
  const control=ENGINE_CONTROLS[name],value=this.value(name),branch=name.split('.').slice(0,-1).join('.'),timed=control.seconds&&/^(env|lfo)\./.test(name),idle=name==='poly.slideBeats'&&engine.has(name)&&!this.value('poly.porta')&&!this.value('poly.mono');
  // Presets of the "Set" menu; choosing one of an envelope or LFO switches its Tempo on.
  const set=control.beats?BEAT_STEPS.filter(([beat])=>beat>=control.min&&beat<=control.max).map(([beat,label])=>({label,pairs:[[name,beat]]})):timed?BEAT_STEPS.map(([beat,label])=>({label,pairs:[[name,beatSeconds(beat)],[`${branch}.tempoSync`,true]]})):null;
  return{turn:turnOf(control,value),origin:control.min<0||control.centered?.5:name==='loop.end'&&value===1&&!this.value('loop.enabled')?1:0,rest:turnOf(control,control.rest),label:control.owner?`${control.owner}: ${control.label.toLowerCase()}`:control.label,text:timed?secondsText(value,this.value(`${branch}.tempoSync`)):control.text(value),
   ready:editable&&engine.has(name)&&!idle,why:!engine.has(name)?NEEDS_ENGINE:idle?'Switch Porta or Mono on to use the slide time':'',set,own:name==='stretch.timeBeats'?stretchTimeSteps({...this.deps.tempo?.(),partSec:model.range?model.range.endSec-model.range.startSec:null}).map(step=>step&&{label:step[0],disabled:step[1]===null,title:step[1]===null?'The sample is still being read.':'',pairs:[[name,step[1]]]}):null,change:(turn,both)=>this.withMode(name,this.loopSafe(name,valueAt(control,turn),both)),reset:()=>[[name,control.rest]],step:control.integer?1/(control.max-control.min):.01};
 }
 /** Resample cannot change the pitch without the length: the first turn of that knob goes to the automatic mode. */
 withMode(name,pairs){return name==='stretch.pitchCents'&&this.value('stretch.mode')==='resample'&&this.engine().has('stretch.mode')&&playableOptions(this.deps.capability?.(),'stretch.mode').has('auto')?[...pairs,['stretch.mode','auto']]:pairs;}
 /** The loop's end stays behind its start; Shift moves both. */
 loopSafe(name,value,both){
  if(name!=='loop.start'&&name!=='loop.end')return[[name,value]];const start=this.value('loop.start'),end=this.value('loop.end'),first=name==='loop.start';
  if(both){const shift=clamp(value-(first?start:end),-start,1-end);return[['loop.start',start+shift],['loop.end',end+shift]];}
  return[[name,first?Math.min(value,end-LOOP_GAP):Math.max(value,start+LOOP_GAP)]];
 }
 ledState(name){
  const model=this.model(),editable=this.editable();if(!model)return null;
  if(name==='on')return{on:!model.muted,ready:editable,change:()=>[['muted',!model.muted]]};
  const engine=this.engine().has(name),on=this.value(name);
  if(name==='env.volume.enabled'&&!engine)return{on,ready:editable,title:`${on?'On: the sample stops at the end of the note and fades out over REL':'Off: the whole sample plays each time'}. Right-click for all playback modes`,change:()=>[['samplePlaybackMode',this.modes.get(this.channelId)?.[on?'off':'on']??(on?'one-shot':'hold')]]};
  return{on,ready:editable&&engine,why:engine?'':NEEDS_ENGINE,change:()=>[[name,!on]]};
 }
 selectState(name){
  if(!this.model())return null;const control=ENGINE_CONTROLS[name],value=this.value(name),engine=this.engine().has(name),plays=playableOptions(this.deps.capability?.(),name);
  return{value,plays,text:control.options.find(([key])=>key===value)?.[1]??'',ready:this.editable()&&engine,why:engine?'':NEEDS_ENGINE,items:(control.menu??control.options.map(([key])=>key)).map(key=>typeof key!=='string'?key:{label:control.options.find(([known])=>known===key)[1],checked:key===value,disabled:!plays.has(key),title:plays.has(key)?'':NEEDS_ENGINE,run:()=>this.save([[name,key]])})};
 }
 numberState(name){
  const model=this.model(),editable=this.editable();if(!model)return null;
  if(name==='range'){const value=this.pitchRange(model);const ready=this.engine().has('pitch');return{text:String(value),ready:editable&&ready,why:ready?'':NEEDS_ENGINE,label:`${value} semitones up and down`,step:delta=>{this.ranges.set(this.channelId,clamp(value+delta,Math.max(1,Math.abs(model.pitch)),MAX_PITCH_RANGE));return null;}};}
  if(name==='track'){
   const lanes=[null,...this.deps.lanes().map(lane=>lane.id)],index=Math.max(0,lanes.indexOf(model.outputLaneId)),shown=this.deps.mixerNumber?.(this.channel())??'-',lane=this.deps.lanes().find(item=>item.id===model.outputLaneId);
   return{text:shown,ready:editable,label:lane?`Mixer track: ${lane.name||'Track'}`:'Mixer track of the pattern clip',step:delta=>{const next=clamp(index+delta,0,lanes.length-1);return next===index?null:[['outputLaneId',lanes[next]]];},items:()=>lanes.map(id=>({label:id===null?'Pattern clip’s track':this.deps.lanes().find(item=>item.id===id)?.name||'Track',checked:id===lanes[index],run:()=>this.save([['outputLaneId',id]])}))};
  }
  const control=ENGINE_CONTROLS[name],value=this.value(name),engine=this.engine().has(name),shared=!engine&&(name==='cut'||name==='cutBy'),text=control.text(value);
  return{text,ready:editable&&(engine||shared),why:engine||shared?'':NEEDS_ENGINE,label:shared?(value?`Cut group ${value}: channels with this number stop each other`:'No cut group'):`${control.label}: ${text}`,step:delta=>{const next=clamp(value+delta,control.min,control.max);return next===value?null:[shared?['cutGroup',next||null]:[name,next]];}};
 }
 /** "Cut self": the channel's Cut and By get one number of their own. */
 cutSelfState(){const cut=this.value('cut'),on=cut>0&&cut===this.value('cutBy'),own=this.engine().has('cut')&&this.engine().has('cutBy');return{on,change:()=>{const group=on?0:this.deps.freeCutGroup(this.channel());return group===null?null:own?[['cut',group],['cutBy',group]]:[['cutGroup',group||null]];}};}

 // -------------------------------------------------------------- saving
 fields(pairs){
  const source=this.channel()?.cloudSource,full=this.model()?.full;let out=null;
  for(const[control,value]of pairs){const fields=fieldsFor(control,value,{full,source});if(!fields)return null;out=out?withFields(out,fields):fields;}
  return out;
 }
 /** Lets the engine play a change now. False when it is heard only after it is saved. */
 send(fields,last=false){const channel=this.deps.getChannel(this.channelId),heard=heardFields(fields);return!!channel&&!!Object.keys(heard).length&&this.deps.live?.(channel,heard,{last})===true;}
 /** The engine drops these values: every copy of the channel plays its own saved ones again, or those of a change that is
  * still on its way. */
 takeBack(change,others){const channel=this.deps.getChannel(change.channelId);if(!channel||!change.heard)return;const kept=Object.assign({},...others.filter(other=>other?.heard&&other.channelId===change.channelId).map(other=>heardFields(other.fields))),names=Object.keys(heardFields(change.fields));if(names.length)this.deps.live?.(channel,Object.fromEntries(names.map(name=>[name,name in kept?kept[name]:null])),{last:true});}
 save(pairs,label){
  const fields=this.fields(pairs);if(!fields){this.status('That value cannot be saved.');this.paint();return;}
  if(!this.editable()){this.status('Save this pattern in Freestyle before changing its channels.');this.paint();return;}
  this.status('');const names=pairs.map(([name])=>name).sort().join(),key=`${this.channelId}:${names}`,control=pairs[0][0];this.pending.delete(key);
  this.pending.set(key,{channelId:this.channelId,fields,heard:this.send(fields,true),label:label??STEP_LABELS[control]??ENGINE_CONTROLS[control]?.label??'Channel settings'});
  this.paint();this.pump();
 }
 async pump(){
  if(this.sending)return;
  for(;;){
   const [key,change]=this.pending.entries().next().value??[];if(!change)break;this.pending.delete(key);this.sending=change;
   const channel=this.deps.getChannel(change.channelId);let saved=false;
   // A channel save replaces the fields it names, so the whole `sampler` object goes with it.
   const fields=change.fields.sampler?{...change.fields,sampler:completeSampler(withFields(channel?.cloudSource?.sampler,change.fields.sampler),change.fields.sampler,this.engine())}:change.fields;
   try{if(channel)saved=await this.deps.update(channel,fields,change.label);}catch(error){this.status(error?.message||'The change was not saved.');}
   this.sending=null;if(saved===false)this.takeBack(change,[...this.pending.values(),this.gesture]);this.paint();
  }
 }
 /** A moving control: shown and heard now, saved by `finishGesture`, with every setting turned on the way (Shift moves both
  * loop markers until it is released). */
 preview(moved){
  const gesture=this.gesture;if(!gesture)return;const pairs=[...new Map([...gesture.pairs??[],...moved])],fields=this.fields(pairs);if(!fields)return;Object.assign(gesture,{pairs,fields});gesture.heard=this.send(fields)||gesture.heard;this.paint();
 }
 finishGesture(){const gesture=this.gesture;this.gesture=null;if(gesture?.pairs)this.save(gesture.pairs,gesture.label);else this.paint();}
 cancelGesture(){const gesture=this.gesture;this.gesture=null;if(gesture?.fields)this.takeBack(gesture,[this.sending,...this.pending.values()]);this.paint();}
 status(message){const out=this.$('.sw-status');if(out)out.textContent=message||'';}
 load(){
  const channel=this.deps.getChannel(this.channelId),audioFileId=channel?.audioFileId,token=++this.token;if(!audioFileId)return;
  const done=waveform=>{if(token!==this.token||!this.isOpen)return;this.waveform=waveform;this.paint();};
  // Ready to play before the first click, and drawn from the sound itself as soon as it is there.
  try{this.deps.prime?.(channel);}catch{}
  Promise.resolve(this.deps.sound?.(channel)).then(sound=>{if(token!==this.token||!this.isOpen||!sound?.sides?.length)return;this.sound=sound;this.paint();},()=>{});
  Promise.resolve(this.deps.waveforms.get(this.deps.getProjectId(),audioFileId)).then(done,()=>done({unavailable:true}));
 }
 /** Plays the sample; the cursor starts when it is heard. */
 play(){
  const channel=this.channel(),range=this.model()?.range,run=++this.plays;if(!channel)return;const seconds=range?range.endSec-range.startSec:this.waveform?.durationSec;
  Promise.resolve(this.deps.audition(channel)).then(heard=>{if(run!==this.plays||heard===false||!this.isOpen||!this.cursor.start({seconds,delaySec:this.deps.heardLag?.()??0}))return;this.followCursor();},()=>{});
 }
 followCursor(){
  if(this.cursorFrame)return;const view=this.dialog?.ownerDocument?.defaultView,next=view?.requestAnimationFrame?.bind(view);if(!next)return;
  const draw=()=>{this.cursorFrame=null;const line=this.$('.sw-cursor');if(!line)return;const at=this.cursor.part(),x=at===null?null:(at-this.zoom.from)/(this.zoom.to-this.zoom.from);line.hidden=x===null||x<0||x>1;if(!line.hidden)line.style.transform=`translateX(${(x*WAVE.width).toFixed(1)}px)`;if(this.cursor.active)this.cursorFrame=next(draw);};
  this.cursorFrame=next(draw);
 }
 /** The sample as its settings leave it. Worked out once per change, however often the window is painted. */
 shaped(model=this.model()){
  const range=model?.range,sound=this.sound??soundFromColumns(this.waveform?.peaks,range?.fullSec??this.waveform?.durationSec);if(!sound)return null;
  const start=range?range.startSec/range.fullSec:0,end=range?range.endSec/range.fullSec:1,shape=shapeOf(name=>this.value(name)),beatSec=60/(this.deps.tempo?.().bpm||120),key=JSON.stringify([start,end,shape,beatSec]);
  if(this.shape?.sound!==(this.sound??this.waveform?.peaks)||this.shape.key!==key)this.shape={sound:this.sound??this.waveform?.peaks,key,made:shapedSound(sound,{start,end,shape,beatSec}),same:null};
  return this.shape.made;
 }
 async loadFile(file){
  const channel=this.deps.getChannel(this.channelId);if(!file||!channel)return;if(!this.editable()){this.status('Save this pattern in Freestyle before changing its channels.');return;}
  this.status(`Loading ${file.name}…`);try{await this.deps.uploadSample(channel,file);this.status('');}catch(error){this.status(error?.message||'The sample was not loaded.');}
 }


 // -------------------------------------------------------------- input
 bind(){
  const dialog=this.dialog,root=this.$('.sampler-window'),header=dialog.querySelector('header'),on=(selector,type,fn,options)=>this.$(selector)?.addEventListener(type,fn,options);
  header.querySelector('.sw-arrow').onclick=event=>this.deps.channelMenu?.({clientX:0,clientY:0,anchor:event.currentTarget,currentTarget:event.currentTarget,target:event.currentTarget,preventDefault(){},stopPropagation(){}},this.channelId);
  header.querySelector('.sw-fold').onclick=()=>{dialog.classList.toggle('folded');};
  for(const node of this.$$('[data-set]'))node.onclick=()=>{this.tabs[node.dataset.set]=node.dataset.value;this.paint();};
  for(const node of this.$$('[data-knob]'))this.bindKnob(node);
  for(const node of this.$$('[data-number]'))this.bindNumber(node);
  const use=(state,run)=>{if(!state?.ready){this.deps.hint?.(state?.why||'');return;}run(state);};
  for(const node of this.$$('[data-led]'))node.onclick=()=>use(this.ledState(this.named(node.dataset.led)),state=>this.save(state.change()));
  this.$('[data-led="env.@.enabled"]').addEventListener('contextmenu',event=>{event.preventDefault();event.stopPropagation();const model=this.model();if(this.tabs.target==='volume'&&this.editable())this.deps.menu(event,playbackModeItems(model.mode,mode=>this.save([['samplePlaybackMode',mode]])));});
  for(const node of this.$$('[data-select]'))node.onclick=()=>use(this.selectState(node.dataset.select),state=>this.openMenu(node,state.items));
  for(const node of this.$$('[data-choice]'))node.onclick=()=>{const name=this.named(node.dataset.choice);use(this.selectState(name),state=>state.plays.has(node.dataset.value)?this.save([[name,node.dataset.value]]):this.deps.hint?.(NEEDS_ENGINE));};
  const actions={
   load:()=>this.$('.sw-upload').click(),
   project:node=>{const channel=this.deps.getChannel(this.channelId),samples=channel?this.deps.samples(channel):[];this.openMenu(node,samples.length?samples.map(sample=>({label:sample.name,run:()=>this.deps.useSample(channel,sample)})):[{label:'No other samples in this project',disabled:true}]);},
   whole:()=>{const full=this.model()?.full;if(full)this.save([['range',rangeFromTurns({start:0,length:1},full)],...this.engine().has('pitch')?[['pitch',0]]:[]],'Sample settings');},
   cutSelf:()=>{const pairs=this.cutSelfState().change();if(pairs)this.save(pairs,'Cut itself');},
   resetRoot:()=>this.save([['rootPitch',60],...this.engine().has('key.low')&&this.engine().has('key.high')?[['key.low',0],['key.high',127]]:[]],'Reset root note'),
   bigKeys:()=>{const middle=(this.keysLeft+271)/this.whiteKey;this.whiteKey=this.whiteKey===KEYS.small?KEYS.large:KEYS.small;this.drawKeys(middle*this.whiteKey-271);this.paint();},
   presets:node=>this.presetMenu(node,'envelope',`env.${this.tabs.target}`),echoPresets:node=>this.presetMenu(node,'echo','echo')
  };
  for(const node of this.$$('[data-action]'))node.onclick=()=>actions[node.dataset.action](node);
  on('.sw-upload','change',event=>{const file=event.target.files?.[0];event.target.value='';this.loadFile(file);});
  const wave=this.$('.sw-wave'),marks=this.$('.sw-marks');wave.addEventListener('pointerdown',event=>{if(event.button===0&&!event.target.closest('[data-mark]'))this.play();});wave.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();this.play();}});
  wave.addEventListener('wheel',event=>{event.preventDefault();const rect=wave.getBoundingClientRect();if(Math.abs(event.deltaX)>Math.abs(event.deltaY))this.scroll(event.deltaX/rect.width);else this.zoomAt(clamp((event.clientX-rect.left)/rect.width,0,1),Math.exp(event.deltaY*.004));},{passive:false});
  this.drag(marks,event=>{const name=event.target.closest('[data-mark]')?.dataset.mark,state=name&&this.knob(name);if(!state?.ready)return null;const from=this.value(name),x=event.clientX;return{name,label:state.label,move:moved=>this.preview(this.loopSafe(name,clamp(from+(moved.clientX-x)/WAVE.width*(this.zoom.to-this.zoom.from),0,1),moved.shiftKey))};});
  root.addEventListener('dragover',event=>{if([...event.dataTransfer?.types||[]].includes('Files')){event.preventDefault();event.stopPropagation();wave.classList.add('drop');}});root.addEventListener('dragleave',()=>wave.classList.remove('drop'));
  root.addEventListener('drop',event=>{wave.classList.remove('drop');const file=event.dataTransfer?.files?.[0];if(!file)return;event.preventDefault();event.stopPropagation();this.loadFile(file);});
  for(const node of this.$$('[data-scroll]'))node.onclick=()=>this.scroll(Number(node.dataset.scroll)*.25);
  this.follow(this.$('.sw-strip>div'),(event,rect)=>{const size=this.zoom.to-this.zoom.from,from=clamp((event.clientX-rect.left)/rect.width-size/2,0,1-size);this.zoom={from,to:from+size};this.paint();});
  // Points of the envelope: sideways a time, up and down the sustain level.
  this.drag(this.$('[data-graph="envelope"]'),event=>{
   const point=event.target.dataset?.point;if(!point)return null;const name=`env.${this.tabs.target}.${point}Sec`,state=this.knob(name);if(!state?.ready){this.refuse(state);return null;}
   const value=key=>this.value(`env.${this.tabs.target}.${key}`),{unit}=envelopePath(value,GRAPH.envelope),level=value('sustain'),{clientX:x,clientY:y}=event;
   return{name,label:'Envelope',move:moved=>{const sustain=clamp(level-(moved.clientY-y)/(GRAPH.envelope.height-4),0,1),fall=at=>point==='decay'?Math.max(.05,1-at):1,pairs=state.change(clamp((state.turn*fall(level)+(moved.clientX-x)/unit)/fall(sustain),0,1));if(point==='decay'&&this.engine().has(`env.${this.tabs.target}.sustain`))pairs.push([`env.${this.tabs.target}.sustain`,sustain]);this.preview(pairs);this.deps.hint?.(`${this.knob(name).label}: ${this.knob(name).text}`);}};
  });
  this.bindKeys();
 }
 openMenu(anchor,items){this.deps.menu({clientX:0,clientY:0,anchor,currentTarget:anchor,target:anchor,preventDefault(){},stopPropagation(){}},items);}
 refuse(state){if(state?.why)this.deps.hint?.(`${state.label}: ${state.why}`);}
 /** A gesture on part of an element: `start(event)` returns {name,label,move(event)} or null. Escape gives the old value back. */
 drag(element,start){
  element.addEventListener('pointerdown',event=>{
   if(event.button!==0||this.gesture)return;const own=start(event);if(!own)return;event.preventDefault();event.stopPropagation();element.setPointerCapture?.(event.pointerId);this.gesture={channelId:this.channelId,name:own.name,label:own.label,pointerId:event.pointerId};
   const mine=event=>this.gesture?.pointerId===event.pointerId,move=event=>{if(mine(event))own.move(event);},stop=save=>event=>{if(!mine(event))return;off();save?this.finishGesture():this.cancelGesture();},up=stop(true),lost=stop(false),key=event=>{if(event.key!=='Escape')return;event.preventDefault();event.stopPropagation();off();this.cancelGesture();};
   const view=element.ownerDocument.defaultView,off=()=>{element.removeEventListener('pointermove',move);element.removeEventListener('pointerup',up);element.removeEventListener('pointercancel',lost);view?.removeEventListener('keydown',key,true);};
   element.addEventListener('pointermove',move);element.addEventListener('pointerup',up);element.addEventListener('pointercancel',lost);view?.addEventListener('keydown',key,true);
  });
 }
 /** A scroll bar: calls `to(event, its box)` on press and while dragging. */
 follow(element,to){element.addEventListener('pointerdown',event=>{if(event.button!==0)return;element.setPointerCapture?.(event.pointerId);const move=moved=>to(moved,element.getBoundingClientRect()),stop=()=>{element.removeEventListener('pointermove',move);element.removeEventListener('pointerup',stop);element.removeEventListener('pointercancel',stop);};move(event);element.addEventListener('pointermove',move);element.addEventListener('pointerup',stop);element.addEventListener('pointercancel',stop);});}
 /** Drag up or down, sliders sideways (Ctrl: fine, Shift: both loop ends), wheel, arrow keys, double-click or Alt-click to reset, right-click for reset and note lengths. */
 bindKnob(node){
  const travel=Number(node.dataset.travel)||0,get=()=>this.knob(this.named(node.dataset.knob)),say=()=>{const state=get();this.deps.hint?.(`${state.label}: ${state.text}`);};
  const nudge=(turn,both)=>{const state=get();if(!state?.ready){this.refuse(state);return;}this.save(state.change(clamp(turn,0,1),both));say();};
  const reset=()=>{const state=get();if(!state?.ready){this.refuse(state);return;}this.gesture=null;this.save(state.reset?.()??state.change(state.rest));};
  node.addEventListener('pointerdown',event=>{
   if(event.button!==0||this.gesture)return;event.preventDefault();node.focus({preventScroll:true});const state=get();if(!state?.ready){this.refuse(state);return;}if(event.altKey){reset();return;}
   node.setPointerCapture?.(event.pointerId);this.gesture={channelId:this.channelId,name:this.named(node.dataset.knob),pointerId:event.pointerId,at:travel?-event.clientX:event.clientY,turn:state.turn};});
  node.addEventListener('pointermove',event=>{const gesture=this.gesture;if(gesture?.pointerId!==event.pointerId)return;const at=travel?-event.clientX:event.clientY,delta=(gesture.at-at)/(travel||FULL_TURN_PX)*(event.ctrlKey?.1:1);if(!delta)return;gesture.at=at;gesture.turn=clamp(gesture.turn+delta,0,1);this.preview(get().change(gesture.turn,event.shiftKey));say();});
  const mine=event=>this.gesture&&this.gesture.pointerId===event.pointerId;
  node.addEventListener('pointerup',event=>{if(mine(event))this.finishGesture();});node.addEventListener('lostpointercapture',event=>{if(mine(event))this.finishGesture();});node.addEventListener('pointercancel',event=>{if(mine(event))this.cancelGesture();});
  node.addEventListener('dblclick',event=>{event.preventDefault();reset();});
  node.addEventListener('wheel',event=>{event.preventDefault();const state=get();if(!event.deltaY||!state)return;nudge(state.turn-Math.sign(event.deltaY)*state.step,event.shiftKey);},{passive:false});
  node.addEventListener('keydown',event=>{const state=get(),turn={ArrowUp:state?.turn+state?.step,ArrowRight:state?.turn+state?.step,ArrowDown:state?.turn-state?.step,ArrowLeft:state?.turn-state?.step,Home:0,End:1}[event.key];if(event.key==='Escape'&&this.gesture){event.preventDefault();event.stopPropagation();this.cancelGesture();return;}if(turn===undefined||event.metaKey)return;event.preventDefault();event.stopPropagation();nudge(turn,event.shiftKey);});
  node.addEventListener('contextmenu',event=>{event.preventDefault();event.stopPropagation();const state=get();if(!state)return;const own=state.own?.map(item=>item&&{label:item.label,disabled:!state.ready||item.disabled,title:state.why||item.title,run:()=>this.save(item.pairs)});this.deps.menu(event,[...own?[...own,null]:[],{label:'Reset',disabled:!state.ready,title:state.why||'',run:reset},...state.set?[{label:'Set',disabled:!state.ready,submenu:state.set.map(item=>({label:item.label,run:()=>this.save(item.pairs)}))}]:[]]);});
 }
 bindNumber(node){
  const name=node.dataset.number;let drag=null;const apply=delta=>{const state=this.numberState(name);if(!state?.ready){this.refuse(state);return;}const change=state.step(delta);if(change)this.save(change);else this.paint();this.deps.hint?.(this.numberState(name).label);};
  node.addEventListener('pointerdown',event=>{if(event.button!==0)return;const state=this.numberState(name);if(!state?.ready){this.refuse(state);return;}event.preventDefault();node.focus({preventScroll:true});node.setPointerCapture?.(event.pointerId);drag={id:event.pointerId,y:event.clientY,moved:false};});
  node.addEventListener('pointermove',event=>{if(drag?.id!==event.pointerId)return;const steps=Math.trunc((drag.y-event.clientY)/NUMBER_STEP_PX);if(!steps)return;drag.y-=steps*NUMBER_STEP_PX;drag.moved=true;apply(steps);});
  node.addEventListener('pointerup',event=>{if(drag?.id!==event.pointerId)return;const moved=drag.moved;drag=null;const items=this.numberState(name)?.items;if(moved)return;if(items)this.openMenu(node,items());else{const rect=node.getBoundingClientRect();if(event.clientX>rect.right-12)apply(event.clientY<rect.top+rect.height/2?1:-1);}});node.addEventListener('pointercancel',()=>{drag=null;});
  node.addEventListener('wheel',event=>{event.preventDefault();if(event.deltaY)apply(-Math.sign(event.deltaY));},{passive:false});
  node.addEventListener('keydown',event=>{const step={ArrowUp:1,ArrowRight:1,ArrowDown:-1,ArrowLeft:-1}[event.key],items=this.numberState(name)?.items;if(step){event.preventDefault();event.stopPropagation();apply(step);}else if(event.key==='Enter'&&items){event.preventDefault();this.openMenu(node,items());}});
 }
 /** Saved settings of an envelope or the echo, by name, in this browser. */
 presetMenu(node,kind,branch){
  const names=Object.keys(ENGINE_CONTROLS).filter(name=>name.startsWith(`${branch}.`)&&this.engine().has(name)),ready=this.editable()&&names.length>0,short=name=>name.slice(branch.length+1),saved=ready?this.deps.presets?.load(kind)??[]:[];
  const use=values=>this.save(names.map(name=>{const control=ENGINE_CONTROLS[name],value=values?.[short(name)];return[name,value!==undefined&&fieldsFor(name,value)?value:control.rest];}),'Load preset');
  this.openMenu(node,[{label:'Default',disabled:!ready,title:ready?'':NEEDS_ENGINE,run:()=>use({})},...saved.length?[null,...saved.map(preset=>({label:preset.name,run:()=>use(preset.values)}))]:[],null,
   {label:'Save preset in this browser…',disabled:!ready,title:ready?'':NEEDS_ENGINE,run:()=>{const values=Object.fromEntries(names.map(name=>[short(name),this.value(name)]));this.deps.askName('Save preset',name=>this.deps.presets.save(kind,[...saved.filter(preset=>preset.name!==name),{name,values}].sort((a,b)=>a.name.localeCompare(b.name))));}},
   ...saved.length?[{label:'Delete preset',submenu:saved.map(preset=>({label:preset.name,run:()=>this.deps.presets.save(kind,saved.filter(other=>other!==preset))}))}]:[]]);
 }
 zoomAt(point,scale){const {from,to}=this.zoom,size=clamp((to-from)*scale,.01,1),center=from+(to-from)*point,start=clamp(center-size*point,0,1-size);this.zoom={from:start,to:start+size};this.paint();}
 scroll(part){const size=this.zoom.to-this.zoom.from,from=clamp(this.zoom.from+part*size,0,1-size);this.zoom={from,to:from+size};this.paint();}


 // -------------------------------------------------------------- preview keyboard
 drawKeys(left){
  const svg=this.$('.sw-keys svg'),width=keyboardWidth(this.whiteKey);svg.setAttribute('viewBox',`0 0 ${width} ${KEYS.height}`);svg.style.width=`${width}px`;svg.innerHTML=keyboardSvg(this.whiteKey,rootNoteName);
  const root=this.model()?.rootPitch??60,start=left??keyLeft(24,this.whiteKey)+8.5,at=keyLeft(root,this.whiteKey),room=542-this.whiteKey;this.scrollKeys(at<start?at:at>start+room?at-room:start);
 }
 scrollKeys(left){const most=keyboardWidth(this.whiteKey)-542;this.keysLeft=clamp(left,0,most);const keys=this.$('.sw-keys svg');if(keys)keys.style.left=`${-this.keysLeft}px`;const thumb=this.$('.sw-key-scroll i');if(thumb)thumb.style.left=`calc((100% - ${KEYS.thumb}px) * ${(this.keysLeft/most).toFixed(4)})`;}
 stopKey(){const held=this.held;this.held=null;held?.stop();this.$('.sw-keys .down')?.classList.remove('down');}
 bindKeys(){
  const keys=this.$('.sw-keys');let drag=null;const where=event=>{const rect=keys.getBoundingClientRect(),y=event.clientY-rect.top;return{y,pitch:keyAt(event.clientX-rect.left+this.keysLeft,clamp(y,0,KEYS.height-1),this.whiteKey)};};
  const press=pitch=>{if(drag.pitch===pitch)return;drag.pitch=pitch;keys.querySelector('.down')?.classList.remove('down');keys.querySelector(`[data-pitch="${pitch}"]`)?.classList.add('down');this.held?.play(pitch);this.deps.hint?.(rootNoteName(pitch));};
  const zoned=()=>this.engine().has('key.low')&&this.engine().has('key.high');
  keys.addEventListener('pointerdown',event=>{
   if(event.button!==0||drag||this.gesture)return;event.preventDefault();const {y,pitch}=where(event);
   // The ruler above the keys sets the key zone; the keys play, louder further down.
   if(y<KEYS.ruler){if(!zoned()||!this.editable()){this.deps.hint?.(`Key zone: ${NEEDS_ENGINE}`);return;}drag={id:event.pointerId,from:pitch};this.gesture={channelId:this.channelId,name:'key.low',label:'Key zone',pointerId:event.pointerId};}
   else{drag={id:event.pointerId};const channel=this.channel();this.held=this.deps.playKey(channel,clamp((y-KEYS.ruler)/(KEYS.height-KEYS.ruler),.15,1));press(pitch);}
   keys.setPointerCapture?.(event.pointerId);});
  keys.addEventListener('pointermove',event=>{if(drag?.id!==event.pointerId)return;const {pitch}=where(event);if(drag.from===undefined)press(pitch);else this.preview([['key.low',Math.min(drag.from,pitch)],['key.high',Math.max(drag.from,pitch)]]);});
  const stop=save=>event=>{if(drag?.id!==event.pointerId)return;const zone=drag.from!==undefined;drag=null;this.stopKey();if(zone&&this.gesture)save?this.finishGesture():this.cancelGesture();};
  keys.addEventListener('pointerup',stop(true));keys.addEventListener('pointercancel',stop(false));keys.addEventListener('lostpointercapture',stop(true));
  keys.addEventListener('contextmenu',event=>{event.preventDefault();event.stopPropagation();if(this.editable())this.save([['rootPitch',where(event).pitch]]);});
  keys.addEventListener('keydown',event=>{const step={ArrowRight:1,ArrowUp:1,ArrowLeft:-1,ArrowDown:-1}[event.key];if(!step||!this.editable())return;event.preventDefault();event.stopPropagation();this.save([['rootPitch',clamp(this.model().rootPitch+step,0,127)]]);});
  keys.addEventListener('wheel',event=>{event.preventDefault();this.scrollKeys(this.keysLeft+(Math.abs(event.deltaX)>Math.abs(event.deltaY)?event.deltaX:event.deltaY));},{passive:false});
  for(const node of this.$$('[data-keys]'))node.onclick=()=>this.scrollKeys(this.keysLeft+Number(node.dataset.keys)*this.whiteKey*7);
  this.follow(this.$('.sw-key-scroll>div'),(event,rect)=>this.scrollKeys(clamp((event.clientX-rect.left-KEYS.thumb/2)/(rect.width-KEYS.thumb),0,1)*(keyboardWidth(this.whiteKey)-542)));
 }

 // -------------------------------------------------------------- painting
 paint(){if(this.dialog)this.reading(()=>this.paintNow());}
 paintNow(){
  const dialog=this.dialog,channel=this.channel();if(!channel||channel.type!=='sample'){this.frame=null;this.close();return;}
  const model=this.model(),{page,target}=this.tabs;
  // The mode the Envelope switch goes back to: gate or classic, not only hold.
  if(model.modeKnown)this.modes.set(this.channelId,{...this.modes.get(this.channelId),[releaseApplies(model.mode)?'on':'off']:model.mode});
  const number=this.deps.mixerNumber?.(channel)??'-';
  const text=(node,value)=>{if(node.textContent!==value)node.textContent=value;},header=dialog.querySelector('header');text(header.querySelector('strong'),model.name);text(header.querySelector('small'),number==='-'?'(Master)':`(Insert ${number})`);
  for(const tab of this.$$('[data-set]'))tab.setAttribute('aria-selected',String(this.tabs[tab.dataset.set]===tab.dataset.value));
  for(const node of this.$$('.sw-page'))node.hidden=node.dataset.page==='root'?page==='smp':node.dataset.page!==page;
  for(const node of this.$$('[data-shown]')){const [tab,values]=node.dataset.shown.split(':');node.hidden=!values.split(',').includes(this.tabs[tab]);}
  // Only what is in sight, and only what changed: a moving knob repaints in one frame however many settings there are.
  const shown=selector=>this.$$(selector).filter(node=>!node.closest('[hidden]')),changed=(node,...values)=>{const key=values.join('|');if(node.swKey===key)return false;node.swKey=key;return true;};
  const usable=(node,state,title)=>{node.setAttribute('aria-disabled',String(!state.ready));node.classList.toggle('waiting',!!state.why);node.title=state.why?`${title}: ${state.why}`:title;};
  for(const node of shown('[data-knob]')){
   const name=this.named(node.dataset.knob),state=this.knob(name);if(!changed(node,name,state.turn,state.origin,state.text,state.ready,state.why))continue;
   const set=(attribute,value)=>node.setAttribute(attribute,value);set('aria-label',state.label);set('aria-valuemin','0');set('aria-valuemax','100');set('aria-valuenow',String(Math.round(state.turn*100)));set('aria-valuetext',state.text);usable(node,state,state.why?state.label:`${state.label}: ${state.text}`);
   if(node.dataset.travel){const at=state.turn*Number(node.dataset.travel)+9;node.querySelector('b').style.left=`${at}px`;const fill=node.querySelector('.fill'),from=state.origin*Number(node.dataset.travel)+9;fill.style.left=`${Math.min(from,at)}px`;fill.style.width=`${Math.abs(at-from)}px`;continue;}
   const big=Number(node.dataset.dot),[x,y]=big?knobPoint(.075+state.turn*.85,big):knobPoint(state.turn,9.6),dot=node.querySelector('.sw-dot');dot.setAttribute('cx',x.toFixed(2));dot.setAttribute('cy',y.toFixed(2));node.querySelector('.sw-ring')?.setAttribute('d',knobArc(state.origin,state.turn,14.4));
  }
  for(const node of shown('[data-led]')){const state=this.ledState(this.named(node.dataset.led));if(changed(node,state.on,state.ready,state.why)){node.setAttribute('aria-checked',String(state.on));usable(node,state,state.title??node.getAttribute('aria-label'));}}
  for(const node of shown('[data-choice]')){const state=this.selectState(this.named(node.dataset.choice)),on=state.value===node.dataset.value;if(changed(node,on,state.ready,state.why)){node.setAttribute('aria-checked',String(on));usable(node,state,node.getAttribute('aria-label'));}}
  for(const node of shown('[data-select]')){const state=this.selectState(node.dataset.select);if(changed(node,state.text,state.ready,state.why)){node.firstElementChild.textContent=state.text;usable(node,state,node.getAttribute('aria-label'));}}
  for(const node of shown('[data-number]')){const state=this.numberState(node.dataset.number);if(changed(node,state.text,state.label,state.ready,state.why)){node.firstElementChild.textContent=state.text;node.classList.toggle('none',state.text==='---');node.setAttribute('aria-valuetext',state.label);usable(node,state,state.why?node.getAttribute('aria-label'):state.label);}}
  if(page==='smp'){const file=sampleFile(channel.cloudSource,model.name),node=this.$('.sw-file');if(changed(node,file.name,file.ext))node.innerHTML=`${esc(file.name)}<i>${esc(file.ext)}</i>`;this.paintWave(model);this.paintMarks();}
  else{
   if(page==='misc')this.$('[data-action="cutSelf"]').setAttribute('aria-pressed',String(this.cutSelfState().on));else this.paintGraphs(target);
   const low=this.value('key.low'),high=this.value('key.high'),keys=this.$('.sw-keys'),white=this.whiteKey,zone=low>0||high<127;text(this.$('.sw-root'),`Root note: ${rootNoteName(model.rootPitch)}${zone?` / zone: ${rootNoteName(low)} to ${rootNoteName(high)}`:''}`);
   if(changed(keys,model.rootPitch,low,high,white)){
    keys.setAttribute('aria-valuenow',String(model.rootPitch));keys.setAttribute('aria-valuetext',rootNoteName(model.rootPitch));keys.querySelector('.root')?.classList.remove('root');keys.querySelector(`[data-pitch="${model.rootPitch}"]`)?.classList.add('root');
    const [left,right]=keys.querySelectorAll('.outside'),end=high>=127?keyboardWidth(white):keyLeft(high+1,white);left.setAttribute('width',Math.max(0,keyLeft(low,white)).toFixed(2));right.setAttribute('x',end.toFixed(2));right.setAttribute('width',Math.max(0,keyboardWidth(white)-end).toFixed(2));
   }
  }
 }
 paintGraphs(target){
  const lfo=this.$('[data-graph="lfo"]'),of=key=>this.value(`lfo.${target}.${key}`),wave=lfoPath({shape:of('shape'),delaySec:of('delaySec'),attackSec:of('attackSec'),amount:of('amount'),periodSec:of('periodSec')},GRAPH.lfo);lfo.querySelector('path').setAttribute('d',wave);lfo.classList.toggle('off',!this.engine().has(`lfo.${target}.amount`));
  if(target==='pan')return;const graph=this.$('[data-graph="envelope"]'),{line,points}=envelopePath(key=>this.value(`env.${target}.${key}`),GRAPH.envelope);graph.querySelector('path').setAttribute('d',line);graph.classList.toggle('off',!this.value(`env.${target}.enabled`));
  // The same circles stay in place while one of them is dragged.
  const group=graph.querySelector('g');if(!group.childElementCount)group.innerHTML=Object.keys(points).map(name=>`<circle data-point="${name}" r="3.300"/>`).join('');for(const circle of group.children){const [x,y]=points[circle.dataset.point];circle.setAttribute('cx',x.toFixed(1));circle.setAttribute('cy',y.toFixed(1));}
 }
 /** Start offset and loop over the wave; their flags can be dragged. */
 paintMarks(){
  const marks=this.$('.sw-marks'),{from,to}=this.zoom,at=value=>(value-from)/(to-from)*WAVE.width,start=this.value('startOffset'),loop=this.value('loop.enabled')&&!this.value('loop.pingPong'),first=this.value('loop.start'),end=this.value('loop.end'),inner=this.shaped()?.loop?.start??0,key=[start,loop,first,end,from,to,inner].join();if(marks.swKey===key)return;marks.swKey=key;
  // Kept as elements, so a dragged flag stays under the pointer.
  if(!marks.childElementCount)marks.innerHTML='<i class="before"></i><u data-mark="startOffset"><span>Start</span></u><i class="loop"></i><u data-mark="loop.start"><span>Loop</span></u><u data-mark="loop.end"></u><i class="inner"></i><u class="inner"><span>Loop</span></u>';
  const [before,startFlag,region,loopFlag,endFlag,innerRegion,innerFlag]=marks.children,place=(node,x,shown,width)=>{node.hidden=!shown;node.style.left=`${x.toFixed(1)}px`;if(width!==undefined)node.style.width=`${Math.max(0,width).toFixed(1)}px`;};
  place(before,at(0),start>0,at(start)-at(0));place(startFlag,at(start),start>0);place(region,at(first),loop,at(end)-at(first));place(loopFlag,at(first),loop);place(endFlag,at(end),loop);place(innerRegion,at(inner),inner>0,at(1)-at(inner));place(innerFlag,at(inner),inner>0);
 }
 paintWave(model=this.model()){
  const wave=this.$('.sw-wave');if(!wave||!model)return;const note=wave.querySelector('em'),{width,height}=WAVE,made=this.shaped(model);
  note.textContent=this.waveform?.unavailable&&!this.sound?'Freestyle could not draw this sample':'';
  if(this.drawn?.wave===wave&&this.drawn.made===made&&this.drawn.from===this.zoom.from&&this.drawn.to===this.zoom.to)return;this.drawn={wave,made,...this.zoom};
  // Two sides that differ lie on top of each other, each half see-through.
  const sides=made?this.shape.same??=sameSides(made.sides)?made.sides.slice(0,1):made.sides:[],lines=(part,box)=>{const all=outlines(sides,part);return[0,1].map(index=>all[index]?outlinePath(all[index],width,box):'');};
  const [left,right]=lines(this.zoom,height);wave.querySelector('.sw-peak').setAttribute('d',left);wave.querySelector('.sw-mean').setAttribute('d',right);wave.classList.toggle('two-sides',!!right);
  let grid=`<path d="M0 ${height*.245}H${width}M0 ${height*.75}H${width}"/>`;
  if(made&&model.range){const from=made.seconds*this.zoom.from,span=made.seconds*(this.zoom.to-this.zoom.from),step=gridStep(span);for(let at=Math.ceil(from/step+1e-6)*step;at<from+span;at+=step)grid+=`<path d="M${((at-from)/span*width).toFixed(1)} 0V${height}"/>`;}
  wave.querySelector('.sw-grid').innerHTML=grid;
  const strip=this.$('.sw-strip'),view=strip.querySelector('i');strip.querySelector('path').setAttribute('d',lines({columns:544},16).join(''));view.style.left=`${this.zoom.from*100}%`;view.style.width=`${(this.zoom.to-this.zoom.from)*100}%`;strip.classList.toggle('zoomed',this.zoom.to-this.zoom.from<.999);
 }
 /** Called after any project repaint. */
 sync(){
  if(!this.isOpen){if(this.dialog)this.teardown();return;}const saved=this.deps.getChannel(this.channelId);if(!saved){this.close();return;}
  if(saved.audioFileId!==this.waveFile){this.waveFile=saved.audioFileId;this.waveform=null;this.sound=null;this.cursor.stop();this.zoom={from:0,to:1};this.load();}
  this.paint();
 }
}
