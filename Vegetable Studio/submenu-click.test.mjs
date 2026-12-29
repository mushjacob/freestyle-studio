import test from 'node:test';
import assert from 'node:assert/strict';
import {bindMenu} from './context-menu.js';

test('a click on an entry whose submenu the pointer just opened leaves it open; leaving it closes it',()=>{
 const classes=new Set(),button={disabled:false,dataset:{submenu:'0'},setAttribute(name,value){this[name]=value;}};
 const sub={classList:{contains:name=>classes.has(name),toggle:(name,on)=>on?classes.add(name):classes.delete(name)},firstElementChild:button,parentElement:{querySelectorAll:()=>[]},querySelector:()=>null};button.parentElement=sub;
 bindMenu({querySelectorAll:selector=>selector.includes('submenu')?[button]:[]},[{label:'Replace',submenu:[]}],{run(){},close(){}});
 const click=()=>button.onclick({stopPropagation(){}});
 sub.onpointerenter();assert.equal(classes.has('open'),true);click();click();assert.equal(classes.has('open'),true);assert.equal(button['aria-expanded'],'true');sub.onpointerleave();assert.equal(classes.has('open'),false);click();assert.equal(classes.has('open'),true,'touch and keyboard');
});
