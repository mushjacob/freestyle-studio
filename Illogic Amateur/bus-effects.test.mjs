/** Freestyle's own effects on a bus, Master included: the EQ in an effect slot, and real values for modes and switches. */
import test from 'node:test';import assert from 'node:assert/strict';
import {LaneEqController,eqSupported,BUS_EQ_OPERATIONS} from './eq-editor.js';
import {MixerToolsController} from './mixer-tools.js';
import {pluginParameterWriteBody} from './plugin-parameter-contract.js';
const bands=()=>Array.from({length:8},(_,band)=>({band,enabled:false,type:'bell',frequency_hz:1000,gain_db:0,q:1}));
const bus=(answer={})=>{
 const eq={bands:bands()},sent=[];
 const send=async request=>{sent.push(structuredClone(request));
  if(request.operationId==='getBusEq')return structuredClone({projectId:'p1',busId:'master',live:true,inserts:[{instanceId:'eq-1',pluginIndex:2,typeId:'native-eq',eq}],racks:[],types:[],...answer});
  assert.equal(request.operationId,'setBusEqBand');const {enabled,type,frequency_hz,gain_db,q}=request.body;Object.assign(eq.bands[Number(request.path.band)],{enabled,type,frequency_hz,gain_db,q});return{ok:true};};
 return{send,sent,eq};
};
test('the EQ in a slot of Master is read, changed and undone at its bus address',async()=>{
 const {send,sent,eq}=bus(),steps=[],editor=new LaneEqController({send,projectId:'p1',busId:'master',instanceId:'eq-1',onCommit:step=>steps.push(step)});
 await editor.load();assert.equal(editor.bands.length,8);assert.deepEqual(sent[0],{operationId:'getBusEq',path:{project_id:'p1',bus_id:'master'}});
 await editor.commit(1,{enabled:true,type:'low_shelf',frequency_hz:2500,gain_db:-4.5,q:2});
 assert.deepEqual(sent[1],{operationId:'setBusEqBand',path:{project_id:'p1',bus_id:'master',band:'1'},body:{enabled:true,type:'low_shelf',frequency_hz:2500,gain_db:-4.5,q:2,persist:true,plugin_index:2,expected_plugin_instance_id:'eq-1'}});
 assert.equal(steps.length,1);await new LaneEqController({send,projectId:'p1',busId:'master',instanceId:'eq-1'}).applyExact(steps[0].after,steps[0].before);assert.equal(eq.bands[1].enabled,false);assert.equal(eq.bands[1].gain_db,0);
});
test('an EQ that is gone, another bus or a bus without an EQ is refused, and nothing is written',async()=>{
 for(const answer of [{inserts:[]},{busId:'bus-2'},{projectId:'p2'}]){const {send,sent}=bus(answer);await assert.rejects(new LaneEqController({send,projectId:'p1',busId:'master',instanceId:'eq-1'}).load());assert.equal(sent.length,1);}
 assert.throws(()=>new LaneEqController({send(){},projectId:'p1'}));assert.throws(()=>new LaneEqController({send(){},projectId:'p1',laneId:'l',busId:'b'}));
});
test('the EQ of a bus opens only when the connection offers its calls; tracks are not affected',()=>{
 assert.equal(eqSupported(['getLaneEq','setLaneEqBand'],'bus'),false);assert.equal(eqSupported(BUS_EQ_OPERATIONS,'bus'),true);assert.equal(eqSupported(['getLaneEq','setLaneEqBand']),true);assert.equal(eqSupported(BUS_EQ_OPERATIONS),false);
});
const mode={id:'mode',index:0,name:'Mode',value:.5,normalized:.5,physicalValue:1,step:1,unit:null,range:{min:0,max:1,normalized:true,rawMin:0,rawMax:2},writeForms:['value','value_norm']};
const mixer=(kind,type_id)=>Object.assign(Object.create(MixerToolsController.prototype),{target:{kind,id:kind==='bus'?'master':'l1'},plugins:[{index:0,instance_id:'fx-1',type_id}],parameters:[mode],parameterState:{scope:{instance:'fx-1',index:0}},assertParameterScope(){},...Object.getOwnPropertyDescriptor(MixerToolsController.prototype,'isRestMode')?{}:{isRestMode:true}});
const control=(kind,type)=>{const tools=mixer(kind,type);if(!tools.isRestMode)Object.defineProperty(tools,'isRestMode',{value:true});return tools.parameterControl(mode);};
test('a mode of a native effect on a bus is written as its real value',()=>{
 const shown=control('bus','native-reverb');assert.equal(shown.form,'physical');assert.equal(shown.value,1);assert.equal(shown.max,2);
 assert.deepEqual(pluginParameterWriteBody(mode,2,{targetKind:'bus',form:'physical'}),{value:2});
});
test('a hosted plug-in on a bus keeps values from 0 to 1',()=>{const shown=control('bus','VST3-Some Reverb');assert.equal(shown.form,'normalized');assert.equal(shown.value,.5);assert.equal(shown.bodyField,'value_norm');});
test('effects of a track are written as before',()=>{assert.equal(control('lane','native-reverb').form,'physical');assert.equal(control('lane','VST3-Some Reverb').form,'physical');});
