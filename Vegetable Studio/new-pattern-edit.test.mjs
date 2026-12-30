import test from 'node:test';
import assert from 'node:assert/strict';
import {rebaseLocalEdits} from './cloud-edit-rebase.js';

const fresh={id:'local-1',name:'Pattern 2',bars:1,steps:{},notes:{}},base={patterns:[fresh],clips:[],selectedPattern:'local-1'},saved={patterns:[{...fresh,id:'saved-1',cloudId:'saved-1'}],clips:[],selectedPattern:'saved-1'},ids={patterns:{'local-1':'saved-1'}};
const edited=change=>({...base,patterns:[{...fresh,...change}]});
test('a new pattern whose length and name change while it is saved keeps both, under its saved id',()=>{
 const out=rebaseLocalEdits(edited({bars:2,name:'Beat'}),base,saved,ids);assert.equal(out.patterns.length,1);assert.deepEqual(out.patterns[0],{...fresh,id:'saved-1',cloudId:'saved-1',bars:2,name:'Beat'});assert.equal(out.selectedPattern,'saved-1');
});
test('a score entered in that moment names sources that were replaced, so it is not guessed',()=>assert.throws(()=>rebaseLocalEdits(edited({steps:{kick:[true]}}),base,saved,ids),{code:'edit_rebase_conflict'}));
test('without the id Freestyle gave it, nothing is carried over',()=>assert.throws(()=>rebaseLocalEdits(edited({bars:2}),base,saved,{}),{code:'edit_rebase_conflict'}));
