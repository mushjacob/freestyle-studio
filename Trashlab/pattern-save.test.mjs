import test from 'node:test';
import assert from 'node:assert/strict';
import {samePattern} from './cloud-pattern-history.js';

const pattern=(sources,note=60)=>({name:'P',pattern:{sources,events:[{id:'e',note}]}});
test('the key Freestyle adds to a new source is no change of the pattern',()=>{
 assert.ok(samePattern(pattern([{id:'a',channelKey:'ck-1'}]),pattern([{id:'a'}])));assert.ok(samePattern(pattern([{id:'a'}]),pattern([{id:'a',channelKey:'ck-1'}])));
});
test('everything else still counts: another key, note, source or number of sources',()=>{
 assert.ok(!samePattern(pattern([{id:'a',channelKey:'ck-1'}]),pattern([{id:'a',channelKey:'ck-2'}])));assert.ok(!samePattern(pattern([{id:'a',channelKey:'ck-1'}]),pattern([{id:'a'}],61)));
 assert.ok(!samePattern(pattern([{id:'a',channelKey:'ck-1'}]),pattern([{id:'b'}])));assert.ok(!samePattern(pattern([{id:'a',channelKey:'ck-1'},{id:'b'}]),pattern([{id:'a'}])));
});
