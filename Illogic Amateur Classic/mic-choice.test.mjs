// Which microphone: asked once per tab, never a virtual device by itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import {ASK_AGAIN_MS,LIST_MS,MicChoice,microphoneReady,microphoneMenu} from './mic-choice.js';

const memory=()=>{const rows=new Map();return{getItem:key=>rows.get(key)??null,setItem:(key,value)=>rows.set(key,value),rows};};
const row=(deviceId,label)=>({deviceId,label}),BLACKHOLE=row('bh','BlackHole 2ch (Virtual)'),BUILT_IN=row('mic','MacBook Pro Microphone (Built-in)'),USB=row('usb','Scarlett 2i2 USB');
const button={getBoundingClientRect:()=>({left:10,bottom:20})};
function setup(inputs,{tab=memory(),store=memory()}={}){const used=[],choice=new MicChoice({recording:{inputs:async()=>inputs},use:input=>used.push(input),media:{},tab,store});return{choice,used,tab,store};}
function ask(choice){const shown=[],started=[];return{shown,started,ready:()=>microphoneReady(choice,{button,menu:(event,items)=>shown.push(items),start:input=>started.push(input.deviceId)})};}

test('the first take of a tab asks; the answer starts it, and the next takes do not ask again',async()=>{
 const {choice,used}=setup([row('default','Default - BlackHole 2ch'),BLACKHOLE,BUILT_IN,USB]),at=ask(choice);
 assert.equal(await at.ready(),false);const [heading,...rows]=at.shown[0];assert.equal(heading.disabled,true);assert.deepEqual(rows.map(item=>item[0]),[BUILT_IN.label,USB.label,BLACKHOLE.label],'real microphones first, "Default" not listed twice');assert.equal(used.length,0,'nothing is chosen for the person');
 rows[1][2]();assert.deepEqual(at.started,['usb']);assert.deepEqual(used.map(input=>input.deviceId),['usb']);assert.equal(choice.label,USB.label);
 assert.equal(await at.ready(),true);assert.equal(at.shown.length,1);
});
test('the same tab after a reload keeps the choice; a new tab asks with the last one marked',async()=>{
 const inputs=[BLACKHOLE,BUILT_IN,USB],first=setup(inputs);first.choice.choose(USB);
 const reloaded=setup(inputs,{tab:first.tab,store:first.store});assert.equal(reloaded.choice.deviceId,'usb');assert.deepEqual(reloaded.used.map(input=>input.deviceId),['usb']);assert.equal(await ask(reloaded.choice).ready(),true);
 const other=setup(inputs,{store:first.store}),at=ask(other.choice);assert.equal(await at.ready(),false);assert.deepEqual(at.shown[0].slice(1).map(item=>item[1]),['','✓','']);
});
test('a microphone that was unplugged is asked for again',async()=>{
 const first=setup([BUILT_IN,USB]);first.choice.choose(USB);const later=setup([BLACKHOLE,BUILT_IN],{tab:first.tab,store:first.store});assert.equal(await ask(later.choice).ready(),false);
});
test('one input only: it is taken without a question. No list at all: the take starts as before',async()=>{
 const single=setup([row('default','Default'),BUILT_IN]);assert.equal(await ask(single.choice).ready(),true);assert.equal(single.choice.deviceId,'mic');
 const none=setup([]);assert.equal(await ask(none.choice).ready(),true);assert.equal(none.choice.deviceId,'');
 assert.equal(await microphoneReady(null,{}),true,'a view without the choice (outside Freestyle)');
});
test('the browser names its inputs only after permission: it is asked for once, and let go at once',async()=>{
 let allowed=false,stopped=0,asked=0;const choice=new MicChoice({recording:{inputs:async()=>[BLACKHOLE,BUILT_IN].map(input=>allowed?input:{...input,label:''})},media:{async getUserMedia(){asked++;allowed=true;return{getTracks:()=>[{stop:()=>stopped++}]};}},tab:memory(),store:memory()});
 assert.deepEqual((await choice.inputs()).map(input=>input.deviceId),['mic','bh']);assert.deepEqual([asked,stopped],[1,1]);await choice.inputs();assert.equal(asked,1);
});
test('a second press while the list is read opens no second question',async()=>{
 const {choice}=setup([BUILT_IN,USB]),at=ask(choice),both=await Promise.all([at.ready(),at.ready()]);assert.deepEqual(both,[false,false]);assert.equal(at.shown.length,1);
});
test('the microphone menu shows the current one and changes it at any time',async()=>{
 const {choice,used}=setup([BUILT_IN,USB]);choice.choose(BUILT_IN);let items,changes=0;choice.addEventListener('change',()=>changes++);await microphoneMenu(choice,{button,menu:(event,list)=>items=list});
 assert.deepEqual(items.slice(1).map(item=>item[1]),['✓','']);items[2][2]();assert.equal(choice.deviceId,'usb');assert.equal(changes,1);assert.equal(used.at(-1).deviceId,'usb');
 const empty=setup([]);await microphoneMenu(empty.choice,{button,menu:(event,list)=>items=list});assert.equal(items[1].label,'No microphone found');
});
test('a browser that does not answer: the list is given up after a moment, and Record pressed again asks anew',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const settle=async()=>{for(let i=0;i<20;i++)await Promise.resolve();},never=()=>new Promise(()=>{});
 const silent=new MicChoice({recording:{inputs:never},media:{enumerateDevices:never,getUserMedia:async()=>{throw new Error('no');}},tab:memory(),store:memory()});let answer=null;void ask(silent).ready().then(value=>{answer=value;});
 for(let i=0;i<6;i++){await settle();t.mock.timers.tick(LIST_MS);}await settle();assert.equal(answer,true,'the take starts with the browser\'s own microphone');
 let permit=null,time=0,asked=0;const waiting=new MicChoice({recording:{inputs:async()=>[BUILT_IN,USB].map(x=>permit?x:{deviceId:x.deviceId,label:''})},media:{getUserMedia:()=>{asked++;return new Promise(resolve=>{permit??=null;waiting.open=()=>{permit=true;resolve({getTracks:()=>[]});};});}},tab:memory(),store:memory()});
 const shown=[],press=()=>microphoneReady(waiting,{button,menu:(event,items)=>shown.push(items),start(){},now:()=>time}),first=press();await settle();assert.equal(await press(),false,'the browser is still asking');assert.equal(asked,1);
 time=ASK_AGAIN_MS;const second=press();await settle();assert.equal(asked,2);waiting.open();assert.equal(await second,false);assert.equal(shown.length,1);void first;
});
