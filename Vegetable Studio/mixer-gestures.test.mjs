import test from 'node:test';import assert from 'node:assert/strict';
import {createMixerGestures} from './mixer-gestures.js';import {HeldEdits} from './held-edits.js';import {CloudPatternHistory} from './cloud-pattern-history.js';
const tick=()=>new Promise(done=>setTimeout(done,0));
function setup(){
 const engine={projectId:'p',ready:true,update(){}},held=new HeldEdits({engine,blocked:()=>false,rebase:local=>local});held.show({id:'p',n:0});
 const shown=new Map(),saved=[],gates=[];
 const mixer=createMixerGestures({act:(run,options)=>held.act(run,options),keyOf:change=>change.control,show:changes=>{for(const change of changes)shown.set(change.control,change.value);},clear:changes=>{for(const change of changes)shown.delete(change.control);}});
 const set=(control,before,value)=>mixer.save([{control,value}],[{control,value:before}],info=>{if(info.replaced){saved.push('step '+control+value);return null;}saved.push(control+value);return new Promise(done=>gates.push(done));});
 return{held,shown,saved,mixer,set,async open(){await tick();gates.shift()?.();await tick();await tick();}};
}
test('a fader shows at once and is saved in its turn, before what was done after it',async()=>{
 const t=setup();let clip=false;t.set('gain',1,.5);const move=t.held.act(async()=>{clip=true;},{change:()=>{}});await tick();
 assert.equal(t.shown.get('gain'),.5);assert.deepEqual(t.saved,['gain0.5']);assert.equal(clip,false);await t.open();await move;assert.equal(clip,true);assert.equal(t.shown.has('gain'),false,'now the saved value shows');
});
test('of two values that wait only the newer one is sent, both stay Undo steps',async()=>{
 const t=setup();const first=t.held.act(()=>new Promise(done=>{t.free=done;}));t.set('gain',1,.5);t.set('gain',.5,.2);await tick();assert.equal(t.shown.get('gain'),.2);t.free();await first;await tick();
 assert.deepEqual(t.saved,['step gain0.5','gain0.2']);await t.open();assert.equal(t.shown.size,0);
});
test('Undo before it is saved: the old value shows until the Undo is done, and it takes back the last thing first',async()=>{
 const t=setup();t.held.act(()=>new Promise(done=>{t.free=done;}),{change:()=>{}});t.set('gain',1,.5);assert.equal(t.mixer.waiting('gain'),true);
 const end=t.held.undo();assert.equal(t.shown.get('gain'),1);assert.equal(t.mixer.waiting('gain'),false);await tick();t.free();await tick();await t.open();assert.deepEqual(t.saved,['gain0.5'],'it is saved first, Undo needs it');
 assert.equal(t.shown.get('gain'),1);end();assert.equal(t.shown.has('gain'),false);
});
test('another project ends what still waits',async()=>{
 const t=setup();t.held.act(()=>new Promise(()=>{})).catch(()=>{});const gone=t.set('gain',1,.5);t.held.show({id:'q'});await assert.rejects(gone,{name:'AbortError'});assert.equal(t.shown.size,0);
});
test('a step that keeps its place enters the Undo list where it was made',()=>{
 const project={id:'p',patterns:[],clips:[]},engine={projectId:'p',project,session:{projectId:'p',trackId:'t',contextVersion:1,rawProject:null,addEventListener(){}},pending:null},history=new CloudPatternHistory({engine});
 const step=kind=>({kind,label:kind,undo:async()=>{},redo:async()=>{}}),kinds=()=>history.entries.map(entry=>entry.stepKind);
 history.recordExternalStep(step('a'));const first=history.mark(),second=history.mark();history.recordExternalStep(step('later'));
 history.recordExternalStep({...step('effect 1'),place:first});history.recordExternalStep({...step('effect 2'),place:second});assert.deepEqual(kinds(),['a','effect 1','effect 2','later']);assert.equal(history.index,4);
});
test('0.5, then 0.7, and 0.7 is refused: neither is an Undo step, the saved value shows, and Undo of either knows it',async()=>{
 const engine={projectId:'p',ready:true,update(){}},held=new HeldEdits({engine,blocked:()=>false,rebase:local=>local});held.show({id:'p',n:0});const shown=new Map(),steps=[];
 const mixer=createMixerGestures({act:(run,options)=>held.act(run,options),keyOf:change=>change.control,show:changes=>{for(const change of changes)shown.set(change.control,change.value);},clear:changes=>{for(const change of changes)shown.delete(change.control);}});
 const set=(value,save)=>mixer.save([{control:'gain',value}],[{control:'gain',value:1}],({replaced,later})=>{const saving=replaced?later:save();saving.then(()=>steps.push(value),()=>{});return replaced?null:saving;});
 let free;const first=held.act(()=>new Promise(done=>{free=done;}));set(.5);const last=set(.7,async()=>{throw new Error('refused');}),one=held.undo(),two=held.undo();await tick();free();await first;await assert.rejects(last,/refused/);await tick();
 assert.deepEqual(steps,[]);assert.deepEqual([one.refused(),two.refused()],[true,true]);one();two();assert.equal(shown.size,0);
 set(.5);set(.6);await set(.7,async()=>{});await tick();await tick();assert.deepEqual([...steps].sort(),[.5,.6,.7],'saved: each of the three can be undone');
});
