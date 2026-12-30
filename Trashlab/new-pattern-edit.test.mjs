import test from 'node:test';
import assert from 'node:assert/strict';
import {rebaseLocalEdits} from './cloud-edit-rebase.js';

const fresh={id:'local-1',name:'Pattern 2',bars:1,steps:{},notes:{}},base={patterns:[fresh],clips:[],selectedPattern:'local-1'},saved={patterns:[{...fresh,id:'saved-1',cloudId:'saved-1'}],clips:[],selectedPattern:'saved-1'},ids={patterns:{'local-1':'saved-1'}};
const edited=change=>({...base,patterns:[{...fresh,...change}]});
test('a new pattern whose length and name change while it is saved keeps both, under its saved id',()=>{
 const out=rebaseLocalEdits(edited({bars:2,name:'Beat'}),base,saved,ids);assert.equal(out.patterns.length,1);assert.deepEqual(out.patterns[0],{...fresh,id:'saved-1',cloudId:'saved-1',bars:2,name:'Beat'});assert.equal(out.selectedPattern,'saved-1');
});
test('steps and notes entered in a new, empty pattern while it is saved are kept under its saved id',()=>{
 const steps={kick:[true,false,true]},notes={keys:[{id:'n1',start:0,duration:1,pitch:60}]},out=rebaseLocalEdits(edited({steps,notes,bars:2}),base,saved,ids);
 assert.deepEqual(out.patterns,[{...fresh,id:'saved-1',cloudId:'saved-1',bars:2,steps,notes}]);assert.equal(out.selectedPattern,'saved-1');
});
test('they are kept on top of what else was saved meanwhile',()=>{
 const other={id:'p0',name:'Pattern 1',bars:1,steps:{kick:[true]},notes:{}},out=rebaseLocalEdits({...edited({steps:{kick:[true]}}),patterns:[other,{...fresh,steps:{kick:[true]}}]},{...base,patterns:[other,fresh]},{...saved,patterns:[{...other,name:'Renamed'},...saved.patterns]},ids);
 assert.deepEqual(out.patterns.map(pattern=>[pattern.id,pattern.name,pattern.steps]),[['p0','Renamed',{kick:[true]}],['saved-1','Pattern 2',{kick:[true]}]]);
});
// The second save: the pattern went out with a kick, came back with rows of its own, and more was entered meanwhile.
const KICK='pattern-source:["p0","sample:k"]',OWN='pattern-source:["saved-1","sample:k"]',HAT='sample:h';
const channels=[{id:KICK,sourceId:'sample:k'},{id:HAT,sourceId:HAT}],sent={...fresh,steps:{[KICK]:[true,false]}},stored={...fresh,id:'saved-1',cloudSources:{[OWN]:'sample:k'},steps:{[OWN]:[.78125,false]},notes:{[OWN]:[]}};
const second=(change,to=stored)=>rebaseLocalEdits({patterns:[{...sent,...change}],channels},{patterns:[sent],channels},{patterns:[to],channels:[...channels,{id:OWN,sourceId:'sample:k'}]},ids).patterns[0];
test('what is entered while the first steps of a new pattern are saved goes to the row that plays the same sound',()=>{
 const out=second({steps:{[KICK]:[true,true],[HAT]:[false,true]}});assert.equal(out.id,'saved-1');assert.deepEqual(out.steps,{[OWN]:[true,true],[HAT]:[false,true]});assert.deepEqual(out.cloudSources,stored.cloudSources);
 assert.deepEqual(second({steps:{[KICK]:[false,false]}}).steps,{[OWN]:[false,false]});assert.deepEqual(second({steps:{}}).steps,{[OWN]:[]});
 assert.deepEqual(second({notes:{[HAT]:[{id:'n',start:0,duration:1,pitch:60}]}}).steps,stored.steps);
});
test('it is refused, not guessed, when something else was saved or a row has no place',()=>{
 for(const attempt of [()=>second({steps:{[KICK]:[true,true]}},{...stored,steps:{[OWN]:[false,.78125]}}),()=>second({steps:{[KICK]:[true,false],'sample:gone':[true]}}),()=>second({steps:{[KICK]:[true,true]},cloudRaw:{a:1}})])assert.throws(attempt,{code:'edit_rebase_conflict'});
});
test('without the id Freestyle gave it, nothing is carried over',()=>assert.throws(()=>rebaseLocalEdits(edited({bars:2}),base,saved,{}),{code:'edit_rebase_conflict'}));
