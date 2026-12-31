import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {createEffectEdits,shownEffects,effectChangeLanded,effectIdentity} from './effect-edits.js';

const tick=(ms=0)=>new Promise(resolve=>setTimeout(resolve,ms));
const chain=()=>[{index:0,instance_id:'a',name:'Reverb',bypassed:false,mix:1},{index:1,instance_id:'b',name:'Delay',bypassed:false,mix:.5},{index:2,instance_id:'c',name:'OTT',bypassed:true,mix:1}];
const names=rows=>rows.map(row=>`${row.index}:${row.name}${row.bypassed?'(off)':''}@${row.mix}`);

/** A Freestyle whose answers are held back until `open()`; `calls` is what arrived there, in order. */
function setup({kind='lane',refuse=null,plugins=chain(),presses=()=>0}={}){
 const server={plugins,calls:[],reads:0},states=new Map(),fails=[],paints=[],row={key:'r',kind,id:'t1'};let gate=Promise.resolve(),release=()=>{},refreshed=0,next=0;
 const hold=()=>{gate=new Promise(resolve=>{release=resolve;});},open=()=>release();
 const controller=(_,{chain:known})=>{const tool={plugins:known?structuredClone(known):[],trusted:!!known,catalogLoaded:true,pluginMutation:null,trust(rows){this.plugins=structuredClone(rows);this.trusted=true;return this;},savedOnlyPlugins:()=>[],
   async refreshPlugins(){server.reads++;this.plugins=structuredClone(server.plugins);},
   async write(name,apply){server.calls.push(name);await gate;if(refuse?.(name))throw Object.assign(new Error('Refused.'),{status:422});apply();this.plugins=structuredClone(server.plugins);},
   bypass(plugin){return this.write('bypass '+plugin.name,()=>{const item=server.plugins.find(x=>x.instance_id===plugin.instance_id);item.bypassed=!item.bypassed;});},
   slotMix(plugin,mix){return this.write(`mix ${plugin.name} ${mix}`,()=>{server.plugins.find(x=>x.instance_id===plugin.instance_id).mix=mix;});},
   slotMixLive(plugin,mix){server.calls.push(`live ${plugin.name} ${mix}`);return gate;},
   remove(plugin){return this.write('remove '+plugin.name,()=>{server.plugins=server.plugins.filter(x=>x.instance_id!==plugin.instance_id).map((x,index)=>({...x,index}));});},
   move(plugin,to){return this.write(`move ${plugin.name} ${to}`,()=>{const list=server.plugins,at=list.findIndex(x=>x.instance_id===plugin.instance_id);list.splice(to,0,list.splice(at,1)[0]);server.plugins=list.map((x,index)=>({...x,index}));});},
   loadPlugin(id){return this.write('add '+id,()=>{server.plugins.push({index:server.plugins.length,instance_id:'new-'+ ++next,name:id,bypassed:false,mix:1});});}};return tool;};
 states.set('r',{plugins:chain()});
 const edits=createEffectEdits({states,keyOf:item=>item.key,savedRows:()=>null,controller,stamp:()=>({}),paint:()=>paints.push(names(edits.shown(row))),refresh:async()=>{refreshed++;},fail:error=>fails.push(error.message),refreshAfterMs:5,presses});
 return{edits,row,server,fails,paints,hold,open,refreshed:()=>refreshed,plugin:id=>edits.shown(row).find(item=>item.instance_id===id)};
}

