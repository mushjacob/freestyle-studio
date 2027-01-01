import test from 'node:test';import assert from 'node:assert/strict';
import {PatternRackController} from './pattern-rack-controller.js';
import {projectPlacements} from './pattern-rack-receipts.js';

const row=(id,startMs)=>({id,projectId:'p',patternId:'pat',laneId:'lane',startMs,durationMs:4000,loopDurationMs:4000,repeatCount:1,offsetMs:0,loopPhaseMs:0,windowMs:null,sourceBusOverrides:{}});
function rig(action){
 const session=Object.assign(new EventTarget(),{projectId:'p',trackId:'t',rawProject:{id:'p',bpm:120,lanes:[{id:'lane',kind:'instrument',name:'Pattern 1'}],clips:[],placements:[row('one',0),row('two',4000)]},rawState:{patternPlacements:{placements:[row('one',0),row('two',4000)]},patterns:[]},project:{patterns:[]},action});
 const engine={session},documents=Object.assign(new EventTarget(),{pending:()=>false}),rack=new PatternRackController({getProject:()=>session.project,engine,documents,timers:{setTimeout:()=>0,clearTimeout:()=>{}}});
 return{session,engine,rack,ids:()=>session.rawState.patternPlacements.placements.map(item=>item.id)};
}
test('a clip that is removed stays away, though a read from before the removal brought it back',async()=>{
 const t=rig(async()=>{assert.deepEqual(t.ids(),['one'],'gone at once');projectPlacements(t.engine,{upsert:[row('two',4000)]});assert.deepEqual(t.ids(),['one','two'],'the old read');return{restoreToken:'r',before:row('two',4000)};});
 await t.rack.removePlacement('two');assert.deepEqual(t.ids(),['one']);assert.deepEqual(t.session.rawProject.placements.map(item=>item.id),['one']);
});
test('a removal that Freestyle refuses puts the clip back',async()=>{
 const t=rig(async()=>{throw Object.assign(new Error('no'),{status:403});});await assert.rejects(t.rack.removePlacement('two'),/no/);assert.deepEqual(t.ids(),['one','two']);
});
