/** Undo and Redo of what is not saved yet: each press shows at once, and nothing in between shows while it is saved. */
import test from 'node:test';import assert from 'node:assert/strict';
import {HeldEdits} from './held-edits.js';import {createMixerGestures} from './mixer-gestures.js';import {createMixerForecast} from './mixer-forecast.js';
const tick=()=>new Promise(done=>setTimeout(done,0)),project=n=>({id:'p',n});
function held(){const t={shown:[]},engine={projectId:'p',ready:true,update(){}};t.held=new HeldEdits({engine,blocked:()=>true,rebase:local=>local,later:()=>0,kind:()=>null,repaint:()=>{t.now=t.held.show(t.saved,t.saved);t.shown.push(t.now.n);}});t.saved=project(0);t.held.show(t.saved);return t;}
test('clips: Undo, Undo, Redo, Redo of two edits that wait',async()=>{
 const t=held();t.held.take(project(1));await tick();t.held.take(project(2));const ends=[t.held.undo(),t.held.undo()];assert.deepEqual(t.shown,[1,0]);ends.push(t.held.redo(),t.held.redo());assert.deepEqual(t.shown,[1,0,1,2]);assert.equal(t.held.redo(),null,'nothing more was taken back');
 const again=t.held.undo();assert.equal(t.shown.at(-1),1,'Undo after Redo is for the same edit again');again();assert.equal(t.shown.at(-1),2);t.shown.length=0;for(const end of ends)end();assert.ok(t.shown.every(n=>n===2),'ending them in order shows nothing in between');
});
test('Undo of an edit that waits, then of a saved one: the first Redo is for the saved one',()=>{
 const t=held();t.held.take(project(3));const end=t.held.undo({older:1});assert.equal(t.held.undo({older:1}),null);t.shown.length=0;assert.equal(t.held.redo(),null);assert.deepEqual(t.shown,[],'not the edit that was taken back first');
 t.held.redo();assert.deepEqual(t.shown,[3]);end();
 const none=held();none.held.take(project(3));none.held.undo({older:0});none.held.undo({older:0});none.shown.length=0;none.held.redo();assert.deepEqual(none.shown,[3],'nothing is saved: the second Undo was one too many');
 const two=held();two.held.take(project(3));two.held.undo({older:1});two.held.undo({older:1});two.held.undo({older:1});assert.equal(two.held.redo(),null);two.shown.length=0;two.held.redo();assert.deepEqual(two.shown,[3],'one saved step is undone once');
 const over=held();over.held.take(project(3));const first=over.held.undo({older:1});over.held.undo({older:1});first();assert.deepEqual(over.held.taken,[],'both are ordinary steps when the edit is saved and undone');
 const other=held();other.held.take(project(3));other.held.undo();other.held.passed();other.held.answered();other.shown.length=0;other.held.redo();assert.deepEqual(other.shown,[3],'a knob was undone and brought back in between');
});
test('a new edit ends Redo, and so does the Undo that is done',async()=>{
 const t=held();t.held.take(project(1));await tick();t.held.undo();t.held.take(project(5));assert.equal(t.held.redo(),null);
 const u=held();u.held.take(project(1));const end=u.held.undo();end();assert.equal(u.held.redo(),null,'it is an ordinary saved step from now on');
});
test('a fader moved three times, nothing saved: every Undo and Redo shows its own value, and saving all of it shows none in between',async()=>{
 const over=new Map(),seen=[],gates=[];let saved=1;const see=()=>{const now=over.has('gain')?over.get('gain'):saved;if(seen.at(-1)!==now)seen.push(now);};
 let mixer;const key=change=>change.control,put=(changes,ok)=>{for(const change of changes)if(ok(key(change)))over.set(key(change),change.value);see();},clear=changes=>{for(const change of changes)if(!mixer.waiting(key(change))&&!forecast.covers(key(change)))over.delete(key(change));see();};
 const forecast=createMixerForecast({keyOf:key,show:changes=>put(changes,name=>!mixer.waiting(name)),clear});
 const engine={projectId:'p',ready:true,update(){}},edits=new HeldEdits({engine,blocked:()=>false,rebase:local=>local});edits.show({id:'p'});
 mixer=createMixerGestures({act:(run,options)=>edits.act(run,options),keyOf:key,show:changes=>put(changes,()=>true),clear,ahead:changes=>forecast.add(changes)});
 const at=value=>[{target:{kind:'lane',id:'l'},control:'gain',value}],steps=[];
 const move=(before,after)=>mixer.save(at(after),at(before),({replaced,later})=>{const step=forecast.step({values:direction=>at(direction==='undo'?before:after),apply:async direction=>{await tick();saved=direction==='undo'?before:after;if(!forecast.covers('gain')&&!mixer.waiting('gain'))over.delete('gain');see();}});
  if(replaced){later.then(()=>steps.push(step));return null;}return new Promise(done=>gates.push(done)).then(()=>{saved=after;steps.push(step);});});
 const moves=[move(1,.8),move(.8,.5),move(.5,.2)];seen.length=0;
 const ends=[edits.undo(),edits.undo(),edits.undo(),edits.redo(),edits.redo()];assert.deepEqual(seen,[.5,.8,1,.8,.5]);
 for(let i=0;i<8;i++){await tick();gates.shift()?.();}await Promise.all(moves);await tick();assert.equal(saved,.2);assert.deepEqual(seen.slice(5),[]);
 const order=steps,line=[[order[2],'undo'],[order[1],'undo'],[order[0],'undo'],[order[0],'redo'],[order[1],'redo']];
 for(const [step,direction]of line){step.previewUi(direction,{running:true});await step[direction]();ends.shift()();}
 assert.deepEqual(seen,[.5,.8,1,.8,.5]);assert.equal(saved,.5);assert.equal(over.size,0);
});
