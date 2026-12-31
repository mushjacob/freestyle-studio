/** Freestyle's own effects on Master: which ones are offered, the EQ in a slot, and the requests that are sent. */
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {MixerToolsController} from './mixer-tools.js';
import {NativeEqEditor} from './plugin-editor-native-eq.js';
import {StudioApiAdapter} from './studio-api-adapter.js';
import {AudacityEffectsPanel,shownEffects} from './audacity-effects-panel.js';
const CATALOG=[['native-eq','native'],['native-reverb','native'],['native-reverse','native'],['native-normalize','native'],['native-reverse-delay','native'],['valhalla','vst3']].map(([id,format])=>({id,name:id,format,kind:'effect'}));
const mixer=(projectId,channel,reply)=>{
 const asked=[],sent=[],tools=new MixerToolsController({project:{id:projectId,cloud:{projectId,trackId:'t1',rawState:{}}},channel,call:async(name,args)=>{asked.push([name,args]);if(name==='listBusPlugins')return structuredClone(reply);throw new Error(name);},action:async(name,args)=>{sent.push([name,args]);return{ok:true};}});
 tools.catalog=structuredClone(CATALOG);tools.catalogLoaded=true;return Object.assign(tools,{asked,sent});
};
const MASTER={id:'master',kind:'bus',name:'Master'},ids=tools=>tools.effects().map(item=>item.id);
test('Master offers every effect once Freestyle says its engine runs them there; only the two clip effects stay out',async()=>{
 const tools=mixer('p-yes',MASTER,{plugins:[],nativeEffectsSupported:true});assert.deepEqual(ids(tools),['valhalla']);
 await tools.refreshPlugins();await tools.askBus();assert.deepEqual(ids(tools),['native-eq','native-reverb','native-reverse-delay','valhalla']);assert.equal(tools.asked.length,1,'the list read already gave the answer');
});
test('an older engine keeps them closed on Master, and a track has them all',async()=>{
 const old=mixer('p-old',MASTER,{plugins:[],masterEffectsSupported:true});await old.askBus();assert.deepEqual(ids(old),['valhalla']);await assert.rejects(old.loadPlugin('native-eq'));assert.equal(old.sent.length,0);
 const lane=mixer('p-old',{id:'l1',laneId:'l1'},{});await lane.askBus();assert.deepEqual(ids(lane),CATALOG.map(item=>item.id));assert.equal(lane.asked.length,0);
});
const bands=()=>Array.from({length:8},(_,band)=>({band,enabled:false,type:'bell',frequency_hz:1000,gain_db:0,q:1}));
const eqOf=(target,answer={})=>{
 const eq={bands:bands()},calls=[],call=async(name,args)=>{calls.push([name,args]);
  if(name==='getBusEq'||name==='getLaneEq')return structuredClone({projectId:'p1',...target,live:true,inserts:[{instanceId:'eq-1',pluginIndex:2,typeId:'native-eq',eq}],racks:[],types:[],...answer});
  const {band,enabled,type,frequency_hz,gain_db,q}=args;Object.assign(eq.bands[band],{enabled,type,frequency_hz,gain_db,q});return{ok:true};};
 return{eq,calls,editor:new NativeEqEditor({call,projectId:'p1',contextTrackId:'t1',...target,pluginIndex:2,instanceId:'eq-1'})};
};
test('the EQ on Master is read, changed and undone at its bus address',async()=>{
 const {eq,calls,editor}=eqOf({busId:'master'});await editor.load();assert.deepEqual(calls[0],['getBusEq',{project_id:'p1',bus_id:'master',track_id:'t1'}]);
 await editor.set(1,'gain_db',-4.5,{commit:true});const [name,{idempotency_key,...args}]=calls[1];
 assert.equal(name,'setBusEqBand');assert.ok(idempotency_key.length>=8);assert.deepEqual(args,{project_id:'p1',bus_id:'master',track_id:'t1',band:1,enabled:false,frequency_hz:1000,gain_db:-4.5,q:1,type:'bell',plugin_index:2,expected_plugin_instance_id:'eq-1',persist:true});
 assert.equal(eq.bands[1].gain_db,-4.5);await editor.undo();assert.equal(eq.bands[1].gain_db,0);
});
test('the EQ of a track keeps its own calls, and an answer about another bus is refused',async()=>{
 const lane=eqOf({laneId:'l1'});await lane.editor.load();await lane.editor.set(0,'q',2,{commit:true});assert.equal(lane.calls[0][0],'getLaneEq');assert.equal(lane.calls[1][0],'setLaneEqBand');assert.equal(lane.calls[1][1].expected_plugin_type,'native-eq');assert.equal(lane.calls[1][1].lane_id,'l1');
 await assert.rejects(eqOf({busId:'master'},{busId:'bus-2'}).editor.load());assert.throws(()=>new NativeEqEditor({call(){},projectId:'p1',pluginIndex:0}));assert.throws(()=>new NativeEqEditor({call(){},projectId:'p1',laneId:'l',busId:'b',pluginIndex:0}));
});
test('the requests fit the published Freestyle API',async()=>{
 const spec=JSON.parse(fs.readFileSync(new URL('./docs/studio-openapi.json',import.meta.url),'utf8')),adapter=new StudioApiAdapter({},{spec});
 const plan=async(name,args)=>(await adapter.resolve(...adapter.arguments_(name,args)))[0];
 const text=async(name,args)=>JSON.stringify(await plan(name,{project_id:'p1',...args}));
 assert.match(await text('getBusEq',{bus_id:'master'}),/getBusEq/);
 assert.match(await text('setBusEqBand',{bus_id:'master',band:3,enabled:true,frequency_hz:900,gain_db:2,q:1,type:'bell',plugin_index:0,expected_plugin_instance_id:'eq-1',persist:true,idempotency_key:'12345678'}),/setBusEqBand/);
 assert.match(await text('set_bus_plugin_parameter',{bus_id:'master',plugin_index:0,parameter_index:1,value:2,idempotency_key:'12345678'}),/"value":2/);
});
test('a click on the EQ of Master opens its bands; another own effect opens its values',()=>{
 const opened=[],panel=new AudacityEffectsPanel({},{createController(){},openEditor:(plugin,target)=>opened.push(['bands',target]),openParameters:channel=>opened.push(['values',channel.id])});
 const section={kind:'master',controller:{target:{kind:'bus',id:'master'}}};
 panel.openPlugin(section,{index:1,type_id:'native-eq',name:'EQ'});panel.openPlugin(section,{index:0,type_id:'native-reverb',format:'native',hasEditor:false,name:'Reverb'});
 assert.deepEqual(opened,[['bands',{busId:'master',index:1}],['values','master']]);
});
/** A chain whose every write takes until `answer()`; the panel paints into nothing. */
const slowChain=names=>{
 const waiting=[],sent=[],controller={target:{kind:'bus',id:'master'},plugins:names.map((name,index)=>({index,name,instance_id:name.toLowerCase(),bypassed:false})),refreshPlugins:async()=>{}};
 const write=(text,apply)=>{sent.push(text);return new Promise((ok,no)=>waiting.push({ok:()=>{apply();controller.plugins=controller.plugins.map((plugin,index)=>({...plugin,index}));ok({});},no}));};
 Object.assign(controller,{bypass:plugin=>write(`${plugin.name} ${plugin.bypassed?'on':'off'}`,()=>{controller.plugins=controller.plugins.map(item=>item.instance_id===plugin.instance_id?{...item,bypassed:!plugin.bypassed}:item);}),
  loadPlugin:id=>write(`add ${id}`,()=>{controller.plugins=[...controller.plugins,{name:id,instance_id:id.toLowerCase(),bypassed:false}];}),
  remove:plugin=>write(`remove ${plugin.name}`,()=>{controller.plugins=controller.plugins.filter(item=>item.instance_id!==plugin.instance_id);}),
  move:(plugin,to)=>write(`${plugin.name} to ${to}`,()=>{const rest=controller.plugins.filter(item=>item.instance_id!==plugin.instance_id);rest.splice(to,0,plugin);controller.plugins=rest;})});
 const errors=[],panel=new AudacityEffectsPanel({},{createController(){},onError:error=>errors.push(error.message)}),section={kind:'master',controller};panel.sections.master=section;
 const settle=()=>new Promise(done=>setTimeout(done,0));
 return{panel,section,sent,errors,settle,answer:async(refuse=null)=>{await settle();const next=waiting.shift();refuse?next.no(new Error(refuse)):next.ok();await settle();},shown:()=>shownEffects(controller.plugins,section.changes).map(row=>row.name+(row.bypassed?' (off)':'')).join(', '),row:name=>shownEffects(controller.plugins,section.changes).find(row=>row.name===name)};
};
test('changes of an effect chain show at once and none is refused while another is being saved',async()=>{
 const c=slowChain(['EQ','Reverb']);
 c.panel.add(c.section,{id:'OTT',name:'OTT'});assert.equal(c.shown(),'EQ, Reverb, OTT');
 c.panel.bypass(c.section,c.row('EQ'),true);assert.equal(c.shown(),'EQ (off), Reverb, OTT');
 c.panel.remove(c.section,c.row('Reverb'));assert.equal(c.shown(),'EQ (off), OTT');
 await c.settle();assert.deepEqual(c.sent,['add OTT'],'one write at a time for a chain');
 await c.answer();assert.equal(c.shown(),'EQ (off), OTT');await c.answer();await c.answer();
 assert.deepEqual(c.sent,['add OTT','EQ off','remove Reverb']);assert.equal(c.shown(),'EQ (off), OTT');assert.deepEqual(c.section.changes,[]);assert.deepEqual(c.errors,[]);
});
test('switching an effect to and fro sends only the last position',async()=>{
 const c=slowChain(['EQ','Reverb']);c.panel.bypass(c.section,c.row('EQ'),true);await c.settle();
 for(const value of [false,true,false])c.panel.bypass(c.section,c.row('EQ'),value);assert.equal(c.shown(),'EQ, Reverb');
 await c.answer();await c.answer();assert.deepEqual(c.sent,['EQ off','EQ on']);assert.equal(c.shown(),'EQ, Reverb');
});
test('an effect moves by its place when its turn comes, and a refused change goes back and says why',async()=>{
 const c=slowChain(['EQ','Reverb','OTT']);c.panel.remove(c.section,c.row('EQ'));c.panel.move('master',c.row('OTT').index,c.row('Reverb').index);assert.equal(c.shown(),'OTT, Reverb');
 await c.answer();await c.answer();assert.deepEqual(c.sent,['remove EQ','OTT to 0']);assert.equal(c.shown(),'OTT, Reverb');
 c.panel.bypass(c.section,c.row('OTT'),true);assert.equal(c.shown(),'OTT (off), Reverb');await c.answer('The engine said no.');
 assert.equal(c.shown(),'OTT, Reverb');assert.equal(c.panel.status,'The engine said no.');assert.deepEqual(c.errors,['The engine said no.']);
});
