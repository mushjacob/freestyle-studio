import test from 'node:test';
import assert from 'node:assert/strict';
import {stepLevel,sameStep,rulerLabels} from './tl-drum-machine.js';

test('a step is lit as strongly as it plays',()=>{
 assert.equal(stepLevel(true),.85);assert.equal(stepLevel(.4),.4);assert.equal(stepLevel(3),1);assert.equal(stepLevel(-1),0);for(const off of [false,null,undefined,NaN,'1'])assert.equal(stepLevel(off),0);
});
test('a plain "on" is saved at any strength; a strength must be the one entered',()=>{
 assert.ok(sameStep(.787,true));assert.ok(sameStep(true,true));assert.ok(!sameStep(0,true));assert.ok(!sameStep(false,true));
 assert.ok(sameStep(.5,.504));assert.ok(!sameStep(.5,.6));assert.ok(sameStep(false,false));assert.ok(sameStep(0,false));assert.ok(!sameStep(.5,false));
});
test('the ruler names the bar and its beats',()=>{assert.deepEqual(rulerLabels(0),['1','1.2','1.3','1.4']);assert.deepEqual(rulerLabels(2),['3','3.2','3.3','3.4']);});
