import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const line=readFileSync(new URL('./app.js',import.meta.url),'utf8').split('\n').find(row=>row.startsWith('function renderHistoryControls('));
function draw({ready,busy}){
 const buttons=Object.fromEntries(['#undo','#redo','#piano-undo'].map(id=>[id,{disabled:null,setAttribute(name,value){this[name]=value;}}]));
 new Function('engine','historyFeedbackBusy','$',`${line}\nrenderHistoryControls();`)({ready},()=>busy,id=>buttons[id]);return Object.values(buttons);
}
test('Undo and Redo can be pressed while an earlier step is still being saved',()=>{
 assert.ok(draw({ready:true,busy:true}).every(button=>button.disabled===false&&button['aria-busy']==='true'));
});
test('without an open project they are off',()=>{assert.ok(draw({ready:false,busy:false}).every(button=>button.disabled===true));});
