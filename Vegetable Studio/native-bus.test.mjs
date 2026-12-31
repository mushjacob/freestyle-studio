import test from 'node:test';import assert from 'node:assert/strict';
import {nativeBusEffects,askNativeBusEffects,busWindowNote,slotsToRead,savedSlotPosition} from './native-bus.js';
import {MixerToolsController} from './mixer-tools.js';
const row=(id,format,installed=null)=>({id,name:id,kind:'effect',format,category:'',availability:{checked:installed!==null,installed}});
const ROWS=[row('native-compressor','native'),row('native-eq','native'),row('valhalla','vst3'),row('gone','vst3',false)];
// Only what reading the catalog needs: the real methods over a stand-in for the calls to Freestyle.
const controller=(projectId,target,reply)=>{const c=Object.create(MixerToolsController.prototype);Object.defineProperties(c,{isRestMode:{value:true},canLoadPlugin:{value:true},operations:{value:new Set(['listBusPlugins','listPluginCatalog','addBusPlugin'])}});
 return Object.assign(c,{projectId,target,asked:[],paged:async()=>structuredClone(ROWS),studioCall:async request=>{c.asked.push(request);if(reply instanceof Error)throw reply;return structuredClone(reply);}});};
const closed=catalog=>catalog.filter(entry=>entry.hostGated).map(entry=>entry.id);
test('every effect is open on Master once Freestyle says the engine runs them there',async()=>{
 const c=controller('p-yes',{kind:'bus',id:'master'},{plugins:[],masterEffectsSupported:true,nativeEffectsSupported:true});
 assert.deepEqual(closed(await c.readCatalog()),['gone'],'only what the host does not have stays closed');
 assert.deepEqual(c.asked,[{operationId:'listBusPlugins',path:{project_id:'p-yes',bus_id:'master'}}]);
 assert.deepEqual(closed(await c.readCatalog({cached:true})),['gone']);assert.equal(c.asked.length,1,'a yes is not asked again');
});
test('an engine without them, an older answer or a failed one keeps them closed on a bus',async()=>{
 for(const [id,reply]of Object.entries({'p-no':{plugins:[],nativeEffectsSupported:false},'p-old':{plugins:[],masterEffectsSupported:true},'p-text':{nativeEffectsSupported:'true'},'p-fail':new Error('offline')}))
  assert.deepEqual(closed(await controller(id,{kind:'bus',id:'master'},reply).readCatalog()),['native-compressor','native-eq','gone'],id);
});
test('a track is never asked and has every effect',async()=>{
 const c=controller('p-lane',{kind:'lane',id:'l1'},{nativeEffectsSupported:false});assert.deepEqual(closed(await c.readCatalog()),['gone']);assert.equal(c.asked.length,0);
});
test('a catalog kept while the answer was no is not used after a yes',async()=>{
 const c=controller('p-later',{kind:'bus',id:'master'},{nativeEffectsSupported:false});assert.equal(closed(await c.readCatalog()).length,3);
 await askNativeBusEffects('p-later','master',async()=>({nativeEffectsSupported:true}),()=>Date.now()+31000);
 assert.deepEqual(closed(await c.readCatalog({cached:true})),['gone']);
});
test('one question at a time, a no is asked again after 30 seconds, and each bus has its own answer',async()=>{
 let asked=0,time=1000;const read=yes=>async()=>{asked++;return{nativeEffectsSupported:yes};},now=()=>time;
 await Promise.all([askNativeBusEffects('q','a',read(false),now),askNativeBusEffects('q','a',read(false),now)]);assert.equal(asked,1);
 time+=29000;assert.equal(await askNativeBusEffects('q','a',read(true),now),false);assert.equal(asked,1);
 time+=2000;assert.equal(await askNativeBusEffects('q','a',read(true),now),true);assert.equal(nativeBusEffects('q','a'),true);assert.equal(nativeBusEffects('q','b'),false);
});
test('effects that rewrite clips are offered on a track, not on a bus',async()=>{
 const rows=[...ROWS,row('native-reverse','native'),row('native-normalize','native'),row('native-reverse-delay','native')],ids=async(kind,id)=>{const c=controller('p-clips',{kind,id},{nativeEffectsSupported:true});c.paged=async()=>structuredClone(rows);return(await c.readCatalog()).map(entry=>entry.id);};
 assert.deepEqual(await ids('lane','l1'),rows.map(entry=>entry.id));assert.deepEqual(await ids('bus','master'),rows.map(entry=>entry.id).filter(id=>!['native-reverse','native-normalize'].includes(id)));
});
test('a plug-in window opens on tracks and on Master; any other bus says why it shows parameters',()=>{
 assert.equal(busWindowNote({kind:'lane',id:'l1'}),null);assert.equal(busWindowNote({kind:'bus',id:'master'}),null);assert.match(busWindowNote({kind:'bus',id:'bus-1'}),/parameters/);assert.equal(busWindowNote(null),null);
});
test('after a reload the saved effects of a bus are read live, like those of a track',()=>{
 for(const kind of ['lane','bus']){assert.equal(slotsToRead({kind},[{index:null}]),true);assert.equal(slotsToRead({kind},[{index:0}]),false);assert.equal(slotsToRead({kind},undefined),false);}
 assert.equal(slotsToRead(null,[{index:null}]),false);
});
test('the selected strip of a visible Mixer has its live slots read without a click on it, once Freestyle is free',async()=>{
 const {readFileSync}=await import('node:fs'),source=readFileSync(new URL('./app.js',import.meta.url),'utf8'),body=source.match(/\nconst mixerFxUnread=.*\n/)[0]+source.match(/let mixerFxWait=null;\n[\s\S]*?function readShownMixerFx\([\s\S]*?\n/)[0]+source.match(/\nfunction readShownMixerFx\(.*\n/)[0].slice(1);
 assert.match(source,/if\(id==='mixer'\)\{requestMixerInspection\(\);readShownMixerFx\(\);\}/);
 const renders=(plugins,{busyFor=0,shown=true}={})=>{let count=0,asked=0;new Function('setTimeout','clearTimeout','mixerShown','mixerFxReadable','currentMixerRow','mixerRowChannel','slotsToRead','renderEffects','effectEdits',`${body.split('\n').filter((line,i,all)=>all.indexOf(line)===i).join('\n')};readShownMixerFx();`)(run=>run(),()=>{},()=>shown,()=>++asked>busyFor,()=>({kind:'bus',id:'master'}),()=>({plugins}),slotsToRead,()=>{count++;},{shown:()=>plugins});return[count,asked];};
 assert.deepEqual(renders([{index:null}]),[1,1]);assert.deepEqual(renders([{index:null}],{busyFor:3}),[1,4]);assert.deepEqual(renders([{index:null}],{busyFor:1000}),[0,41]);
 assert.deepEqual(renders([{index:0,mix:1}]),[0,0]);assert.deepEqual(renders([{index:0,mix:1},{index:1}]),[1,1],'a slot whose mix is not known yet');assert.deepEqual(renders([{index:0,mix:1},{index:1,adding:true}]),[0,0],'one that is still being added');assert.deepEqual(renders([{index:null}],{shown:false}),[0,0]);
});
test('the slot of a saved effect is read as a track and as a bus name it',()=>{
 assert.equal(savedSlotPosition({position:2,pluginKey:'a'}),2);assert.equal(savedSlotPosition({chainPosition:0,pluginKey:'a'}),0);
 for(const item of [null,{},{position:-1},{chainPosition:'1'},{position:1.5}])assert.equal(savedSlotPosition(item),null);
});
