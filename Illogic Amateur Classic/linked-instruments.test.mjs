import test from 'node:test';
import assert from 'node:assert/strict';
import {carryLinks,unlinkedInstruments} from './linked-instruments.js';
import {savedLater} from './cloud-pattern-history.js';
const instrumentLinks=(before,after)=>savedLater(before,after)?.links??null;

const labs=(id,extra={})=>({id,name:'LABS',kind:'instrument',order:1,pluginChain:[{id:'p1',type:'labs'},{id:'p2',type:'native-eq'}],...extra});
const source=(extra={})=>({id:'plugin:labs',kind:'plugin',instrumentType:'labs',name:'LABS',laneId:'',order:0,...extra});
const project=(sources,lanes)=>({lanes,patterns:[{id:'pattern-1',pattern:{sources,events:[]}}]});

test('the LABS channel of a new project belongs to its LABS track',()=>{
 assert.deepEqual(unlinkedInstruments(project([source(),{id:'sample:1',kind:'sample',name:'Kick'}],[labs('lane-1'),{id:'lane-2',name:'Pattern 1',kind:'instrument',trackType:'pattern',pluginChain:[]}])),[{patternId:'pattern-1',channelId:'plugin:labs',laneId:'lane-1'}]);
});
test('a channel with a track, another instrument and imported projects stay as they are',()=>{
 assert.deepEqual(unlinkedInstruments(project([source({laneId:'lane-1'})],[labs('lane-1')])),[]);
 assert.deepEqual(unlinkedInstruments(project([source({instrumentType:'serum'})],[labs('lane-1')])),[]);
 assert.deepEqual(unlinkedInstruments(project([source({dawRef:{channel:3}})],[labs('lane-1')])),[]);
 assert.deepEqual(unlinkedInstruments(null),[]);
});
test('a track is not given a second channel in the same pattern',()=>{
 assert.deepEqual(unlinkedInstruments(project([source(),source({id:'take',laneId:'lane-1'})],[labs('lane-1')])),[]);
});
test('with several LABS tracks nobody can tell which one is meant',()=>{
 assert.deepEqual(unlinkedInstruments(project([source()],[labs('copy',{order:2}),labs('first',{order:1})])),[]);
});
test('linking a channel is no outside edit for Undo; anything else still is',()=>{
 const saved=laneId=>({outside:{bpm:120},patterns:[{id:'pattern-1',serialized:{pattern:{sources:[source({laneId})],events:[]}}}]});
 assert.deepEqual([...instrumentLinks(saved(''),saved('lane-1'))],[['plugin:labs','lane-1']]);
 assert.equal(instrumentLinks(saved('lane-1'),saved('lane-2')),null);
 assert.equal(instrumentLinks(saved(''),{...saved('lane-1'),outside:{bpm:90}}),null);
 assert.equal(instrumentLinks(saved(''),saved('')),null);
});
test('a saved take is compared with the project as it is after the link',()=>{
 const pattern=laneId=>({id:'pattern-1',pattern:{sources:[{id:'s1',kind:'sample'},source({laneId})],events:[]}}),before=pattern('');carryLinks(before,pattern('lane-1'));assert.deepEqual(before,pattern('lane-1'));
 const linked=pattern('lane-1');carryLinks(linked,pattern('lane-2'));assert.deepEqual(linked,pattern('lane-1'));carryLinks(linked,undefined);
});
