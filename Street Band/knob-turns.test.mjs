import test from 'node:test';
import assert from 'node:assert/strict';
import {createKnobTurns,turnedValue,restingTurn,finishTurns} from './knob-turns.js';

const tick=(ms=0)=>new Promise(resolve=>setTimeout(resolve,ms));
function setup(){
 const state={presses:0,clock:0,free:true,undo:Promise.resolve(),steps:[]};let number=0;
 const turns=createKnobTurns({presses:()=>state.presses,clock:()=>state.clock,free:()=>state.free,place:async()=>{state.clock++;await state.undo;return{number:++number};}}),controller={},shown=(index=3)=>turnedValue(controller,index),answers=[];
 const save=(before,value,{index=3,send=()=>new Promise(resolve=>answers.push(resolve))}={})=>turns.save({controller,changes:[{index,before,value},{index:9,before:1,value:1}],send,record:step=>{state.steps.push([step.changes.map(change=>change.index).join(),step.changes[0].value,step.place.number].join(':'));}});
 return{state,turns,controller,save,shown,answer:async()=>{answers.shift()();await tick();},press:()=>{state.presses++;return turns.hideLast(state.clock);}};
}
test('the knob shows its value from the start; one step, in its place, when Freestyle has it',async()=>{
 const t=setup(),one=t.save(55,82);assert.equal(t.shown(),82);assert.equal(t.turns.busy,true);await tick();await t.answer();await one;
 assert.deepEqual(t.state.steps,['3:82:1']);assert.equal(t.shown(),undefined);assert.equal(t.turns.busy,false);
});
test('Undo before the save is done shows the earlier value at once, and until it is carried out',async()=>{
 const t=setup(),one=t.save(55,82);await tick();const undo=t.press();assert.equal(t.shown(),55);assert.equal(t.turns.busyBefore(1),true,'it waits for the save');
 await t.answer();await one;assert.equal(t.turns.busyBefore(1),false);assert.equal(undo.refused,false);assert.equal(t.shown(),55);undo.again();assert.equal(t.shown(),undefined);
});
test('Undo, Undo, Redo, Redo while everything is still being saved',async()=>{
 const t=setup(),one=t.save(55,82),two=t.save(82,90);await tick();const presses=[];
 const undo=()=>{const press=t.turns.hideLast(null);presses.push(press);},redo=()=>{const press=t.turns.redoLast();press.at=++t.state.clock;presses.push(press);};
 undo();assert.equal(t.shown(),82);undo();assert.equal(t.shown(),55);redo();assert.equal(t.shown(),82);redo();assert.equal(t.shown(),90);assert.equal(t.turns.redoLast(),false);
 await t.answer();await t.answer();await Promise.all([one,two]);assert.equal(t.shown(),90);for(const press of presses.slice(0,3))press.again();assert.equal(t.shown(),90);presses[3].again();assert.equal(t.shown(),undefined);
});
test('something done later is taken back before the knob',()=>{
 const t=setup();t.save(55,82);assert.equal(t.turns.hideLast(t.state.clock+1),false);assert.equal(t.shown(),82);
});
test('a knob turned after an Undo is saved after that Undo, in order, and keeps its value on the screen',async()=>{
 const t=setup();let undone;t.state.undo=new Promise(resolve=>{undone=resolve;});t.state.free=false;t.state.presses=1;const calls=[],send=name=>async()=>{calls.push(name);};
 const one=t.save(55,60,{send:send('a')}),two=t.save(60,70,{send:send('b')});await tick(5);
 assert.deepEqual(calls,[]);assert.equal(t.shown(),70);assert.equal(t.turns.busyBefore(1),false,'that Undo does not wait for them');assert.equal(t.turns.busyBefore(2),true);
 t.state.free=true;const three=t.save(70,80,{send:send('c')});undone();await Promise.all([one,two,three]);assert.deepEqual(calls,['a','b','c']);assert.equal(t.state.steps.length,3);
});
test('a value Freestyle did not take leaves no step, says so to the Undo, and shows what Freestyle has',async()=>{
 const t=setup();await t.save(55,82,{send:async()=>false});assert.equal(t.shown(),undefined);
 const one=t.save(55,82,{send:async()=>{await tick(5);throw new Error('Refused.');}});const undo=t.press();await assert.rejects(one,/Refused/);assert.equal(undo.refused,true);assert.equal(t.shown(),undefined);assert.deepEqual(t.state.steps,[]);
});
test('a turn back to the same value is no step: Undo passes over it but waits for its save',async()=>{
 const t=setup(),one=t.save(55,55);await tick();assert.equal(t.turns.hideLast(null),false);assert.equal(t.turns.busyBefore(1),true);await t.answer();await one;assert.deepEqual(t.state.steps,[]);
});
test('every window of one plug-in shows the same, and one opened anew while the turn is saved reads it again',async()=>{
 const on=controller=>turnedValue(controller,3)??controller.historyPreviewValues?.get(3);/* what a knob shows */
 const t=setup(),again={},log=[];const leave=t.turns.view({key:'reverb',controller:t.controller,repaint:()=>log.push('first')}),one=t.save(55,82);await tick();leave();
 let read;t.turns.view({key:'reverb',controller:again,repaint:()=>log.push('second'),refresh:()=>new Promise(resolve=>{read=resolve;})});assert.equal(on(again),82);
 const undo=t.press();assert.equal(on(again),55);assert.equal(log.at(-1),'second');undo.again();
 await t.answer();await one;await tick();assert.equal(on(again),55,'kept until its own values are read');read();await tick();assert.equal(on(again),undefined);
 const dialog=t.turns.dialog({controller:t.controller,isOpen:()=>false,repaint:()=>log.push('closed')});log.length=0;dialog.repaint();assert.deepEqual(log,['closed','second']);assert.equal(t.controller.historyPreviewValues,again.historyPreviewValues);
});
test('turned before the settings were read: an Undo step from the start, sent when they are here, with the real value before it',async()=>{
 const t=setup(),change={index:3,before:55,value:82},calls=[];let here;const ready=async()=>{await new Promise(done=>{here=done;});change.before=40;calls.push('read');};
 const one=t.turns.save({controller:t.controller,changes:[change],ready,send:async()=>{calls.push('sent');},record:step=>{t.state.steps.push(step.changes[0].before);}});
 assert.equal(t.shown(),82);await tick();assert.deepEqual(calls,[]);const undo=t.press();assert.ok(undo,'Undo finds it');assert.equal(t.shown(),55);assert.equal(t.turns.busyBefore(1),true);
 here();await one;assert.deepEqual(calls,['read','sent']);assert.deepEqual(t.state.steps,[40]);assert.equal(undo.refused,false);undo.again();assert.equal(t.shown(),undefined);
 const two=t.turns.save({controller:t.controller,changes:[{index:3,before:55,value:60}],ready:async()=>{throw new Error('No answer.');},send:async()=>{calls.push('never');}});await assert.rejects(two,/No answer/);assert.equal(t.shown(),undefined);assert.equal(calls.includes('never'),false);
});
test('Undo and Redo of saved steps in quick succession: the newest value is shown until the last of them has been read again',()=>{
 const t=setup(),shown=()=>t.shown()??t.controller.historyPreviewValues?.get(3);
 const undo=t.turns.hold(t.controller,[[3,55]]);assert.equal(shown(),55);const redo=t.turns.hold(t.controller,[[3,78]]);assert.equal(shown(),78);const again=t.turns.hold(t.controller,[[3,55]]);assert.equal(shown(),55);
 undo();undo();assert.equal(shown(),55,'the first one is done, and has the same value as the last');redo();assert.equal(shown(),55);again();assert.equal(shown(),undefined);
});
test('a turn that is taken back and read again by the other view neither hides the Redo after it nor comes back',async()=>{
 const t=setup(),other={},reads=[];t.turns.view({key:'reverb',controller:t.controller});t.turns.view({key:'reverb',controller:other,refresh:()=>new Promise(resolve=>reads.push(resolve))});const shown=(controller=other)=>turnedValue(controller,3)??controller.historyPreviewValues.get(3);
 const one=t.save(55,78);await tick();const undo=t.press();await t.answer();await one;assert.equal(shown(),55);undo.again();assert.equal(reads.length,1);assert.equal(shown(),55,'until it was read again');
 const redo=t.turns.hold(t.controller,[[3,78]]);assert.equal(shown(),78);reads[0]();await tick();assert.equal(shown(),78);redo();assert.equal(shown(),undefined);
});
test('a step that is pressed while the turn before it is still being undone is shown, and a turn after it covers it',async()=>{
 const t=setup(),shown=()=>t.shown()??t.controller.historyPreviewValues?.get(3),one=t.save(70,78);await tick();const undo=t.press();await t.answer();await one;assert.equal(shown(),70);
 const older=t.turns.hold(t.controller,[[3,55]]);assert.equal(shown(),55);undo.again();assert.equal(shown(),55);
 const two=t.save(55,90);assert.equal(shown(),90);await tick();await t.answer();await two;assert.equal(shown(),90,'not the older step, which is still being read');older();assert.equal(shown(),undefined);
});
test('steps of the wheel are one turn when the hand rests; Undo and Redo end it before they look for the newest change',async({mock:{timers}})=>{
 const done=[],wheel=restingTurn(()=>done.push('wheel'),40),keys=restingTurn(()=>done.push('keys'),40);
 timers.enable({apis:['setTimeout']});wheel.step();timers.tick(25);wheel.step();timers.tick(25);assert.deepEqual(done,[]);assert.equal(wheel.waiting,true);timers.tick(20);assert.deepEqual(done,['wheel']);assert.equal(wheel.waiting,false);timers.reset();
 const t=setup();t.state.clock=1;let saved;const turned=restingTurn(()=>{saved=t.save(20,35);},40);turned.step();finishTurns();assert.equal(t.shown(),35);assert.ok(t.press(),'the turn is what Undo takes back');assert.equal(t.shown(),20);
 keys.step();wheel.step();keys.stop();finishTurns();finishTurns();assert.deepEqual(done,['wheel','wheel']);await tick(60);assert.deepEqual(done,['wheel','wheel'],'not a second time');await tick();await t.answer();await saved;
});
