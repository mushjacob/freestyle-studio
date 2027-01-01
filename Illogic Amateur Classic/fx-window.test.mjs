import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {NATIVE_SETTINGS,settingsOf} from './native-settings.js';
import {ARTS,bandCurve} from './fx-art.js';import {FACES,SHAPES,SECTIONS,hasFace,partsOf,placeControls,reader,turnOf,valueAt,middleOf,slug,shortValue,tunerText} from './fx-faces.js';
import {choicesOf,wordsOf,ringPath,mountEffectFace} from './fx-window.js';import {finishTurns} from './knob-turns.js';import {mountPluginFaceTab,faceItems} from './fx-plugin-tab.js';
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
test('the shapes of an equaliser band have names and their own curves',()=>{
 const shape=itemsOf('native-automated-eq').find(item=>item.id==='band_0_shape'),names=choicesOf(shape).map(choice=>choice.label);assert.equal(names.length,16);assert.deepEqual([names[0],names[4],names[7],names[10],names[12]],['Bell','Low shelf','High shelf','Low pass','High pass']);
 const read={parameterControl:row=>({form:'physical',min:0,max:15,step:1,unit:'',value:row.value}),parameters:[{id:'band_0_shape',index:1,name:'Band 1 Shape',value:10}]};assert.equal(choicesOf(faceItems(read,'native-automated-eq')[0])[10].label,'Low pass','also when Freestyle sends no names');
 const at=(kind,far,gain=12)=>bandCurve({gain,q:1,shape:names.indexOf(kind)},far);assert.equal(at('Bell',0),12);assert.ok(at('Bell',3)<.1&&at('Bell',-3)<.1);assert.ok(at('Low shelf',-3)>11.5&&at('Low shelf',3)<.5);assert.ok(at('High shelf',3)>11.5&&at('High shelf',-3)<.5);
 assert.ok(at('Low pass',2)<-20&&Math.abs(at('Low pass',-3))<.1);assert.ok(at('High pass',-2)<-20&&Math.abs(at('High pass',3))<.1);assert.ok(Math.abs(at('Low pass',0)+3)<.1);assert.ok(at('Resonant low pass',0)>at('Low pass',0));
 for(let kind=0;kind<16;kind++)for(const far of [-7,-1,0,1,7])for(const q of [.1,1,10])assert.ok(Number.isFinite(bandCurve({gain:-30,q,shape:kind},far)));
});
test('the styles know every plate',()=>{const css=readFileSync(new URL('./fx-window.css',import.meta.url),'utf8');for(const face of [...Object.values(FACES),...Object.values(SHAPES)])assert.ok(css.includes(`.fx-plate-${face.plate}{`),face.plate);});
// ── in the plug-in window
const node=()=>({dataset:{},style:{},className:'',classList:{add(){}},setAttribute(){},prepend(){},after(){}});
function setup({channel='unavailable',parameters=true}={}){
 const calls=[],controller={parameters:[],historyPreviewValues:null,parameterWriteValue:()=>undefined,parameterControl:row=>({form:'physical',min:0,max:100,step:1,unit:'%',value:row.value}),liveParameter:(plugin,index,value)=>{calls.push(['live',index,value]);return channel;},queueParameter:async(plugin,index,value)=>{calls.push(['queue',index,value]);}};
 const fill=()=>{controller.parameters=[{id:'mix_pct',index:3,name:'Mix',physicalDefault:30,value:40}];};if(parameters)fill();let hooks;
 const tab=mountPluginFaceTab({dialog:node(),content:{querySelector:node},controller,plugin:{type_id:'native-reverb',name:'Reverb'},begin:index=>calls.push(['begin',index]),write:async changes=>{for(const {index,value,early}of changes)calls.push(['write',index,value,...early?[early]:[]]);},menu(){},document:{createElement:node},mount:given=>{hooks=given;return{paint(){},close(){}};}});
 return{calls,controller,fill,tab,hooks};
}
test('turning sends the newest value every so often, letting go saves once',async()=>{
 const {calls,hooks,tab}=setup(),[item]=hooks.items();assert.equal(item.reset,30);assert.equal(hooks.read(item),40);
 hooks.live(item,41);hooks.live(item,45);hooks.live(item,50);await new Promise(done=>setTimeout(done,190));assert.deepEqual(calls.filter(call=>call[0]==='queue'),[['queue',3,50]]);
 hooks.live(item,60);hooks.commit([{item,value:61}]);await new Promise(done=>setTimeout(done,190));assert.deepEqual(calls.filter(call=>['queue','write'].includes(call[0])),[['queue',3,50],['write',3,61]]);assert.equal(calls[0][0],'begin');tab.close();
});
test('a control used before Freestyle has answered is handed over at once, with what was shown and a way to find it later',async()=>{
 const first=setup();first.hooks.items();const {calls,controller,hooks,tab,fill}=setup({parameters:false}),[item]=hooks.items();assert.equal(item.id,'mix_pct','known from the last window');
 hooks.live(item,10);assert.deepEqual(calls,[]);hooks.commit([{item,value:12}]);const [[,index,value,early]]=calls;assert.deepEqual([index,value,early.was,early.now()],[3,12,30,undefined]);controller.turnedValues=new Map([[3,{value:12}]]);assert.equal(hooks.read(item),12);fill();tab.paint();assert.equal(early.now(),3);assert.equal(calls.length,1);assert.equal(faceItems(first.controller,'native-reverb').length,1);
});
// ── with the pointer: just enough of a page to hold the picture and the knobs
function page(type,{fresh=false}={}){
 const all=[],make=tag=>{const own={},marks=new Set(),made={tag,own,dataset:{},style:{setProperty(){}},classList:{add:(...names)=>names.forEach(name=>marks.add(name)),remove:name=>marks.delete(name),toggle(){},contains:name=>marks.has(name)},isConnected:false,offsetParent:null,children:[{addEventListener(){},setAttribute(){},classList:{}},{addEventListener(){},setAttribute(){}}],append(){},prepend(){},replaceChildren(){},insertAdjacentHTML(){},focus(){},remove(){},querySelector:()=>make('inner'),querySelectorAll:()=>[],setAttribute(name,value){made[`a:${name}`]=value;},setPointerCapture(){},getBoundingClientRect:()=>({left:0,top:0,width:400,height:200}),
   addEventListener(name,run){(own[name]??=new Set()).add(run);},removeEventListener(name,run){own[name]?.delete(run);},fire(name,event={}){for(const run of [...own[name]||[]])run({button:0,pointerId:1,clientX:0,clientY:0,deltaX:0,deltaY:0,preventDefault(){},stopPropagation(){},...event});}};all.push(made);return made;};
 const doc={createElement:make,createElementNS:(_,tag)=>make(tag),hidden:false,defaultView:{matchMedia:()=>({matches:true})}},host={ownerDocument:doc,append(){}},items=itemsOf(type),shown=new Map(items.map(item=>[item.id,item.control.value])),saved=[];
 const face=mountEffectFace({host,type,items:()=>fresh?items.map(item=>({...item,control:{...item.control,value:shown.get(item.id)}})):items,read:item=>fresh?item.control.value:shown.get(item.id),commit:changes=>{for(const {item,value}of changes)shown.set(item.id,value);saved.push(changes.map(({item})=>item.id).join('+'));},now:()=>0});
 return{face,saved,shown,items,drawing:()=>all.find(one=>one.tag==='g').innerHTML,picture:all.find(one=>one.tag==='svg'&&one.own.pointerdown),knob:id=>all.find(one=>one['a:role']==='slider'&&one['a:aria-label']===items.find(item=>item.id===id).name)};
}
test('one drag across the picture is one change, whatever it turned',()=>{
 const plain=Object.keys(FACES).filter(type=>FACES[type].drag?.x&&FACES[type].drag?.y);assert.ok(plain.length>3);
 for(const type of plain){const {drag}=FACES[type],s=page(type);s.picture.fire('pointerdown',{clientX:200,clientY:100});for(const at of [190,180,160])s.picture.fire('pointermove',{clientX:at,clientY:at-60});for(const at of [200,260])s.picture.fire('pointermove',{clientX:at,clientY:at-60});s.picture.fire('pointerup');assert.ok(s.saved.length<=1,type);assert.ok(s.saved[0].split('+').every(id=>[drag.x,drag.y].includes(id)),type);}
 const delay=page('native-delay'),{drag}=FACES['native-delay'];delay.picture.fire('pointerdown',{clientX:200,clientY:100});delay.picture.fire('pointermove',{clientX:170,clientY:70});delay.picture.fire('pointerup');assert.deepEqual(delay.saved,[`${drag.x}+${drag.y}`]);
});
test('a band of the equaliser: along, up and on are one change; straight up leaves its frequency alone',()=>{
 const s=page('native-automated-eq'),band=name=>s.items.filter(item=>item.id.endsWith(name)).map(item=>item.id);assert.ok(band('_gain_db').length>3);
 const spot=()=>{s.picture.fire('pointerdown',{clientX:200,clientY:100});s.picture.fire('pointermove',{clientX:240,clientY:60});s.picture.fire('pointermove',{clientX:250,clientY:50});s.picture.fire('pointerup');};spot();assert.equal(s.saved.length,1);const first=s.saved[0].split('+');assert.ok(first.some(id=>id.endsWith('frequency_hz'))&&first.some(id=>id.endsWith('gain_db')),s.saved[0]);
 const was=first.find(id=>id.endsWith('frequency_hz')),hz=s.shown.get(was);s.picture.fire('pointerdown',{clientX:250,clientY:50});s.picture.fire('pointermove',{clientX:250,clientY:90});s.picture.fire('pointerup');assert.equal(s.saved.length,2);assert.match(s.saved[1],/^band_\d+_gain_db$/);assert.equal(s.shown.get(was),hz);
 s.picture.fire('dblclick',{clientX:250,clientY:90});assert.equal(s.saved.length,3,'on and off is one change');
});
test('the picture follows the settings, also after they were saved and when somebody else changes them',()=>{
 for(const type of Object.keys(FACES).filter(type=>FACES[type].drag?.x)){
  const s=page(type,{fresh:true}),{x}=FACES[type].drag,item=s.items.find(one=>one.id===x),before=s.drawing();s.picture.fire('pointerdown',{clientX:200,clientY:100});const way=turnOf(item.control,item.control.value)>.5===!FACES[type].drag.left?-150:150;s.picture.fire('pointermove',{clientX:200+way,clientY:100});const turned=s.drawing();assert.notEqual(turned,before,type);s.picture.fire('pointerup');s.face.paint();assert.equal(s.drawing(),turned,type+': saved');
  s.shown.set(x,item.control.value);s.face.paint();assert.equal(s.drawing(),before,type+': taken back');
 }
 const eq=page('native-automated-eq',{fresh:true}),flat=eq.drawing();for(const [id,value]of [['band_2_enabled',1],['band_2_gain_db',12],['band_2_frequency_hz',400]])eq.shown.set(id,value);eq.face.paint();const bell=eq.drawing();assert.notEqual(bell,flat);eq.shown.set('band_2_shape',7);eq.face.paint();assert.notEqual(eq.drawing(),bell);
});
test('a turn of the wheel is saved before Undo, before the next drag and when the window closes, once',()=>{
 const s=page('native-reverb'),{id}=s.items[0],knob=s.knob(id);assert.ok(knob);const at=s.shown.get(id);
 knob.fire('wheel',{deltaY:-10});knob.fire('wheel',{deltaY:-10});assert.deepEqual(s.saved,[]);assert.equal(s.face.holding,true);finishTurns();assert.deepEqual(s.saved,[id]);assert.notEqual(s.shown.get(id),at);finishTurns();assert.equal(s.saved.length,1);
 knob.fire('keydown',{key:'ArrowUp'});knob.fire('pointerdown',{clientY:100});assert.equal(s.saved.length,2);knob.fire('pointermove',{clientY:60});knob.fire('pointerup');assert.equal(s.saved.length,3);
 knob.fire('wheel',{deltaY:10});s.face.close();assert.equal(s.saved.length,4);finishTurns();assert.equal(s.saved.length,4);
});
test('other plug-ins keep their own window',()=>{assert.equal(mountPluginFaceTab({dialog:node(),content:{querySelector:node},controller:{parameters:[]},plugin:{type_id:'some-vst'},document:{createElement:node}}),null);});
test('no dialog rule of the studio around it can restyle a face',()=>{
 const css=readFileSync(new URL('./fx-window.css',import.meta.url),'utf8'),shared=css.slice(0,css.indexOf('/* plates */')).replace(/\/\*[^]*?\*\//g,''),open=[];
 for(const [,selector,body]of shared.matchAll(/([^{}]+)\{([^{}]*)\}/g))for(const line of body.split(/;(?![^(]*\))/)){const text=line.trim();if(!text||text.startsWith('--')||text.endsWith('!important')||selector.includes('.fx-art ')&&/^(opacity|stroke-width):/.test(text))continue;open.push(selector.trim()+' '+text);}
 assert.deepEqual(open,[]);assert.ok(shared.length>5000);
});
