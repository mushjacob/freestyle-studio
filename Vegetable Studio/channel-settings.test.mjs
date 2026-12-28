import test from 'node:test';
import assert from 'node:assert/strict';
import {ENGINE_CONTROLS,VOLUME,fieldsFor,gridStep,knobArc,knobPoint,ownNote,pitchOf,playbackRate,rangeFromTurns,rangeTurns,retunedEvents,sampleFile,samplerField,samplerFieldsOf,samplerValue,settingsModel,turnOf,valueAt,wavePaths,withFields} from './channel-settings.js';
import {PatternChannelOps} from './pattern-channel-ops.js';
import {CloudSampleAudition} from './cloud-sample-audition.js';
import {normalizeCloudProject,serializeCloudPattern} from './cloud-session.js';

test('volume: 100% sits where the window draws it, and every knob value survives a turn there and back',()=>{
 assert.equal(VOLUME.turn(1),.78125);assert.equal(VOLUME.at(VOLUME.turn(1)),1);assert.equal(VOLUME.at(1),2);assert.equal(VOLUME.at(0),0);assert.match(VOLUME.text(0),/−∞/);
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
test('pitch and root note are two settings: a sound recorded at another note starts at pitch 0',()=>{
 const bass={rootPitch:28};assert.equal(pitchOf(bass),0);assert.equal(playbackRate(bass),1);assert.equal(playbackRate(null),1);assert.equal(ownNote({rootPitch:null}),60);
 const up=fieldsFor('pitch',12,{source:bass});assert.deepEqual(up,{rootPitch:16,sampler:{pitch:12}});assert.equal(pitchOf(up),12);assert.equal(ownNote(up),28);assert.equal(playbackRate(up),2);
 assert.deepEqual(fieldsFor('rootPitch',40,{source:up}),{rootPitch:28,sampler:{pitch:12}});assert.deepEqual(fieldsFor('rootPitch',40,{source:bass}),{rootPitch:40});
 assert.deepEqual(fieldsFor('pitch',40,{source:bass}),{rootPitch:0,sampler:{pitch:28}},'never below the lowest note');assert.equal(fieldsFor('pitch',.5,{source:bass}),null);
});
test('settings the sampler cannot play stay off until the host names them, whatever is stored',()=>{
 assert.equal(samplerFieldsOf(undefined).size,0);assert.deepEqual([...samplerFieldsOf({fields:['pan','nonsense','loop.start']})],['pan','loop.start']);
 assert.deepEqual(samplerField('loop.start',.25),{sampler:{loop:{start:.25}}});assert.equal(samplerField('pan',2),null);assert.equal(samplerField('reverse',1),null);
 assert.equal(samplerValue({sampler:{loop:{start:9}}},'loop.start'),1);assert.equal(samplerValue({},'loop.end'),1);assert.equal(samplerValue({sampler:{declick:'x'}},'declick'),'out');
 assert.deepEqual(withFields({volume:1,sampler:{pan:.5,loop:{start:.1}}},{sampler:{loop:{end:.9}}}),{volume:1,sampler:{pan:.5,loop:{start:.1,end:.9}}});
 assert.deepEqual(withFields({sampleRange:{offsetSec:1,durationSec:1}},{sampleRange:null}),{sampleRange:null});
});
test('drawing: knobs start at the bottom, the wave keeps its loudest peak, the grid stays readable',()=>{
 assert.deepEqual(knobPoint(0,10).map(Math.round).map(Math.abs),[0,10]);assert.ok(knobPoint(.25,10)[0]<-9.9,'a quarter turn points left');assert.equal(knobArc(.5,.5,14),'');assert.match(knobArc(0,1,14),/Z$/);
 const peaks=Array(100).fill(.1);peaks[50]=1;const paths=wavePaths(peaks,{width:20,height:10,columns:10});assert.match(paths.peak,/ 0L/,'the loud peak reaches the top');assert.equal(wavePaths([],{}),null);
 for(const span of [.02,.66,1.2,30])assert.ok(span/gridStep(span)<=4);
 assert.deepEqual(sampleFile({mimeType:'audio/wav'},'808 Clap'),{name:'808 Clap',ext:'.wav'});assert.deepEqual(sampleFile({filename:'a.b.mp3'},'x'),{name:'a.b',ext:'.mp3'});
});

test('every hit follows the pitch knob, and none changes before it is turned',()=>{
 const hit=(id,extra)=>({id,type:'sample',sourceId:'c',tick:0,...extra}),before={rootPitch:28},after=fieldsFor('pitch',12,{source:before});
 const events=[hit('step',{}),hit('drawn',{note:28,pitch:28,rootPitch:28,playbackRate:1,durationTick:96}),hit('high',{note:40,pitch:40,rootPitch:28,playbackRate:2,durationTick:96}),hit('own speed',{note:60,playbackRate:1.5,durationTick:96}),hit('follows',{note:30,durationTick:96}),{...hit('other',{}),sourceId:'x'}];
 const speeds=(list,source)=>list.filter(event=>event.sourceId==='c').map(event=>Number((event.playbackRate??(event.note==null?1:2**((event.note-(event.rootPitch??source.rootPitch))/12))).toFixed(6))),was=speeds(events,before);
 const next=retunedEvents(events,'c',before,after);assert.deepEqual(speeds(next,after),was.map(value=>Number((value*2).toFixed(6))));assert.equal(next[5],events[5]);
 const back=retunedEvents(next,'c',after,before);assert.deepEqual(speeds(back??next,before),was,'and back');
 const more=fieldsFor('pitch',7,{source:after});assert.deepEqual(retunedEvents(next.filter(event=>event.id!=='own speed'),'c',after,more),null,'later turns only move the channel');
 assert.equal(retunedEvents(events.slice(0,1),'c',before,{rootPitch:40}),null,'another root note leaves the steps alone');assert.equal(retunedEvents([{...next[0]}],'c',after,{rootPitch:28,sampler:{pitch:12}})[0].note,40);assert.equal(retunedEvents(undefined,'c',before,after),null);
});
function ops(score){
 const calls=[],client={async call(operationId,request,options){calls.push({operationId,body:request.body,ifMatch:options.ifMatch});if(operationId==='updatePattern')score.events=request.body.pattern.events;else Object.assign(score.sources[0],request.body.channel);
  return{data:{ok:true,timelineRevision:`r${calls.length+1}`,channel:score.sources[0],undo:{op:'update',channel:{rootPitch:null}}}};}};
 const history={beginExternalStep:()=>({}),finishExternalStep(){},failExternalStep(){}};
 return{calls,run:new PatternChannelOps({client,getScope:()=>({projectId:'p'}),read:async()=>{},adopt:()=>true,revision:()=>'r1',savedSources:()=>score.sources,savedScore:()=>score,history})};
}
test('the first pitch change prepares the hits in the same Undo step, guarded by the newest revision',async()=>{
 const score={sources:[{id:'c',kind:'sample'}],events:[{id:'a',type:'sample',sourceId:'c',tick:0}]},{calls,run}=ops(score),tune=pitch=>run.update('pat','c',fieldsFor('pitch',pitch,{source:score.sources[0]}));
 await tune(3);assert.deepEqual(calls.map(call=>[call.operationId,call.ifMatch]),[['updatePattern','"r1"'],['updatePatternChannel','"r2"']]);assert.equal(calls[0].body.pattern.sources.length,1);assert.equal(score.events[0].note,60);assert.equal(score.sources[0].rootPitch,57);
 await tune(5);assert.equal(calls.length,3,'only once');
 await run.update('pat','c',{volume:.5});assert.equal(calls.at(-1).operationId,'updatePatternChannel');
});
test('a new step in a tuned channel is in tune; in any other channel it is a plain hit',()=>{
 const step=source=>{const raw={id:'p',bpm:120,lanes:[],clips:[],placements:[],patterns:[{id:'a',name:'A',ppq:96,bars:1,lengthTicks:384,pattern:{version:1,sources:[{id:'s',kind:'sample',audioFileId:'f',name:'S',...source}],events:[]}}]},project=normalizeCloudProject(raw,{studioApi:true,patterns:{patterns:structuredClone(raw.patterns)}},{projectId:'p',trackId:'t'}),channel=project.channels.find(item=>item.sourceId==='s'),pattern=project.patterns[0];pattern.steps[channel.id]=[true];return serializeCloudPattern(pattern,project).pattern.events[0];};
 assert.equal(step({rootPitch:28}).note,undefined);assert.equal(step({}).note,undefined);assert.equal(step({rootPitch:25,sampler:{pitch:3}}).note,28);
});
test('playing the sample by hand uses the range and pitch the window shows',()=>{
 const sent=[],engine={ready:true,loading:false,projectId:'p',session:{},prepareAudition:()=>true,monitor:{projectId:'p',peer:{connectionState:'connected'},control:{readyState:'open'},sendControl:message=>sent.push(message)}};
 assert.equal(new CloudSampleAudition({engine}).play({volume:.5,cloudRaw:{audioFileId:'f',rootPitch:48,sampler:{pitch:12},sampleRange:{offsetSec:.1,durationSec:.2}}}),true);
 assert.equal(sent[0].playback_rate,2);assert.deepEqual(sent[0].sampleRange,{offsetSec:.1,durationSec:.2});assert.ok(Math.abs(sent[0].gain-.414)<1e-9);
});
