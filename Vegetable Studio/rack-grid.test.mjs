/** The Channel rack's step grid: how many steps show, how far it scrolls and when the pattern gets longer. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {MAX_STEPS,fitRow,gridColumns,gridView,keepFarSteps,lengthAfter} from './rack-grid.js';

test('the steps fill the window, never less than one bar',()=>{
 assert.equal(gridColumns(252),16);assert.equal(gridColumns(267),16);assert.equal(gridColumns(268),17);assert.equal(gridColumns(1020),64);
 for(const width of [0,-40,NaN])assert.equal(gridColumns(width),16);
 assert.equal(gridColumns(1e9),MAX_STEPS);
});
test('there are always two bars further to scroll, up to the longest pattern',()=>{
 const {first,from,to,range}=gridView({steps:16,columns:64});assert.deepEqual({first,from,to,range},{first:0,from:0,to:64,range:96});
 assert.equal(gridView({steps:128,columns:64}).range,160);
 const moved=gridView({steps:16,columns:20,first:37});assert.deepEqual([moved.first,moved.from,moved.to,moved.range],[37,32,64,89],'whole bars are drawn around the window');
 const end=gridView({steps:16,columns:64,first:5000});assert.deepEqual([end.first,end.to,end.range],[MAX_STEPS-64,MAX_STEPS,MAX_STEPS]);
 assert.equal(gridView({steps:16,columns:16,first:-3}).first,0);
});
test('a step past the end lengthens the pattern to the end of its bar',()=>{
 assert.equal(lengthAfter({length:16,lit:15}),16);assert.equal(lengthAfter({length:16,lit:16}),32);assert.equal(lengthAfter({length:16,lit:47}),48);
 assert.equal(lengthAfter({length:24,lit:24}),32);assert.equal(lengthAfter({length:1024,lit:1023}),1024);
});
test('only a length the rack added is taken back, to the last bar with data',()=>{
 const auto={base:16,grown:[32,64]},off={length:64,removed:true};
 assert.equal(lengthAfter({...off,contentEnd:4,auto}),16);assert.equal(lengthAfter({...off,contentEnd:20,auto}),32);assert.equal(lengthAfter({...off,contentEnd:0,auto:{base:32,grown:[64]}}),32);
 assert.equal(lengthAfter({...off,contentEnd:4}),64,'a length the person chose stays');
 assert.equal(lengthAfter({...off,contentEnd:4,auto:{base:16,grown:[32]}}),64,'changed by the person since');
 assert.equal(lengthAfter({length:64,contentEnd:4,auto}),64,'nothing was switched off');
});
test('a row is complete, keeps its velocities and never loses a lit step',()=>{
 const steps=[];steps[2]=.4;steps[17]=true;const row=fitRow(steps,16);
 assert.equal(row.length,18);assert.equal(row[2],.4);assert.equal(row[17],true);assert.ok(Object.keys(row).length===18&&row[5]===false);
 assert.equal(fitRow(Array(64).fill(false),16).length,16);assert.equal(fitRow(undefined,32).length,32);
});
test('steps past the limit of a linked project stay exactly as they were saved',()=>{
 const saved=Array(80).fill(false);saved[70]=.5;const asked=saved.slice();asked[3]=true;asked[66]=true;asked[70]=false;
 const kept=keepFarSteps(asked,saved,64);assert.equal(kept[3],true);assert.equal(kept[66],false);assert.equal(kept[70],.5);assert.equal(kept.length,80);
 assert.equal(keepFarSteps(asked.slice(0,16),saved,64)[70],.5,'a short row does not drop them');assert.equal(keepFarSteps(asked,saved,MAX_STEPS),asked);assert.equal(keepFarSteps(Array(80).fill(true),undefined,64).filter(Boolean).length,64);
});
