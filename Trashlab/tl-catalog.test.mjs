import test,{beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {catalogNow,catalogFresh,rememberCatalog,refreshCatalog,forgetCatalogs} from './tl-catalog.js';

const KEY='trashlab-catalog-1:effect',saved=new Map();
globalThis.localStorage={getItem:key=>saved.get(key)??null,setItem:(key,value)=>{saved.set(key,String(value));}};
beforeEach(()=>{saved.clear();forgetCatalogs();});

test('the very first visit has a list at once, but not one that counts as fresh',()=>{
 const effects=catalogNow('effect'),instruments=catalogNow('instrument');assert.ok(effects.length>50);assert.ok(instruments.some(row=>row.id==='labs'&&row.creatable));
 assert.equal(new Set(effects.map(row=>row.id)).size,effects.length);assert.ok(effects.every(row=>row.availability.installed===null));assert.equal(catalogFresh('effect'),false);
});
test('Freestyle’s answer replaces it, is kept for the next visit, and ages after five minutes',()=>{
 rememberCatalog('effect',[{id:'a',name:'A'}],1000);forgetCatalogs();assert.deepEqual(catalogNow('effect'),[{id:'a',name:'A'}]);
 assert.ok(catalogFresh('effect',1000+299999));assert.ok(!catalogFresh('effect',1000+300000));
});
test('an empty or broken answer never empties the list',()=>{
 const before=catalogNow('effect').length;rememberCatalog('effect',[]);rememberCatalog('effect',null);rememberCatalog('effect',[{name:'no id'}]);assert.equal(catalogNow('effect').length,before);
 forgetCatalogs();saved.set(KEY,'{broken');assert.equal(catalogNow('effect').length,before);
});
test('changing a returned row does not change the kept one',()=>{rememberCatalog('effect',[{id:'a',name:'A'}]);catalogNow('effect')[0].name='X';assert.equal(catalogNow('effect')[0].name,'A');});
test('callers at the same time share one request; a fresh list asks nothing; force asks',async()=>{
 let asked=0;const read=async()=>{asked++;return[{id:'a',name:'A'}];};
 await Promise.all([refreshCatalog('effect',read),refreshCatalog('effect',read)]);assert.equal(asked,1);
 await refreshCatalog('effect',read);assert.equal(asked,1);await refreshCatalog('effect',read,{force:true});assert.equal(asked,2);
});
test('a failed request is reported, keeps the list and can be repeated',async()=>{
 const before=catalogNow('effect').length;await assert.rejects(refreshCatalog('effect',async()=>{throw new Error('offline');}),/offline/);assert.equal(catalogNow('effect').length,before);
 await refreshCatalog('effect',async()=>[{id:'a',name:'A'}]);assert.equal(catalogNow('effect').length,1);
});
test('a browser without storage still works',()=>{
 const kept=globalThis.localStorage;globalThis.localStorage={getItem(){throw new Error('denied');},setItem(){throw new Error('denied');}};
 try{assert.ok(catalogNow('effect').length>50);rememberCatalog('effect',[{id:'a',name:'A'}]);assert.equal(catalogNow('effect').length,1);}finally{globalThis.localStorage=kept;}
});
