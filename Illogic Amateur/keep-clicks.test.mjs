import test from 'node:test';
import assert from 'node:assert/strict';
import {keepClicks} from './keep-clicks.js';

function button(text,{disabled=false,...dataset}={}){
 const element={tagName:'BUTTON',id:'',dataset,textContent:text,disabled,isConnected:true,clicked:0,getAttribute:()=>null,closest:()=>element,dispatchEvent(event){element.clicked++;element.last=event;},ownerDocument:{defaultView:{MouseEvent:class{constructor(type,init){Object.assign(this,{type},init);}}}}};return element;
}
function page(){
 const listeners={},waiting=[],doc={at:null,elementFromPoint:()=>doc.at,addEventListener:(name,run)=>{listeners[name]=run;},removeEventListener:name=>{delete listeners[name];}};
 const stop=keepClicks(doc,{later:run=>waiting.push(run)});
 const send=(name,target,extra={})=>listeners[name]?.({target,button:0,clientX:10,clientY:10,...extra});
 return{doc,listeners,stop,send,settle(){for(const run of waiting.splice(0))run();}};
}
const redraw=(at,old,next)=>{old.isConnected=false;at.doc.at=next;};

test('a button that is drawn again under the finger still gets its click',()=>{
 const at=page(),old=button('Add',{effect:'ott'}),next=button('Add',{effect:'ott'});at.send('pointerdown',old);redraw(at,old,next);at.send('pointerup',next);at.settle();assert.equal(next.clicked,1);
 // Buttons that act on the press (Mute, the steps) take a click without a count for a key press and would switch back.
 assert.deepEqual([next.last.type,next.last.detail,next.last.bubbles],['click',1,true]);
});
test('the usual click is left alone',()=>{
 const at=page(),old=button('Add');at.doc.at=old;at.send('pointerdown',old);at.send('pointerup',old);at.send('click',old);at.settle();assert.equal(old.clicked,0);
 const twice=page(),gone=button('Add'),next=button('Add');twice.send('pointerdown',gone);redraw(twice,gone,next);twice.send('pointerup',next);twice.send('click',next);twice.settle();assert.equal(next.clicked,0);
});
test('another button that moved there, a disabled one, a drag and a right click get nothing',()=>{
 for(const [next,up]of[[button('Remove'),{}],[button('Add',{effect:'eq'}),{}],[button('Add',{effect:'ott',disabled:true}),{}],[button('Add',{effect:'ott'}),{clientX:40}]]){const at=page(),old=button('Add',{effect:'ott'});at.send('pointerdown',old);redraw(at,old,next);at.send('pointerup',next,up);at.settle();assert.equal(next.clicked,0);}
 const at=page(),old=button('Add'),next=button('Add');at.send('pointerdown',old,{button:2});redraw(at,old,next);at.send('pointerup',next);at.settle();assert.equal(next.clicked,0);at.stop();assert.deepEqual(at.listeners,{});
});
