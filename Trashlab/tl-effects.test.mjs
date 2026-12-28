import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pluginDisplayName} from './plugin-names.js';
import {CATEGORIES,describeEffect,effectSections,searchEffects} from './tl-effect-picker.js';
import {tunerText} from './tl-effects.js';
import {MixerToolsController} from './mixer-tools.js';

const VIEWS=['Trashlab','Vegetable Studio','Illogic Amateur','Illogic Amateur Classic','Street Band','Disabelton','modesty'];
const item=(id,name,extra={})=>({id,name,...extra});

test('the tuning effect is called Autotune in every view; other effects keep their own name',async()=>{
 assert.equal(pluginDisplayName({type_id:'tuun',name:'TUUN'}),'Autotune');assert.equal(pluginDisplayName({type_id:'native-reverb',name:'Reverb'}),'Reverb');assert.equal(pluginDisplayName(null),'Cloud plugin');
 const own=await readFile(new URL('./plugin-names.js',import.meta.url),'utf8');
 for(const view of VIEWS)assert.equal(await readFile(new URL(`../${view}/plugin-names.js`,import.meta.url),'utf8'),own,view);
});
test('the tuning effect shows words, not numbers, while a knob moves',()=>{
 assert.match(String(tunerText('Retune Speed',0)),/^0/);assert.notEqual(String(tunerText('Scale',0)),'0');
});
test('the Add Effect list: every effect is described, sorted into sections and found by name or purpose',()=>{
 const list=[item('native-reverb','Reverb'),item('native-compressor','Compressor'),item('tuun','TUUN',{category:'Pitch'}),item('some-new-effect','Brand New Thing',{requiresPro:true})];
 for(const effect of list)assert.ok(describeEffect(effect).about.length>8,effect.name);
 const sections=effectSections(list,new Set(['native-reverb'])),names=section=>sections.find(row=>row.name===section)?.items.map(row=>row.name)??[];
 assert.deepEqual(names('Favorites'),['Reverb']);assert.ok(names('Reverb').includes('Reverb'));assert.ok(sections.every(section=>CATEGORIES.some(([name])=>name===section.name)&&section.items.length));
 assert.deepEqual(new Set(sections.flatMap(section=>section.items.map(row=>row.name))),new Set(['Reverb','Compressor','Autotune','Brand New Thing']),'nothing is left out');
 assert.equal(describeEffect(list[3]).pro,true);const found=text=>searchEffects(list,text).map(row=>row.name);
 assert.equal(found('compr')[0],'Compressor');assert.deepEqual(found('autotune'),['Autotune']);assert.deepEqual(found('tuun'),[],'the old name is gone');assert.deepEqual(found('zzzz'),[]);
});
test('an effect that moves to another slot keeps its controls; another effect in its slot does not get them',()=>{
 const controller=()=>({isRestMode:true,target:{kind:'lane'},selectedIndex:5,savedSlotIndex:5,snapshot:{plugin_index:5},parameterState:{status:'ready',scope:{index:5,instance:'me'},summary:{index:5},pages:[{summary:{index:5}}]}}),move=(at,plugin)=>MixerToolsController.prototype.renumberSlot.call(at,plugin);
 const own=controller();assert.equal(move(own,{instance_id:'me',index:4}),true);assert.deepEqual([own.parameterState.scope.index,own.parameterState.summary.index,own.parameterState.pages[0].summary.index,own.selectedIndex,own.savedSlotIndex,own.snapshot.plugin_index,own.plugins[0].index],Array(7).fill(4));
 const other=controller();assert.equal(move(other,{instance_id:'you',index:5}),false);assert.equal(other.parameterState.scope.index,5);assert.equal(move({...controller(),busy:true},{instance_id:'me',index:4}),false);
});
