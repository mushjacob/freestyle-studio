/** The page never asks for the camera or the microphone on its own (desktop-call.js). Joining the desktop call is
 *  muted and captures nothing; the browser's permission prompt belongs to the Mic or Camera press, one device each.
 *  Before, a desktop member in the room made every page load ask for both (Chrome's bubble covered Play and Stop). */
import test from 'node:test';
import assert from 'node:assert/strict';
import {installDesktopCall} from './desktop-call.js';

const settle=()=>new Promise(resolve=>setImmediate(resolve));
function page(){
 const asked=[],queried=[],buttons=[];
 const node=tag=>{const el={tag,style:{cssText:''},children:[],hidden:false,textContent:'',attributes:{},
  appendChild(child){el.children.push(child);child.parentNode=el;return child;},insertBefore(child){el.children.push(child);child.parentNode=el;return child;},
  setAttribute(name,value){el.attributes[name]=value;},remove(){},addEventListener(){},removeEventListener(){}};
  if(tag==='button')buttons.push(el);return el;};
 const track=kind=>({kind,readyState:'live',enabled:true,stop(){this.readyState='ended';},addEventListener(){},removeEventListener(){}});
 const navigator={permissions:{query:async descriptor=>{queried.push(descriptor.name);return {state:'prompt'};}},
  mediaDevices:{getUserMedia:async options=>{asked.push(options);return {getTracks:()=>Object.keys(options).filter(kind=>options[kind]).map(track)};}}};
 const doc={body:node('body'),hidden:false,createElement:node,addEventListener(){},removeEventListener(){},defaultView:{navigator,addEventListener(){},removeEventListener(){}}};
 const parent=node('div'),anchor=node('span');parent.appendChild(anchor);
 let presence=null;
 const room={selfId:()=>'web-me',peers:()=>[{id:'mac-1',name:'Ana',daw:'FL Studio',dawConnected:true}],sendSignal:()=>true,
  onSignal:()=>()=>{},onPresence:cb=>{presence=cb;return()=>{};},onState:()=>()=>{}};
 const call=installDesktopCall({room,anchor,doc,desktop:daw=>daw==='FL Studio',toast(){},activeProject:()=>'project-1'});
 return {call,asked,queried,buttons,presence:()=>presence(room.peers())};
}
test('a desktop member in the room joins the call muted and asks for no device and no permission state',async t=>{
 const {call,asked,queried,buttons,presence}=page();t.after(()=>call.stop());
 call.refresh();presence();call.refresh();await settle();await settle();
 assert.equal(buttons.find(button=>/call/.test(button.textContent)).textContent,'Leave call','joined');
 assert.deepEqual(asked,[]);assert.deepEqual(queried,[]);
});
test('Mic asks for the microphone only, Camera for the camera only, each on its own press',async t=>{
 const {call,asked,buttons}=page();t.after(()=>call.stop());
 call.refresh();await settle();
 const mic=buttons.find(button=>/^Mic/.test(button.textContent)),camera=buttons.find(button=>/^Camera/.test(button.textContent));
 mic.onclick();await settle();await settle();
 assert.deepEqual(asked.map(options=>Object.keys(options)),[['audio']]);
 camera.onclick();await settle();await settle();
 assert.deepEqual(asked.map(options=>Object.keys(options)),[['audio'],['video']]);
});
