import test from 'node:test';
import assert from 'node:assert/strict';
import {CloudMonitor} from './cloud-monitor.js';
import {ChannelSettingsView} from './channel-settings-view.js';
import {CloudLiveControl,liveControlKey,livePatternChannelMessage} from './cloud-live-control.js';
import {ENGINE_CONTROLS,VOLUME,completeSampler,envelopePath,fieldsFor,gridStep,heardFields,lfoPath,liveFields,playableOptions,playbackModeItems,knobArc,knobPoint,rangeFromTurns,rangeTurns,sampleFile,samplerField,tensionLevel,samplerFieldsOf,samplerValue,settingsModel,turnOf,valueAt,withFields,stretchTimeSteps} from './channel-settings.js';
import {ARP_CHORDS,ARP_SCALES} from './arp-chords.js';

test('volume: 100% sits where the window draws it, and every knob value survives a turn there and back',()=>{
 assert.ok(Math.abs(VOLUME.turn(1)-.78125)<1e-9);assert.equal(VOLUME.at(VOLUME.turn(1)),1);assert.equal(VOLUME.at(1),1.815);assert.equal(VOLUME.turn(2),1);assert.equal(VOLUME.at(0),0);assert.match(VOLUME.text(0),/−∞/);
 for(const [name,control]of Object.entries(ENGINE_CONTROLS)){if(control.flag||control.options)continue;assert.ok(Math.abs(valueAt(control,turnOf(control,control.rest))-control.rest)<control.step+1e-9,name);assert.equal(valueAt(control,1),control.max,name);assert.equal(valueAt(control,0),control.min,name);}
});
test('sample start and length: the length knob is a part of what is left, and a full sample clears the range',()=>{
 const full=rangeFromTurns({start:0,length:1},1.2);assert.deepEqual(fieldsFor('range',full),{sampleRange:null});
 const range=rangeFromTurns({start:.5,length:.5},1);assert.ok(Math.abs(range.startSec-.495)<1e-9&&Math.abs(range.endSec-.748)<1e-9);
 const turns=rangeTurns(range);assert.ok(Math.abs(turns.length-.5)<.01);assert.deepEqual(rangeTurns(null),{start:0,length:1});assert.equal(rangeFromTurns({start:0,length:1},null),null);
 const end=rangeFromTurns({start:1,length:0},1);assert.ok(end.endSec-end.startSec>=.0099,'never empty');
});
test('a trimmed sample keeps its full length only when the waveform is known',()=>{
 const channel={name:'Clap',cloudSource:{sampleRange:{offsetSec:.1,durationSec:.2},durationSec:.2}};
 assert.equal(settingsModel(channel).range,null);assert.equal(settingsModel(channel,{durationSec:1}).range.fullSec,1);
});
test('the pitch knob writes nothing but its own setting, and the root note nothing but the root note',()=>{
 assert.equal(settingsModel({cloudSource:{rootPitch:28}}).pitch,0,'a sound recorded at another note starts in the middle');assert.equal(settingsModel({cloudSource:{rootPitch:null}}).rootPitch,60);
 assert.deepEqual(fieldsFor('pitch',3.5,{source:{rootPitch:28}}),{sampler:{pitch:3.5}});assert.equal(fieldsFor('pitch',90),null);assert.deepEqual(fieldsFor('rootPitch',40),{rootPitch:40});
 assert.equal(samplerFieldsOf({fields:['pan']}).has('pitch'),false);assert.equal(samplerFieldsOf({fields:['pitch']}).has('pitch'),true);
});
test('settings the sampler cannot play stay off until the host names them, whatever is stored',()=>{
 assert.equal(samplerFieldsOf(undefined).size,0);assert.deepEqual([...samplerFieldsOf({fields:['pan','nonsense','loop.start']})],['pan','loop.start']);
 assert.deepEqual(samplerField('loop.start',.25),{sampler:{loop:{start:.25}}});assert.equal(samplerField('pan',2),null);assert.equal(samplerField('reverse',1),null);
 assert.equal(samplerValue({sampler:{loop:{start:9}}},'loop.start'),1);assert.equal(samplerValue({},'loop.end'),1);assert.equal(samplerValue({sampler:{declick:'x'}},'declick'),'out');
 assert.deepEqual(withFields({volume:1,sampler:{pan:.5,loop:{start:.1}}},{sampler:{loop:{end:.9}}}),{volume:1,sampler:{pan:.5,loop:{start:.1,end:.9}}});
 assert.deepEqual(withFields({sampleRange:{offsetSec:1,durationSec:1}},{sampleRange:null}),{sampleRange:null});
});
test('drawing: knobs start at the bottom, the grid stays readable',()=>{
 assert.deepEqual(knobPoint(0,10).map(Math.round).map(Math.abs),[0,10]);assert.ok(knobPoint(.25,10)[0]<-9.9,'a quarter turn points left');assert.equal(knobArc(.5,.5,14),'');assert.match(knobArc(0,1,14),/Z$/);
 for(const span of [.02,.66,1.2,30])assert.ok(span/gridStep(span)<=4);
 assert.deepEqual(sampleFile({mimeType:'audio/wav'},'808 Clap'),{name:'808 Clap',ext:'.wav'});assert.deepEqual(sampleFile({filename:'a.b.mp3'},'x'),{name:'a.b',ext:'.mp3'});
});
test('a moving control is sent under flat names, and only what is heard',()=>{
 assert.deepEqual(liveFields({volume:.5,sampleRange:{offsetSec:1,durationSec:2},sampler:{env:{pitch:{amount:.2}},pan:0}}),{volume:.5,sampleRange:{offsetSec:1,durationSec:2},'sampler.env.pitch.amount':.2,'sampler.pan':0});
 assert.deepEqual(heardFields({name:'x',color:'#fff',outputLaneId:null,muted:true}),{muted:true});
});
test('a moving control really leaves the page: through the monitor, on the open control channel',()=>{
 const wire=[],monitor=new CloudMonitor({audio:{}});Object.assign(monitor,{projectId:'project',peer:{connectionState:'connected'},control:{readyState:'open',send:text=>wire.push(JSON.parse(text))}});
 const live=new CloudLiveControl({monitor,getProjectId:()=>'project'}),message=fields=>livePatternChannelMessage({patternId:'a',channelId:'kick',fields});
 assert.equal(live.set(message({volume:.5})),'sent');assert.equal(live.set(message({'sampler.pan':-.5})),'sent');assert.equal(live.stats.dropped,0);
 assert.deepEqual(wire.map(({type,project_id,pattern_id,channel_id,fields,key})=>({type,project_id,pattern_id,channel_id,fields,key})),[{volume:.5},{'sampler.pan':-.5}].map(fields=>({type:'set_pattern_channel',project_id:'project',pattern_id:'a',channel_id:'kick',fields,key:`channel:a:kick:${Object.keys(fields)}`})));assert.ok(wire[1].seq>wire[0].seq);assert.ok(wire.every(item=>item.id));
});
test('the key of a live message stays within 256 characters and still tells controls apart',()=>{
 const envelope=target=>Object.fromEntries(Object.keys(ENGINE_CONTROLS).filter(name=>name.startsWith(`env.${target}.`)).map(name=>[`sampler.${name}`,0])),keyOf=fields=>liveControlKey(livePatternChannelMessage({patternId:'p'.repeat(128),channelId:'c'.repeat(128),fields}));
 const keys=[envelope('volume'),envelope('pitch'),{volume:1},{'sampler.pan':0}].map(keyOf);assert.ok(keys.every(key=>key.length<=256));assert.equal(new Set(keys).size,4);assert.equal(keyOf(envelope('volume')),keys[0]);
});
test('one turn saves and takes back every setting it moved, also the loop marker Shift moved with it',()=>{
 const sent=[],view=Object.assign(Object.create(ChannelSettingsView.prototype),{channelId:'kick',gesture:{channelId:'kick'},fields:pairs=>({sampler:{loop:Object.fromEntries(pairs.map(([name,value])=>[name.slice(5),value]))}}),paint(){},deps:{getChannel:id=>({id}),live:(channel,fields)=>{sent.push(fields);return true;}}});
 view.preview([['loop.start',.1],['loop.end',.9]]);view.preview([['loop.start',.2]]);assert.deepEqual(view.gesture.pairs,[['loop.start',.2],['loop.end',.9]]);assert.deepEqual(sent.at(-1),{'sampler.loop.start':.2,'sampler.loop.end':.9});
 view.takeBack(view.gesture,[]);assert.deepEqual(sent.at(-1),{'sampler.loop.start':null,'sampler.loop.end':null});
});
test('a value that waits under another key never follows a newer one',()=>{
 const sent=[],timers=[],peer={connectionState:'connected'},control={readyState:'open'},live=new CloudLiveControl({monitor:{projectId:'p',generation:1,peer,control,sendControl:message=>{sent.push(message.fields);return{};}},now:()=>0,setTimer:fn=>timers.push(fn),clearTimer(){}}),set=fields=>live.set(livePatternChannelMessage({patternId:'a',channelId:'kick',fields}));
 set({start:1});set({start:2});set({start:3,end:9});for(const run of timers)run();assert.deepEqual(sent,[{start:1},{start:3,end:9}]);
});
test('a cancelled change is taken back with null, so that every pattern plays its own saved value again',()=>{
 const sent=[],view={deps:{getChannel:id=>({id}),live:(channel,fields,options)=>sent.push([channel.id,fields,options])}},back=(change,others=[])=>{sent.length=0;ChannelSettingsView.prototype.takeBack.call(view,{channelId:'kick',heard:true,...change},others);return sent;};
 assert.deepEqual(back({fields:{volume:.5,rootPitch:64,name:'x',sampler:{pan:.3}}}),[['kick',{volume:null,rootPitch:null,'sampler.pan':null},{last:true}]]);
 assert.deepEqual(back({fields:{volume:.5}},[{channelId:'kick',heard:true,fields:{volume:.7}},{channelId:'hat',heard:true,fields:{volume:.1}},null]),[['kick',{volume:.7},{last:true}]],'a change still on its way stays');
 assert.deepEqual(back({fields:{volume:.5},heard:false}),[],'never heard, nothing to take back');
});
test('an envelope is saved with all its settings, others stay as they are',()=>{
 const plays=new Set(['pan','env.volume.enabled','env.volume.attackSec','env.volume.sustain','env.pitch.sustain','lfo.volume.amount']),changed={env:{volume:{enabled:true}}};
 assert.deepEqual(completeSampler({env:{volume:{enabled:true,sustain:.7}}},changed,plays),{env:{volume:{enabled:true,sustain:.7,attackSec:.463}}});
 const sampler={pan:.2};assert.equal(completeSampler(sampler,{pan:.2},plays),sampler);
});
test('the envelope is drawn like its knobs: the decay ends at the sustain level, and all of it stays in the box',()=>{
 const rest=name=>ENGINE_CONTROLS[`env.volume.${name}`].rest,{points}=envelopePath(rest,{width:273,height:84});
 for(const [name,x]of Object.entries({delay:2,attack:29,hold:57,decay:82,release:110}))assert.ok(Math.abs(points[name][0]-x)<1,name);assert.ok(Math.abs(points.decay[1]-50.8)<.1);
 const long=envelopePath(name=>/Sec$/.test(name)?64:0,{width:273,height:84});assert.ok(long.points.release[0]<=273);
 assert.equal(new Set(lfoPath({shape:'sine',delaySec:0,attackSec:0,amount:0,periodSec:.5},{width:20,height:10}).match(/ [\d.]+/g)).size,1,'no amount, a flat line');
});
test('knob scales match what the original program rendered',()=>{
 const near=(a,b,part,what)=>assert.ok(Math.abs(a-b)<=b*part,`${what}: ${a} instead of ${b}`),time=ENGINE_CONTROLS['env.volume.attackSec'];
 for(const [turn,gain]of[[2500/12800,.0597],[5000/12800,.1553],[1,1]])near(VOLUME.at(turn)/VOLUME.at(1),gain,.01,'volume');
 for(const [raw,sec]of[[20000,.4688],[30000,1.4532],[45000,7.2918],[65536,64]])near(valueAt(time,raw/65536),sec,.015,'envelope time');
 for(const [raw,ticks]of[[1024,24],[1200,43],[1350,70]])near(valueAt(ENGINE_CONTROLS['arp.timeBeats'],(raw-447)/1000)*96,ticks,.03,'arpeggiator time');
 for(const [part,tension,level]of[[.5,-1,.0382],[.5,-.5,.2514],[.25,-.25,.1982],[.5,.5,.7486],[.1,1,.4764]])near(tensionLevel(part,tension),level,.005,'tension');
});
test('a menu offers only what the engine plays',()=>{
 assert.equal(playableOptions({fields:['stretch.mode']},'stretch.mode').size,12);assert.deepEqual([...playableOptions({options:{'stretch.mode':['resample']}},'stretch.mode')],['resample']);
});
test('the stretch and chord menus hold every option once, in the original order',()=>{
 for(const [name,size,first]of[['stretch.mode',12,['resample','stretch','stretch_pro','e3_generic']],['arp.chord',91,['auto','auto_sustain','none','major','sus2']]]){
  const {options,menu,rest}=ENGINE_CONTROLS[name],keys=menu.filter(item=>typeof item==='string');assert.equal(options.length,size);assert.deepEqual([...keys].sort(),options.map(([key])=>key).sort());assert.equal(new Set(keys).size,size);assert.deepEqual(keys.slice(0,first.length),first);assert.ok(keys.includes(rest));
 }
 const chord=name=>[...ARP_CHORDS,...ARP_SCALES].find(row=>row?.[0]===name)[2];assert.deepEqual(chord('m7b5'),[0,3,6,10]);assert.deepEqual(chord('13b5b9'),[0,4,6,10,13,21]);assert.deepEqual(chord('scale_minor_harmonic'),[0,2,3,5,7,8,11]);
});
test('the Time knob counts beats: straight to 48 bars, its menu follows tempo and bar length',()=>{
 const time=ENGINE_CONTROLS['stretch.timeBeats'];assert.equal(valueAt(time,1/3),64);assert.equal(valueAt(time,0),0);assert.equal(time.text(0),'(none)');assert.equal(time.text(8),'8 beats (2 bars)');
 const steps=Object.fromEntries(stretchTimeSteps({bpm:90,partSec:2,beatsPerBar:3}).filter(Boolean));assert.equal(steps['Project tempo'],3);assert.equal(steps['4 bars'],12);assert.equal(steps['(none)'],0);assert.equal(stretchTimeSteps({bpm:90,partSec:null})[1][1],null);
 assert.equal(samplerField('stretch.timeBeats',193),null);assert.deepEqual(samplerField('stretch.timeBeats',2),{sampler:{stretch:{timeBeats:2}}});
});
test('every playback mode can be chosen, and the present one is ticked however it is spelled',()=>{
 let chosen=null;const items=playbackModeItems('one_shot',mode=>chosen=mode);assert.deepEqual(items.map(item=>item.checked),[true,false,false,false,false]);items[2].run();assert.equal(chosen,'gate');
});

