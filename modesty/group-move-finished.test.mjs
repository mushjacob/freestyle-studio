/** Several clips moved at once while Freestyle is still completing one of them. */
import test from 'node:test';import assert from 'node:assert/strict';
import {sameClips,fitOps} from './audacity-group-move-view.js';
const clip=more=>({id:'a',laneId:'l',name:'Take',startMs:2128,durationSec:2.128,audioOffsetSec:0,audioSourceId:null,updatedAt:'1',...more}),state=(...clips)=>({project:{clips}}),same=(a,b)=>sameClips(state(a),state(b),['a']);
test('what Freestyle completes itself, and what says nothing about the place of a clip, is in no move\'s way',()=>{
 for(const now of [{audioSourceId:'src_1',updatedAt:'2',editUrl:'y'},{durationSec:2.127667},{name:'New',muted:true},{startMs:2127.8}])assert.equal(same(clip(),clip(now)),true,JSON.stringify(now));
 for(const other of [{startMs:2130},{laneId:'m'},{durationSec:1.9},{audioOffsetSec:.4}])assert.equal(same(clip(),clip(other)),false,JSON.stringify(other));
 assert.equal(sameClips(state(clip()),state(),['a']),false,'gone');assert.equal(sameClips(state(clip()),state(clip(),clip({id:'b'})),['a']),true,'a clip beside it');
});
test('the move and its Undo go out for the values that are saved now',()=>{
 const op={op:'update',id:'a',start_ms:0,duration_sec:2.128,audio_offset_sec:0,expected:{start_ms:2128,duration_sec:2.128,audio_offset_sec:0}},[fitted]=fitOps([op],state(clip({durationSec:2.127667})));
 assert.deepEqual(fitted,{...op,duration_sec:2.127667,expected:{start_ms:2128,duration_sec:2.127667,audio_offset_sec:0}});assert.equal(op.expected.duration_sec,2.128,'the kept step is left alone');
 const other=clip({durationSec:1.5});assert.deepEqual(fitOps([op],state(other)),[op],'somebody else trimmed it: Freestyle refuses the old values');
});
