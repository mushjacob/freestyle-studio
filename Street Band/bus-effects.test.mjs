/** Freestyle's own effects on a bus, Master included: the EQ in an effect slot, and real values for modes and switches. */
import test from 'node:test';import assert from 'node:assert/strict';
import {LaneEqController,eqSupported,BUS_EQ_OPERATIONS} from './eq-editor.js';
import {readFileSync} from 'node:fs';
import {MixerToolsController,normalizeLoadedPlugins} from './mixer-tools.js';
import {buildMixerModel} from './mixer-model.js';
import {openLogicPluginMenu} from './logic-mixer.js';
import {outputEq} from './sb-eq-pane.js';
import {pluginParameterWriteBody} from './plugin-parameter-contract.js';
import {savedSlotPosition} from './native-bus.js';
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
test('the saved effects of a bus are shown after a reload, before anything was read live',()=>{
 const source=readFileSync(new URL('./app.js',import.meta.url),'utf8'),take=name=>{const at=source.indexOf(`function ${name}(`);assert.ok(at>=0,name);return source.slice(at,source.indexOf('\n}\n',at)+2);};
 const {rows}=buildMixerModel({project:{cloud:{rawState:{studioApi:true,_studioApi:{}},rawProject:{id:'p1',masterGain:1,lanes:[]}}},persistedBusProjectId:'p1',persistedBuses:['master','bus-1'].map(id=>({id,busId:id,name:id,gain:1,muted:false,soloed:false,pluginChain:[{chainPosition:0,pluginKey:'fx-'+id,type:'native-reverb',name:'Reverb',bypassed:true}]}))});
 const read=new Function('savedSlotPosition','normalizeLoadedPlugins','pluginDisplayName','mixerScope','mixerFxStates','mixerFxKey','project','mixerRowChannel',`${take('savedChainPlugins')}\n${take('logicRowPlugins')}\nreturn logicRowPlugins;`)(savedSlotPosition,normalizeLoadedPlugins,item=>item.name,()=>({}),new Map(),row=>row.key,{},row=>({id:row.id,plugins:[]}));
 for(const id of ['master','bus-1']){const row=rows.find(row=>row.kind==='bus'&&row.id===id);assert.ok(row,id);assert.deepEqual(read(row).plugins.map(({index,instance_id,type_id,bypassed})=>({index,instance_id,type_id,bypassed})),[{index:0,instance_id:'fx-'+id,type_id:'native-reverb',bypassed:true}]);}
});
test('the EQ tab of the output shows the first EQ on it, and none when there is none',()=>{
 const reverb={type_id:'native-reverb',instance_id:'a'},eq={type_id:'native-eq',instance_id:'b'},saved={type:'native-eq',instance_id:'c'};
 assert.equal(outputEq([reverb,eq,saved]),eq);assert.equal(outputEq([saved]),saved);assert.equal(outputEq([reverb]),null);assert.equal(outputEq(null),null);
});
test('the plug-in list has No Plug-in on top and is placed by its real height, so it never runs off the screen',()=>{
 class Node{constructor(tag){this.tagName=tag;this.children=[];this.dataset={};this.style={};this.attributes={};this.className='';this.textContent='';this.value='';const names=new Set();this.classList={add:name=>names.add(name),toggle:(name,on)=>on?names.add(name):names.delete(name),contains:name=>names.has(name)};}
  append(...nodes){this.children.push(...nodes);}replaceChildren(...nodes){this.children=nodes;}setAttribute(name,value){this.attributes[name]=value;}addEventListener(){}removeEventListener(){}remove(){}focus(){}querySelector(){return null;}querySelectorAll(){return[];}
  getBoundingClientRect(){return{height:this.className==='logic-plugin-menu'?(this.children[1].children.length>1?520:60):0};}}
 const body=new Node('body'),document={body,createElement:tag=>new Node(tag),querySelector:()=>null,addEventListener(){},removeEventListener(){},defaultView:{innerWidth:1728,innerHeight:913}},picked=[];
 const popup=openLogicPluginMenu(document,{rect:{left:494,right:558,top:480,bottom:494,width:64,height:14},onPick:entry=>picked.push(entry.id)});
 popup.setEntries([{id:'none',name:'No Plug-in',top:true},{id:'a',name:'Free Meter',category:'Analyzer'},{id:'r',name:'Reverb',category:'Native'}]);
 const menu=body.children[0],list=menu.children[1],top=parseFloat(menu.style.top);
 assert.equal(list.children[0].textContent,'No Plug-in');assert.deepEqual(list.children.slice(1).map(group=>group.children[0].textContent),['Analyzer','Native']);
 assert.ok(top>=0&&top+520<=913,`top ${top}`);
 list.children[0].onclick({stopPropagation(){}});assert.deepEqual(picked,['none']);
});
test('one click on a slot’s power button reads an unknown on/off state first, then switches that same plug-in',async()=>{
 const source=readFileSync(new URL('./app.js',import.meta.url),'utf8').match(/async function bypassLogicSlot\([\s\S]*?\n\}\n/)[0],row={key:'bus:master',kind:'bus',id:'master'},calls=[],notes=[];
 const slots=known=>[{instance_id:'a',name:'EQ',index:0,bypassKnown:known},{instance_id:'b',name:'Reverb',index:1,bypassKnown:known}];let known=false,answers=true;
 const make=new Function('currentMixerModel','logicRowPlugins','selectLogicStrip','bypassEffectSlot','mixerScope','logicPluginName','toast','project','engine',`${source};return bypassLogicSlot;`);
 const run=make(()=>({rows:[row]}),()=>({plugins:slots(known),c:{id:'c'},state:null}),()=>{calls.push('read');if(answers)setTimeout(()=>{known=true;},15);},(c,plugin)=>{calls.push(plugin.instance_id);},()=>({}),plugin=>plugin.name,text=>notes.push(text),{},{projectId:'p1'});
 await run(row,slots(false)[1],{waitMs:500,stepMs:5});assert.deepEqual(calls,['read','b']);
 calls.length=0;await run(row,slots(true)[0]);assert.deepEqual(calls,['a']);
 calls.length=0;known=false;answers=false;await run(row,slots(false)[1],{waitMs:20,stepMs:5});assert.deepEqual(calls,['read']);assert.match(notes[0],/could not be read/);
});
