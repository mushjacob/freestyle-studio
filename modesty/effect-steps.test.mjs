/** Changes in the effects panel show at once, are sent in order, and each is one step of Undo. */
import test from 'node:test';import assert from 'node:assert/strict';
import {AudacityEffectsPanel,shownEffects} from './audacity-effects-panel.js';
import {PluginChainHistory} from './mixer-tools.js';
import {ShownSteps} from './project-layers.js';
const names=section=>shownEffects(section.controller.plugins,section.changes).map(row=>row.name+(row.pending?'…':'')+(row.bypassed?'(off)':'')).join(' ');
function rig(chain=['LABS','EQ']){
 let serial=0;const sent=[],plugin=name=>({name,instance_id:`${name}-${++serial}`,bypassed:false}),slots=rows=>rows.map((row,index)=>({...row,index}));
 const controller={plugins:slots(chain.map(plugin)),lastRemoval:null,async refreshPlugins(){},
  async loadPlugin(id){sent.push('add '+id);await null;if(controller.refuse)throw new Error('Refused.');controller.plugins=slots([...controller.plugins,plugin(id)]);},
  async bypass(row){sent.push('bypass '+row.name);controller.plugins=controller.plugins.map(item=>item.instance_id===row.instance_id?{...item,bypassed:!item.bypassed}:item);},
  async move(row,index){sent.push('move '+row.name);const rest=controller.plugins.filter(item=>item.instance_id!==row.instance_id);rest.splice(index,0,row);controller.plugins=slots(rest);},
  async remove(row,{record=true}={}){sent.push('remove '+row.name);controller.plugins=slots(controller.plugins.filter(item=>item.instance_id!==row.instance_id));
   const back={projectId:'p',label:'Remove',instanceId:row.instance_id,undo:async()=>{sent.push('back '+row.name);const rows=[...controller.plugins];rows.splice(row.index,0,row);controller.plugins=slots(rows);},redo:async()=>{controller.plugins=slots(controller.plugins.filter(item=>item.instance_id!==row.instance_id));}};
   controller.lastRemoval=back;if(record)history.record(back);}};
 const history=new PluginChainHistory(),w={steps:new ShownSteps(),step:null,getProject:()=>({id:'p'}),selection:{start:0,end:0},selectedTracks:new Set()};
 history.addEventListener('recorded',()=>w.steps.record(w.step));const panel=new AudacityEffectsPanel(w,{createController(){},history,onError:error=>panel.refused=error.message});
 const section={kind:'track',projectId:'p',controller,changes:[]};return{panel,section,controller,history,sent,w};
}
test('add, bypass, move and remove: shown with the click, saved in order, undone and redone one by one',async()=>{
 const {panel,section,controller,history,sent,w}=rig();panel.sections.track=section;
 const add=panel.add(section,{id:'Reverb',name:'Reverb'});assert.equal(names(section),'LABS EQ Reverb…');assert.deepEqual(sent,[]);await add;
 const all=[panel.bypass(section,controller.plugins[1],true)];assert.equal(names(section),'LABS EQ(off) Reverb');
 all.push(panel.move('track',2,1));assert.equal(names(section),'LABS Reverb EQ(off)');all.push(panel.remove(section,controller.plugins[0]));assert.equal(names(section),'Reverb EQ(off)');
 await Promise.all(all);assert.deepEqual(sent,['add Reverb','bypass EQ','move Reverb','remove LABS']);assert.equal(names(section),'Reverb EQ(off)');assert.equal(history.past.get('p').length,4);assert.equal(w.steps.past.length,4);
 const seen=[];for(let i=0;i<4;i++){const off=w.steps.take('undo').chain.undo();seen.push(names(section));await history.history('undo','p');off();assert.equal(names(section),seen.at(-1),'saved as it was shown');}
 assert.deepEqual(seen,['LABS Reverb EQ(off)','LABS EQ(off) Reverb','LABS EQ Reverb','LABS EQ']);
 for(const want of ['LABS EQ Reverb','LABS EQ(off) Reverb','LABS Reverb EQ(off)','Reverb EQ(off)']){const off=w.steps.take('redo').chain.redo();assert.equal(names(section).replace('…',''),want);await history.history('redo','p');off();assert.equal(names(section),want);}
});
test('a refused effect leaves the list again and is no step',async()=>{
 const {panel,section,controller,history,w}=rig();controller.refuse=true;await panel.add(section,{id:'Delay',name:'Delay'});
 assert.equal(names(section),'LABS EQ');assert.equal(panel.refused,'Refused.');assert.equal(w.steps.past.length,0);assert.equal(history.canUndo('p'),false);
});
test('Redo of a removed effect hides it also while it is still being brought back',()=>{
 const rows=shownEffects([{name:'EQ',instance_id:'e'}],[{kind:'add',name:'Delay',id:'d',made:{},before:new Set(['e'])},{kind:'remove',id:'d'}]);assert.deepEqual(rows.map(row=>row.name),['EQ']);
});
