/** Undo and Redo pressed faster than Freestyle saves: the mixer shows where the presses lead, never a value in between. */
import test from 'node:test';import assert from 'node:assert/strict';
import {createMixerForecast} from './mixer-forecast.js';
const tick=()=>new Promise(done=>setTimeout(done,0)),on=(value,control='gain')=>[{target:{kind:'lane',id:'l'},control,value}];
function rig(){
 const t={project:'p',saved:3,over:null,seen:[],heard:[],gates:[]},see=()=>{const now=t.over??t.saved;if(t.seen.at(-1)!==now)t.seen.push(now);};
 t.forecast=createMixerForecast({keyOf:change=>change.control,show:changes=>{for(const change of changes)t.over=change.value;see();},clear:()=>{t.over=null;see();},scope:()=>t.project});
 // The step from `before` to `after`, saved as in the views: a step that is written shows its value only when no press is waiting.
 t.step=(before,after)=>{const to=direction=>direction==='undo'?before:after;return t.forecast.step({values:direction=>on(to(direction)),hear:()=>t.heard.push(t.over??t.saved),
  apply:async direction=>{if(!t.forecast.covers('gain')){t.over=to(direction);see();}await new Promise((done,no)=>t.gates.push(error=>error?no(error):done()));t.saved=to(direction);if(!t.forecast.covers('gain')){t.over=null;see();}}});};
 t.open=async error=>{t.gates.shift()(error);await tick();};return t;
}
test('Undo, Undo, Redo: each shows at once, and saving them shows nothing in between',async()=>{
 const t=rig(),one=t.step(1,2),two=t.step(2,3);two.previewUi('undo');one.previewUi('undo');one.previewUi('redo');assert.deepEqual(t.seen,[2,1,2]);assert.deepEqual(t.heard,[2,1,2]);
 for(const run of [two.undo,one.undo,one.redo]){const saving=run();await tick();await t.open();await saving;}
 assert.deepEqual(t.seen,[2,1,2]);assert.equal(t.saved,2);assert.equal(t.over,null);assert.equal(t.forecast.covers('gain'),false);assert.equal(t.forecast.value('gain'),undefined);
});
test('the first one is refused: the presses behind it are taken back, newest first, to what is saved',async()=>{
 const t=rig(),one=t.step(1,2),two=t.step(2,3),back=[two.previewUi('undo'),one.previewUi('undo')],failed=assert.rejects(two.undo(),/refused/);await tick();await t.open(new Error('refused'));await failed;
 for(const revert of back.reverse())revert();assert.deepEqual([t.over,t.saved,t.seen.at(-1)],[null,3,3]);assert.equal(t.forecast.covers('gain'),false);assert.equal(t.heard.at(-1),3,'and that is what plays');
});
test('an Undo without a preview does not end the one of the Redo after it',async()=>{
 const t=rig(),step=t.step(2,3),undo=step.undo();await tick();assert.equal(t.over,2);step.previewUi('redo');assert.equal(t.over,3);await t.open();await undo;assert.equal(t.over,3,'the Redo still waits');
 const redo=step.redo();await tick();await t.open();await redo;assert.deepEqual([t.over,t.saved],[null,3]);assert.deepEqual(t.seen,[2,3]);
});
test('two controls do not touch each other, and a step of several ends them all',()=>{
 const shown={},forecast=createMixerForecast({keyOf:change=>change.control,show:changes=>{for(const change of changes)shown[change.control]=change.value;},clear:changes=>{for(const change of changes)delete shown[change.control];}});
 const both=forecast.add([...on(true,'mute'),...on(false,'solo')]),mute=forecast.add(on(false,'mute'));assert.deepEqual(shown,{mute:false,solo:false});both();assert.deepEqual(shown,{mute:false});both();mute();assert.deepEqual(shown,{});
});
test('another project ends what waits; an old press that is saved then ends nothing of the new one',async()=>{
 const t=rig(),old=t.step(2,3),end=old.previewUi('undo');const saving=old.undo();await tick();t.project='q';assert.equal(t.forecast.covers('gain'),false);assert.equal(t.over,null);
 const fresh=t.step(7,8);fresh.previewUi('undo');assert.equal(t.over,7);await t.open();await saving;end();assert.equal(t.over,7);assert.equal(t.forecast.value('gain'),7);
});
