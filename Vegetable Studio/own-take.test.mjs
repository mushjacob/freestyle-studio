// A note take with a pattern and clip of its own: drawn while it runs, saved as one edit at its end.
import test from 'node:test';
import assert from 'node:assert/strict';
import {OwnTake,placeOwnTake} from './own-take.js';

const project=()=>({id:'p',selectedPattern:'one',patterns:[{id:'one',name:'Pattern 1',bars:1,steps:{},notes:{}}],clips:[{id:'a',patternId:'one',start:0,length:4},{id:'b',patternId:'one',start:4,length:4}]});
const made=()=>({projectId:'p',pattern:{id:'local-2',name:'Pattern 2',bars:1,steps:{},notes:{}},clip:{id:'local-c',patternId:'local-2',start:8,length:4,track:3}});

test('the take is drawn with its pattern selected, and what may be saved does not have it',()=>{
 const take=new OwnTake();take.begin(made());const shown=take.show(project(),'one');
 assert.deepEqual(shown.patterns.map(item=>item.id),['one','local-2']);assert.deepEqual(shown.clips.map(item=>item.id),['a','b','local-c']);assert.equal(shown.selectedPattern,'local-2');
 assert.deepEqual(take.without(shown),project());
});
test('another edit during the take keeps the edit and leaves the take out',()=>{
 const take=new OwnTake();take.begin(made());const shown=take.show(project(),'one');shown.clips[0].length=2;const sent=take.without(shown);
 assert.equal(sent.clips[0].length,2);assert.equal(sent.clips.length,2);assert.equal(sent.patterns.length,1);assert.equal(sent.selectedPattern,'one');
});
test('a fresh read of the project shows the take again, once, and keeps the pattern the person looks at',()=>{
 const take=new OwnTake();take.begin(made());take.show(project(),'one');
 const again=take.show(take.show(project(),'local-2'),'local-2');assert.equal(again.patterns.length,2);assert.equal(again.clips.length,3);assert.equal(again.selectedPattern,'local-2');
 assert.equal(take.show(project(),'one').selectedPattern,'one','Pattern 1 was chosen during the take');
});
test('another project never gets the take; after its end nothing is added or left out',()=>{
 const take=new OwnTake();take.begin(made());const other={...project(),id:'q'};assert.equal(take.show(other,'one').patterns.length,1);
 take.end();const plain=project();assert.equal(take.show(plain,'one'),plain);assert.equal(take.without(plain),plain);assert.equal(plain.clips.length,2);
});
test('an empty pattern that is there already only gets a clip',()=>{
 const take=new OwnTake(),{projectId,clip}=made();take.begin({projectId,clip:{...clip,patternId:'one'}});const shown=take.show(project(),'one');assert.equal(shown.patterns.length,1);assert.equal(shown.clips.length,3);assert.equal(take.without(shown).patterns.length,1);assert.equal(take.without(shown).clips.length,2);
});
test('the finished take: pattern, notes and a clip as long as the pattern; refused, the project is as before',()=>{
 const target=project(),own=made();own.pattern.steps.kick=[1];const notes=[{id:'n',pitch:60,start:9,duration:1}];
 const back=placeOwnTake(target,{own,patternId:'local-2',channelId:'labs',notes},{grow:pattern=>{pattern.bars=3;},lengthOf:pattern=>pattern.bars*4});
 const pattern=target.patterns.at(-1);assert.equal(pattern.id,'local-2');assert.deepEqual(pattern.notes.labs,notes);assert.deepEqual(pattern.steps.kick,[1],'a step drawn during the take');assert.equal(target.clips.at(-1).length,12);assert.equal(target.selectedPattern,'local-2');
 assert.deepEqual(own.pattern.notes,{},'the take itself is not changed, so that it can be added again');back();assert.deepEqual(target,project());
});
