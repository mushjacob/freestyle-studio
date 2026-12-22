import test from 'node:test';import assert from 'node:assert/strict';
import {savedHasTrack} from './cloud-session.js';
test('a remembered lane FL retired is not the context track any more',()=>{
 const saved={lanes:[{id:'pattern-64'},{id:'old',deleted:true}],clips:[{id:'c1',laneId:'pattern-64'}]};
 assert.equal(savedHasTrack(saved,'old'),false);assert.equal(savedHasTrack(saved,'gone'),false);
 assert.equal(savedHasTrack(saved,'pattern-64'),true);assert.equal(savedHasTrack(saved,'c1'),true);
});
test('unknown shapes keep the remembered track',()=>{
 assert.equal(savedHasTrack({},'x'),true);assert.equal(savedHasTrack({lanes:[],clips:[]},'x'),true);
 assert.equal(savedHasTrack({lanes:[{id:'a'}],clips:[]},'pattern:abc'),true);
});
