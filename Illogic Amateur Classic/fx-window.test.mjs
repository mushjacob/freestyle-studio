import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {NATIVE_SETTINGS,settingsOf} from './native-settings.js';
import {ARTS} from './fx-art.js';import {FACES,SHAPES,SECTIONS,hasFace,partsOf,placeControls,reader,turnOf,valueAt,middleOf,slug,shortValue,tunerText} from './fx-faces.js';
import {choicesOf,wordsOf,ringPath} from './fx-window.js';import {mountPluginFaceTab,faceItems} from './fx-plugin-tab.js';
const itemsOf=settingsOf;
const spread=type=>{const items=itemsOf(type),parts=partsOf(type,items),face=FACES[type]||SHAPES[parts.kind];return{items,parts,face};};
test('every effect of Freestyle has its own look, and no setting gets lost',()=>{
 const plates=new Set();
 for(const type of Object.keys(NATIVE_SETTINGS)){
  assert.ok(hasFace({type_id:type}),type);const {items,parts,face}=spread(type),shown=[];plates.add(face.plate);
  for(const row of placeControls(parts.kind==='face'?face:{},parts.rest))shown.push(...row.map(cell=>cell.item.id));
  for(const item of [...parts.faders||[],...parts.crossovers||[],...(parts.bands||[]).flatMap(band=>[...band.fields.values()])])shown.push(item.id);
  for(const one of parts.sections||[])shown.push(one.power.id,...placeControls(SECTIONS[one.key]||{},one.items).flat().map(cell=>`${one.key}_${cell.item.id}`));
  const wanted=items.map(item=>item.id).filter(id=>!/^order_/.test(id)&&!(face.hide||[]).includes(id));assert.deepEqual([...shown].sort(),[...wanted].sort(),type);
  for(const row of face.rows||[])for(const spec of row)assert.ok(items.some(item=>item.id===spec.split('|')[0]),`${type}: ${spec}`);
 }
 assert.equal(plates.size,Object.keys(NATIVE_SETTINGS).length,'no two effects share a plate');assert.equal(hasFace({type_id:'native-eq'}),false);assert.equal(hasFace({type_id:'some-vst'}),false);
});
test('the pictures can be drawn at every setting',()=>{
 for(const type of Object.keys(NATIVE_SETTINGS)){const {items,parts,face}=spread(type);if(!face.art)continue;const [name,w,h]=face.art;
  for(const at of [null,0,.5,1])for(const t of [0,1.7]){const x=reader(items,item=>at===null?item.control.value:valueAt(item.control,at),{faders:parts.faders||[],bands:parts.bands||[],crossovers:parts.crossovers||[]});assert.doesNotMatch(ARTS[name](x,{w,h,t}),/NaN|undefined|Infinity/,`${type} at ${at}`);}}
 for(const [key,shape]of Object.entries(SECTIONS)){const {parts}=spread('native-effects'),one=parts.sections.find(section=>section.key===key);assert.ok(one,key);assert.doesNotMatch(ARTS[shape.art[0]](reader(one.items,item=>item.control.value,{as:shape.as||{}}),{w:shape.art[1],h:shape.art[2],t:1}),/NaN|undefined/);}
});
test('a knob covers its whole range and comes back to its value',()=>{
 for(const type of Object.keys(NATIVE_SETTINGS))for(const item of itemsOf(type)){const {control}=item;assert.equal(valueAt(control,0),control.min);assert.equal(valueAt(control,1),control.max,`${type} ${item.id}`);const again=valueAt(control,turnOf(control,control.value));assert.ok(Math.abs(again-control.value)<=Math.max(1e-6,control.step),`${type} ${item.id} ${control.value} ${again}`);assert.ok(wordsOf(item,control.value).length>0);}
 assert.equal(middleOf({min:-12,max:12}),.5);assert.equal(middleOf({min:0,max:10}),0);assert.equal(ringPath(.5,.5),'');assert.match(ringPath(0,1),/A44 44 0 1 1/);
});
test('words instead of numbers',()=>{
 const tremolo=itemsOf('native-tremolo').find(item=>item.id==='shape');assert.deepEqual(choicesOf(tremolo).map(choice=>choice.label),['Sine','Triangle','Square']);
 const scale=itemsOf('tuun').find(item=>item.id==='scale');assert.deepEqual(choicesOf(scale),[{label:'Chromatic',value:0},{label:'Major',value:.5},{label:'Minor',value:1}]);
 assert.equal(tunerText('key',9/11),'A');assert.equal(shortValue({form:'physical',unit:'Hz',min:20,max:20000},4000),'4 kHz');assert.equal(shortValue({form:'physical',unit:'dB',min:-12,max:12},3),'+3.0 dB');
 assert.equal(choicesOf(itemsOf('native-reverb')[0]),null);
});
test('the styles know every plate',()=>{const css=readFileSync(new URL('./fx-window.css',import.meta.url),'utf8');for(const face of [...Object.values(FACES),...Object.values(SHAPES)])assert.ok(css.includes(`.fx-plate-${face.plate}{`),face.plate);});
// ── in the plug-in window
const node=()=>({dataset:{},style:{},className:'',classList:{add(){}},setAttribute(){},prepend(){},after(){}});
function setup({channel='unavailable',parameters=true}={}){
 const calls=[],controller={parameters:[],historyPreviewValues:null,parameterWriteValue:()=>undefined,parameterControl:row=>({form:'physical',min:0,max:100,step:1,unit:'%',value:row.value}),liveParameter:(plugin,index,value)=>{calls.push(['live',index,value]);return channel;},queueParameter:async(plugin,index,value)=>{calls.push(['queue',index,value]);}};
 const fill=()=>{controller.parameters=[{id:'mix_pct',index:3,name:'Mix',physicalDefault:30,value:40}];};if(parameters)fill();let hooks;
 const tab=mountPluginFaceTab({dialog:node(),content:{querySelector:node},controller,plugin:{type_id:'native-reverb',name:'Reverb'},begin:index=>calls.push(['begin',index]),write:async(index,value,early)=>{calls.push(['write',index,value,...early?[early]:[]]);},menu(){},document:{createElement:node},mount:given=>{hooks=given;return{paint(){},close(){}};}});
 return{calls,controller,fill,tab,hooks};
}
test('turning sends the newest value every so often, letting go saves once',async()=>{
 const {calls,hooks,tab}=setup(),[item]=hooks.items();assert.equal(item.reset,30);assert.equal(hooks.read(item),40);
 hooks.live(item,41);hooks.live(item,45);hooks.live(item,50);await new Promise(done=>setTimeout(done,190));assert.deepEqual(calls.filter(call=>call[0]==='queue'),[['queue',3,50]]);
 hooks.live(item,60);hooks.commit(item,61);await new Promise(done=>setTimeout(done,190));assert.deepEqual(calls.filter(call=>['queue','write'].includes(call[0])),[['queue',3,50],['write',3,61]]);assert.equal(calls[0][0],'begin');tab.close();
});
test('a control used before Freestyle has answered is handed over at once, with what was shown and a way to find it later',async()=>{
 const first=setup();first.hooks.items();const {calls,controller,hooks,tab,fill}=setup({parameters:false}),[item]=hooks.items();assert.equal(item.id,'mix_pct','known from the last window');
 hooks.live(item,10);assert.deepEqual(calls,[]);hooks.commit(item,12);const [[,index,value,early]]=calls;assert.deepEqual([index,value,early.was,early.now()],[3,12,30,undefined]);controller.turnedValues=new Map([[3,{value:12}]]);assert.equal(hooks.read(item),12);fill();tab.paint();assert.equal(early.now(),3);assert.equal(calls.length,1);assert.equal(faceItems(first.controller,'native-reverb').length,1);
});
test('other plug-ins keep their own window',()=>{assert.equal(mountPluginFaceTab({dialog:node(),content:{querySelector:node},controller:{parameters:[]},plugin:{type_id:'some-vst'},document:{createElement:node}}),null);});
test('no dialog rule of the studio around it can restyle a face',()=>{
 const css=readFileSync(new URL('./fx-window.css',import.meta.url),'utf8'),shared=css.slice(0,css.indexOf('/* plates */')).replace(/\/\*[^]*?\*\//g,''),open=[];
 for(const [,selector,body]of shared.matchAll(/([^{}]+)\{([^{}]*)\}/g))for(const line of body.split(/;(?![^(]*\))/)){const text=line.trim();if(!text||text.startsWith('--')||text.endsWith('!important')||selector.includes('.fx-art ')&&/^(opacity|stroke-width):/.test(text))continue;open.push(selector.trim()+' '+text);}
 assert.deepEqual(open,[]);assert.ok(shared.length>5000);
});
