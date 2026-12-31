// Undo and Redo of a new pattern together with its clips.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newClipsOf,newPatternOf,patternCreateStep} from './pattern-create-history.js';

const pattern=(id,events=[])=>({id,name:id,pattern:{events:events.map(event=>({id:event}))}});
function freestyle({patterns,placements}){
 const saved={timelineRevision:1,patterns,placements},trash=new Map(),sent=[];let next=0;
 const engine={projectId:'p',session:{trackId:'t',contextVersion:0,rawProject:null,async action(name,args,options){
  sent.push(name);if(options.ifMatch!==undefined)assert.equal(options.ifMatch,JSON.stringify(saved.timelineRevision),'sent on the newest revision');saved.timelineRevision++;
  if(name==='delete_pattern_placement')saved.placements=saved.placements.filter(row=>row.id!==args.placement_id);
  else if(name==='delete_pattern'){trash.set(args.pattern_id,saved.patterns.find(row=>row.id===args.pattern_id));saved.patterns=saved.patterns.filter(row=>row.id!==args.pattern_id);}
  else if(name==='restore_pattern')saved.patterns.push(trash.get(args.pattern_id));
  else if(name==='create_pattern_placement')saved.placements.push({id:'again-'+(++next),...args.placement});else assert.fail(name);
 }},async refresh(){this.session.rawProject=structuredClone(saved);}};
 return{engine,saved,sent};
}
const body={patternId:'two',startMs:2000,durationMs:2000},setup=()=>{const server=freestyle({patterns:[pattern('one'),pattern('two',['x','y'])],placements:[{id:'a',patternId:'one',startMs:0},{id:'c',...body}]});return{...server,step:patternCreateStep({engine:server.engine,patternId:'two',eventIds:['x','y'],placements:[{id:'c',body}]})};};

test('one new pattern with its clips is recognised, and compared without them',()=>{
 const before={patterns:[{id:'one'}],clips:[{id:'a',patternId:'one'}]},next={patterns:[{id:'one'},{id:'local'}],clips:[{id:'a',patternId:'one'},{id:'c',patternId:'local'}]};
 const found=newPatternOf(before,next);assert.equal(found.localId,'local');assert.equal(found.clips,1);assert.deepEqual(found.rest,before);
 assert.equal(newPatternOf(before,before),null);assert.equal(newPatternOf(before,{...next,patterns:[...next.patterns,{id:'third'}]}),null);
 assert.equal(newPatternOf({patterns:[],clips:[]},{patterns:[{id:'empty'}],clips:[]}),null,'the placeholder is no pattern');
});
test('Undo removes the clip, then the pattern, and nothing else; Redo brings both back; and again',async()=>{
 const {saved,sent,step}=setup();
 for(let round=0;round<2;round++){
  await step.undo();assert.deepEqual(saved.patterns.map(row=>row.id),['one']);assert.deepEqual(saved.placements.map(row=>row.id),['a']);
  await step.redo();assert.deepEqual(saved.patterns.map(row=>row.id),['one','two']);assert.equal(saved.placements.filter(row=>row.patternId==='two').length,1);assert.equal(saved.placements.at(-1).startMs,2000);
 }
 assert.deepEqual(sent.slice(0,4),['delete_pattern_placement','delete_pattern','restore_pattern','create_pattern_placement']);
});
test('Undo sends nothing when somebody else changed the pattern or used it elsewhere',async()=>{
 for(const change of [saved=>saved.patterns[1].pattern.events.push({id:'z'}),saved=>saved.placements.push({id:'d',patternId:'two',startMs:9000}),saved=>{saved.patterns.pop();}]){const {saved,sent,step}=setup();change(saved);await assert.rejects(step.undo(),error=>error.dispatched===false);assert.deepEqual(sent,[]);}
 const {sent,step}=setup();await assert.rejects(step.redo(),error=>error.dispatched===false,'it is there already');assert.deepEqual(sent,[]);
});
test('the picture of the step is there before Freestyle answers',()=>{
 const {saved,step}=setup(),raw=structuredClone(saved);assert.equal(step.previewModel('undo',raw),true);assert.deepEqual([raw.patterns.length,raw.placements.length],[1,1]);
 assert.equal(step.previewModel('redo',raw),true);assert.deepEqual([raw.patterns.length,raw.placements.length],[2,2]);assert.equal(step.previewModel('redo',raw),false);
});
test('new clips on a row without a track: Undo takes only them, Redo lets Freestyle make the track again',async()=>{
 const body={patternId:'one',laneId:'pattern-made',startMs:4000,durationMs:2000},{engine,saved,sent}=freestyle({patterns:[pattern('one')],placements:[{id:'a',patternId:'one',laneId:'lane',startMs:4000},{id:'c',...body}]}),step=patternCreateStep({engine,placements:[{id:'c',body}]});
 for(let round=0;round<2;round++){
  await step.undo();assert.deepEqual(saved.placements.map(row=>row.id),['a']);assert.equal(saved.patterns.length,1);
  await step.redo();assert.equal(saved.placements.length,2);assert.equal(saved.placements[1].laneId,undefined);assert.equal(saved.placements[0].id,'a','the clip that was there at the same place is another one');
 }
 assert.ok(!sent.some(name=>/pattern$/.test(name)));saved.placements[1].startMs=9000;await assert.rejects(step.undo(),error=>error.dispatched===false,'moved by somebody else');
});
test('only new clips, nothing else changed',()=>{
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),before={clips:[{id:'a',start:0}]};
 assert.deepEqual(newClipsOf(before,{clips:[{id:'a',start:0},{id:'b',start:4}]},same),['b']);assert.equal(newClipsOf(before,before,same),null);
 assert.equal(newClipsOf(before,{clips:[{id:'a',start:1},{id:'b',start:4}]},same),null);assert.equal(newClipsOf(before,{clips:[{id:'b',start:4}]},same),null);
});