test('changes are laid over the chain in the order they were made',()=>{
 assert.deepEqual(names(shownEffects(chain(),[{kind:'bypass',id:'a',value:true},{kind:'mix',id:'b',value:.2},{kind:'move',id:'c',to:0},{kind:'remove',id:'b'},{kind:'add',id:'p',name:'EQ',type:'native-eq'}])),['0:OTT(off)@1','1:Reverb(off)@1','2:EQ@1']);
 assert.deepEqual(names(shownEffects(chain(),[{kind:'add',id:'p',name:'EQ',type:'native-eq',replaces:'b'}])),['0:Reverb@1','1:EQ@1','2:OTT(off)@1']);
 assert.equal(effectIdentity({pluginKey:'k'}),'k');
});
test('every change shows before Freestyle answers, and is sent once, in order',async()=>{
 const t=setup();t.hold();
 t.edits.bypass(t.row,t.plugin('a'));assert.equal(t.plugin('a').bypassed,true);
 t.edits.remove(t.row,t.plugin('b'));t.edits.move(t.row,t.plugin('c'),0);t.edits.add(t.row,{id:'native-eq',name:'EQ'});
 assert.deepEqual(names(t.edits.shown(t.row)),['0:OTT(off)@1','1:Reverb(off)@1','2:EQ@1']);assert.equal(t.edits.busy,true);
 t.open();await t.edits.idle();
 assert.deepEqual(t.server.calls,['bypass Reverb','remove Delay','move OTT 0','add native-eq']);assert.equal(t.server.reads,0,'a track needs no read before a write');
 assert.deepEqual(names(t.edits.shown(t.row)),['0:OTT(off)@1','1:Reverb(off)@1','2:native-eq@1']);assert.deepEqual(t.fails,[]);
 await tick(15);assert.equal(t.refreshed(),1);
});
test('a control turned again before its value was sent sends only the last one',async()=>{
 const t=setup();t.hold();t.edits.bypass(t.row,t.plugin('c'));await tick();
 for(const mix of [.9,.6,.3])t.edits.mix(t.row,t.plugin('a'),mix);
 assert.equal(t.plugin('a').mix,.3);t.open();await t.edits.idle();assert.deepEqual(t.server.calls,['bypass OTT','mix Reverb 0.3']);
});
test('on and off again before anything was sent writes nothing',async()=>{
 const t=setup();t.hold();t.edits.mix(t.row,t.plugin('b'),.1);await tick();
 t.edits.bypass(t.row,t.plugin('a'));t.edits.bypass(t.row,t.plugin('a'));t.open();await t.edits.idle();
 assert.deepEqual(t.server.calls,['mix Delay 0.1']);assert.equal(t.plugin('a').bypassed,false);
});
test('a refused change goes back and says why once; the ones behind it still arrive',async()=>{
 const t=setup({refuse:name=>name.startsWith('remove')});t.hold();
 t.edits.remove(t.row,t.plugin('a'));t.edits.bypass(t.row,t.plugin('b'));assert.equal(t.edits.shown(t.row).length,2);
 t.open();await t.edits.idle();assert.deepEqual(t.fails,['Refused.']);assert.deepEqual(names(t.edits.shown(t.row)),['0:Reverb@1','1:Delay(off)@0.5','2:OTT(off)@1']);
});
test('while a mix is dragged one live value is on its way, the newest follows, and the saved one comes last',async()=>{
 const t=setup();t.hold();for(const mix of [.9,.8,.7])t.edits.mixLive(t.row,t.plugin('a'),mix);await tick();
 assert.deepEqual(t.server.calls,['live Reverb 0.9']);t.edits.mix(t.row,t.plugin('a'),.6);assert.equal(t.plugin('a').mix,.6);await tick();assert.equal(t.server.calls.length,1);
 t.open();await t.edits.idle();assert.deepEqual(t.server.calls,['live Reverb 0.9','mix Reverb 0.6']);
});
test('an effect can be changed while it is still being added',async()=>{
 const t=setup();t.hold();const added=t.edits.add(t.row,{id:'native-eq',name:'EQ'}),row=t.edits.shown(t.row).at(-1);assert.equal(row.adding,true);
 t.edits.bypass(t.row,row);assert.equal(t.edits.shown(t.row).at(-1).bypassed,true);t.open();await t.edits.idle();
 assert.equal((await added).instance_id,'new-1');assert.deepEqual(t.server.calls,['add native-eq','bypass native-eq']);assert.equal(t.server.plugins.at(-1).bypassed,true);
});
test('a bus is read before it is written',async()=>{
 const t=setup({kind:'bus'});await t.edits.bypass(t.row,t.plugin('a'));assert.equal(t.server.reads,1);assert.deepEqual(t.server.calls,['bypass Reverb']);
});
test('an effect somebody else removed is said once and disappears',async()=>{
 const t=setup();t.server.plugins=t.server.plugins.filter(item=>item.instance_id!=='a');
 const before=t.plugin('a');t.edits.confirmed(t.row).shift();await t.edits.bypass(t.row,before);
 assert.deepEqual(t.fails,['Reverb is no longer on this track.']);assert.equal(t.plugin('a'),undefined);
});
test('whether a change arrived can be told from the chain',()=>{
 const rows=chain(),before=new Set(['a','b','c']);
 assert.equal(effectChangeLanded({kind:'bypass',id:'c',value:true},rows,before),true);assert.equal(effectChangeLanded({kind:'mix',id:'b',value:.4},rows,before),false);
 assert.equal(effectChangeLanded({kind:'remove',id:'z'},rows,before),true);assert.equal(effectChangeLanded({kind:'move',id:'c',to:2},rows,before),true);assert.equal(effectChangeLanded({kind:'add'},rows,before),false);
});
test('every mixer view has the same queue',()=>{
 const file=view=>new URL(`../${encodeURIComponent(view)}/effect-edits.js`,import.meta.url),own=readFileSync(new URL('./effect-edits.js',import.meta.url),'utf8');
 for(const view of ['Trashlab','Illogic Amateur','Illogic Amateur Classic','Street Band','Disabelton'])if(existsSync(file(view)))assert.equal(readFileSync(file(view),'utf8'),own,view);
});
test('a project read that is older than the last change does not undo it on the screen; a later one counts',async()=>{
 let saved=chain();const states=new Map([['r',{plugins:chain()}]]),row={key:'r',kind:'lane'};let reads=0;
 const edits=createEffectEdits({states,keyOf:item=>item.key,savedRows:()=>saved,stamp:()=>({}),freshMs:60,controller:()=>({plugins:[],async refreshPlugins(){reads++;this.plugins=[{...chain()[0],bypassed:true}];}})});
 assert.equal(edits.shown(row).length,3);saved=chain().slice(0,2);assert.equal(edits.shown(row).length,3,'not taken at once');
 await tick(400);assert.equal(reads,1);assert.deepEqual(names(edits.shown(row)),['0:Reverb(off)@1'],'Freestyle was asked');
 await tick(80);saved=chain().slice(0,1);assert.deepEqual(names(edits.shown(row)),['0:Reverb@1'],'somebody else’s change');
});
test('Undo pressed while a change is still being sent shows at once; the change behind it stays',async()=>{
 const t=setup();t.hold();t.edits.bypass(t.row,t.plugin('a'));await tick();t.edits.move(t.row,t.plugin('c'),0);
 assert.ok(t.edits.hideLast());assert.deepEqual(names(t.edits.shown(t.row)),['0:Reverb(off)@1','1:Delay@0.5','2:OTT(off)@1']);
 assert.ok(t.edits.hideLast());assert.equal(t.plugin('a').bypassed,false);assert.equal(t.edits.hideLast(),false);
 t.open();await t.edits.idle();assert.deepEqual(t.server.calls,['bypass Reverb','move OTT 0']);assert.deepEqual(names(t.edits.shown(t.row)),['0:OTT(off)@1','1:Reverb(off)@1','2:Delay@0.5']);
 const bus=setup({kind:'bus'});bus.hold();bus.edits.bypass(bus.row,bus.plugin('a'));assert.equal(bus.edits.hideLast(),false);bus.open();
});
test('an Undo press waits for the changes made before it, not for later ones',async()=>{
 let presses=0;const t=setup({presses:()=>presses});t.hold();t.edits.bypass(t.row,t.plugin('a'));assert.equal(t.edits.busyBefore(1),true);
 presses=1;t.edits.bypass(t.row,t.plugin('b'));assert.equal(t.edits.busyBefore(2),true);assert.equal(t.edits.busyBefore(0),true);t.open();
 const later=setup({presses:()=>1});later.hold();later.edits.bypass(later.row,later.plugin('a'));assert.equal(later.edits.busyBefore(1),false,'made after press 1');assert.equal(later.edits.busyBefore(2),true);later.open();
});
