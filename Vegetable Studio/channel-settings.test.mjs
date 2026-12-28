import test from 'node:test';
import assert from 'node:assert/strict';
import {ENGINE_CONTROLS,VOLUME,fieldsFor,gridStep,knobArc,knobPoint,rangeFromTurns,rangeTurns,sampleFile,samplerField,samplerFieldsOf,samplerValue,settingsModel,turnOf,valueAt,wavePaths,withFields} from './channel-settings.js';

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
test('drawing: knobs start at the bottom, the wave keeps its loudest peak, the grid stays readable',()=>{
 assert.deepEqual(knobPoint(0,10).map(Math.round).map(Math.abs),[0,10]);assert.ok(knobPoint(.25,10)[0]<-9.9,'a quarter turn points left');assert.equal(knobArc(.5,.5,14),'');assert.match(knobArc(0,1,14),/Z$/);
 const peaks=Array(100).fill(.1);peaks[50]=1;const paths=wavePaths(peaks,{width:20,height:10,columns:10});assert.match(paths.peak,/ 0L/,'the loud peak reaches the top');assert.equal(wavePaths([],{}),null);
 for(const span of [.02,.66,1.2,30])assert.ok(span/gridStep(span)<=4);
 assert.deepEqual(sampleFile({mimeType:'audio/wav'},'808 Clap'),{name:'808 Clap',ext:'.wav'});assert.deepEqual(sampleFile({filename:'a.b.mp3'},'x'),{name:'a.b',ext:'.mp3'});
});
