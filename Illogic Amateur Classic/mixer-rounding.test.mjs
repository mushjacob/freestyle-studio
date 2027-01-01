/** Freestyle's engine keeps levels as 32-bit numbers: a saved level comes back a hair different. The fader and the pan knob go on all the same. */
import test from 'node:test';import assert from 'node:assert/strict';
import {MixerStripView} from './mixer-strip-view.js';import {attachMixerPanKnob} from './mixer-pan-knob.js';
const SAVED=.15861389275221005,ENGINE=Math.fround(SAVED);
const row=(value,origin='saved')=>{const target={kind:'lane',laneId:'l'},one={enabled:true,supported:true,target};return{key:'l',kind:'lane',id:'l',name:'L',runtime:{status:'rest'},controls:{gain:one,pan:one},values:{gain:{known:true,value,origin},pan:{known:true,value,origin}},verified:true,persisted:true};};
function fader(){
 let current=row(SAVED);const sent=[],attrs={setAttribute(){},style:{}},input={...attrs,disabled:false,isConnected:true,value:String(SAVED),min:'0',max:'4',step:'0.01',dataset:{},_mixerUIBounds:{min:0,max:4,step:.01},_mixerRenderScope:{project:'p'},_mixerDOMBefore:SAVED},display={...attrs,dataset:{}};
 const view=Object.assign(Object.create(MixerStripView.prototype),{getModel:()=>({rows:[current]}),getScope:()=>({project:'p'}),getLevelBounds:()=>({min:0,max:4,step:.01}),canEditRow:()=>true,isEditable:()=>true,onLevel:packet=>{sent.push(packet.value);},onInteraction(){},onStatus(){},levelScale:null,panKnobs:[],typeControls:[],suppressed:new WeakSet(),gesture:null,frame:null,pending:0,raf:()=>1,caf(){}});
 return{view,input,display,sent,set:value=>{current=value;},drag(value,during){const held=view.begin(row(SAVED),input,display,{kind:'pointer',pointerId:1});input.value=String(value);view.preview(row(SAVED),input,display);during?.();view.finish({pointerId:1});return held;}};
}
test('the engine has rounded the level since the fader was drawn: it can still be dragged',()=>{
 assert.notEqual(ENGINE,SAVED);const t=fader();t.set(row(ENGINE,'engine'));assert.equal(t.drag(.6),true);assert.deepEqual(t.sent,[.6]);
});
test('the rounded level comes in during a drag: the drag goes on',()=>{
 const t=fader();t.drag(.6,()=>t.set(row(ENGINE,'engine')));assert.deepEqual(t.sent,[.6]);
});
test('a change without a pointer is sent over a rounded level too',()=>{
 const t=fader();t.set(row(ENGINE,'engine'));t.input.value='0.6';t.view.immediate(row(SAVED),t.input,t.display);assert.deepEqual(t.sent,[.6]);
});
test('a level somebody else has changed during a drag still ends it',()=>{
 const t=fader();t.drag(.6,()=>t.set(row(.3)));assert.deepEqual(t.sent,[]);
});
test('the pan knob: a turn goes on when its last value is saved and rounded meanwhile, and ends on another value',()=>{
 for(const [next,sent] of [[row(ENGINE,'engine'),1],[row(SAVED,'pending'),1],[row(-.5),0]]){
  let current=row(SAVED);const packets=[],window=new EventTarget(),document=Object.assign(new EventTarget(),{defaultView:window});
  const button=Object.assign(new EventTarget(),{ownerDocument:document,isConnected:true,disabled:false,dataset:{},style:{setProperty(){},removeProperty(){}},classList:{add(){}},setAttribute(){},removeAttribute(){},focus(){}});
  const knob=attachMixerPanKnob(button,row(SAVED),{getCurrentRow:()=>current,getScope:()=>({project:'p'}),onPan:packet=>{packets.push(packet.value);}}),at=(type,x)=>button.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),{button:0,isPrimary:true,pointerId:1,clientX:x,clientY:0}));
  at('pointerdown',0);at('pointermove',15);current=next;at('pointermove',30);at('pointerup',30);assert.equal(packets.length,sent,JSON.stringify(next.values.pan));if(sent)assert.ok(Math.abs(packets[0]-(SAVED+.4))<1e-6);knob.destroy();
 }
});
