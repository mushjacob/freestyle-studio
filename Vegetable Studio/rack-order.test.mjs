import test from 'node:test';
import assert from 'node:assert/strict';
import {projectRackView} from './project-rack-view.js';

const lane=(id,name,order)=>({id,name,order,kind:'instrument',pluginChain:[{id:`${id}-p`,type:'vst'}]});
const source=(id,laneId,name,extra={})=>({id,kind:'plugin',laneId,name,...extra});
const project=(sources,lanes)=>({id:'project-1',selectedPattern:'pattern-1',channels:[],patterns:[{id:'pattern-1',pattern:{sources,events:[]}}],lanes});
const names=value=>projectRackView(value).rows.map(row=>row.name);

test('channels saved without an order stand where their pattern lists them, the newest last',()=>{
 const ids=['ffff0000','00001111','99992222','11113333'],lanes=ids.map((id,index)=>lane(`lane-${id}`,`Synth ${index}`,index));
 const sources=ids.map((id,index)=>source(id,`lane-${id}`,`Synth ${index}`));
 assert.deepEqual(names(project(sources,lanes)),['Synth 0','Synth 1','Synth 2','Synth 3']);
 assert.deepEqual(names(project([...sources].reverse(),lanes)),['Synth 3','Synth 2','Synth 1','Synth 0']);
});
test('a saved order still comes first',()=>{
 const lanes=['a','b','c'].map((id,index)=>lane(`lane-${id}`,id.toUpperCase(),index));
 assert.deepEqual(names(project([source('1','lane-a','A'),source('2','lane-b','B',{order:4}),source('3','lane-c','C',{order:2})],lanes)),['C','B','A']);
});
test('instruments the pattern does not use follow in track order',()=>{
 const lanes=['z','m','a'].map((id,index)=>lane(`lane-${id}`,id.toUpperCase(),index));
 assert.deepEqual(names(project([source('1','lane-a','A')],lanes)),['A','Z','M']);
});

const starter=(...first)=>[...first,...['Kick','Snare','Hi Hat','808'].map((name,index)=>({id:`sample:${index}`,kind:'sample',name,audioFileId:`a${index}`,rackId:['kick-audio','snare-audio','hihat-audio','808-audio'][index],channelKey:`ck-${index}`,order:index+1}))];
const labsLane=chain=>({id:'lane-labs',name:'LABS',order:1,kind:'instrument',pluginChain:chain});
const silent={id:'plugin:labs',kind:'plugin',instrumentType:'labs',name:'LABS',laneId:'',order:0},linked={id:'plugin:lane-labs',kind:'plugin',name:'LABS',laneId:'lane-labs',order:0};
test('a new project lists LABS once, below the 808: while its track loads, linked to it, and beside a take',()=>{
 const rows=['Kick','Snare','Hi Hat','808','LABS'];
 assert.deepEqual(names(project(starter(silent),[labsLane([])])),rows);
 assert.deepEqual(names(project(starter(silent),[labsLane([{type:'labs'},{type:'native-eq'}])])),rows);
 assert.deepEqual(names(project(starter({...silent,laneId:'lane-labs'}),[labsLane([{type:'labs'}])])),rows);
 assert.deepEqual(names(project(starter(linked,silent),[labsLane([{type:'labs'}])])),rows);
});
test('a LABS channel with notes is never left out',()=>{
 const value=project(starter(linked,silent),[labsLane([{type:'labs'}])]);value.patterns[0].pattern.events=[{id:'e1',type:'midi',sourceId:'plugin:labs',pitch:60}];
 assert.equal(names(value).filter(name=>name==='LABS').length,2);
});
