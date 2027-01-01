/** The wheel on a band of the EQ is one turn: saved when it rests, before Undo and Redo, and when the window closes. */
import test from 'node:test';import assert from 'node:assert/strict';
import {EqEditorView} from './eq-editor.js';
import {finishTurns} from './knob-turns.js';
function setup(){
 const saved=[],controller=Object.assign(new EventTarget(),{band:index=>({band:index,q:1}),commit:async(index,patch)=>{saved.push([index,patch]);}});
 const view=Object.assign(new EqEditorView({controller,document:null}),{paintStatus(){},render(){}});
 return{view,saved,wheel:index=>{if(view.wheelBand!==index)view.wheel.end();view.selected=view.wheelBand=index;view.wheel.step();}};
}
test('Undo right after the wheel: the turn is saved first, once',async()=>{
 const t=setup();t.wheel(2);t.wheel(2);assert.deepEqual(t.saved,[]);finishTurns();assert.deepEqual(t.saved,[[2,{}]]);await new Promise(done=>setTimeout(done,300));assert.equal(t.saved.length,1);
});
test('the wheel goes on over another band, or the window closes: nothing is lost',()=>{
 const t=setup();t.wheel(1);t.wheel(4);assert.deepEqual(t.saved,[[1,{}]]);t.view.destroy();assert.deepEqual(t.saved,[[1,{}],[4,{}]]);
});
test('another control is used before the wheel has rested: the turn of the wheel comes first, on its own band',async()=>{
 const t=setup();t.wheel(1);t.view.selected=3;await t.view.commit({enabled:true});assert.deepEqual(t.saved,[[1,{}],[3,{enabled:true}]]);finishTurns();assert.equal(t.saved.length,2);
});