test('the picture follows every setting at once, from the sound itself when it is there',()=>{
 const flat=Float32Array.from({length:4410},(_,i)=>i%2?-.5:.5),channel={id:'c',type:'sample',name:'Kick',audioFileId:'a',cloudSource:{durationSec:.1,sampler:{}}};
 const view=new ChannelSettingsView({getChannel:()=>channel,editable:()=>true,capability:()=>({fields:['fadeIn','crossfade','stretch.pitchCents','stretch.mode'],options:{'stretch.mode':['resample','auto']}}),tempo:()=>({bpm:120})});
 view.channelId='c';view.waveform={durationSec:.1,peaks:new Array(64).fill(.5)};const loud=(made,part)=>Math.abs(made.sides[0][Math.floor(part*(made.sides[0].length-1))]);
 const stored=view.shaped();assert.equal(view.shaped(),stored,'the same settings are not worked out twice');assert.ok(loud(stored,0)>.4);
 view.sound={sides:[flat],rate:44100};const real=view.shaped();assert.equal(real.sides[0].length,4410);
 view.gesture={channelId:'c',fields:{sampler:{fadeIn:1}}};const turning=view.shaped();assert.notEqual(turning,real);assert.ok(loud(turning,0)<.01&&loud(turning,1)>.45,'while the knob is still held');
 view.gesture={channelId:'c',fields:{sampler:{crossfade:.5}}};assert.ok(Math.abs(view.shaped().loop.start-.25)<.001);
});
test('turning the stretch pitch leaves Resample when the engine can, and only then',()=>{
 const channel={id:'c',type:'sample',name:'Kick',audioFileId:'a',cloudSource:{durationSec:1,sampler:{}}},options={'stretch.mode':['resample','auto']},view=new ChannelSettingsView({getChannel:()=>channel,editable:()=>true,capability:()=>({fields:['stretch.pitchCents','stretch.mode'],options}),tempo:()=>({bpm:120})});view.channelId='c';
 assert.deepEqual(view.knob('stretch.pitchCents').change(1),[['stretch.pitchCents',1200],['stretch.mode','auto']]);
 channel.cloudSource.sampler={stretch:{mode:'auto'}};assert.deepEqual(view.knob('stretch.pitchCents').change(1),[['stretch.pitchCents',1200]]);
 channel.cloudSource.sampler={};options['stretch.mode']=['resample'];assert.deepEqual(view.knob('stretch.pitchCents').change(1),[['stretch.pitchCents',1200]]);
});
