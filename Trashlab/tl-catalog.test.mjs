import test,{beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {catalogNow,catalogFresh,rememberCatalog,refreshCatalog,forgetCatalogs,noteInstalledInstruments,withInstalled} from './tl-catalog.js';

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
test('an instrument the audio engine lacks or does not name is marked, and effects are not touched',()=>{
 noteInstalledInstruments({labs:{installed:true},kontakt_8:{installed:false}});const installed=id=>catalogNow('instrument').find(row=>row.id===id).availability.installed;
 assert.equal(installed('labs'),true);assert.equal(installed('kontakt_8'),false);assert.equal(installed('xpand2'),false);assert.ok(catalogNow('effect').every(row=>row.availability.installed===null));
 assert.equal(withInstalled([{id:'labs',name:'LABS'}])[0].availability.installed,true);
});
test('without a usable answer every instrument stays on offer, also after an earlier one',()=>{
 noteInstalledInstruments({labs:{installed:true}});for(const answer of [null,undefined,{},[],'x']){noteInstalledInstruments(answer);assert.ok(catalogNow('instrument').every(row=>row.availability.installed===null));}
});
test('what one session can play is not stored for the next',()=>{
 noteInstalledInstruments({labs:{installed:true}});rememberCatalog('instrument',[{id:'labs',name:'LABS'},{id:'xpand2',name:'Xpand!2'}]);assert.ok(!saved.get('trashlab-catalog-1:instrument').includes('installed'));
 forgetCatalogs();assert.equal(catalogNow('instrument')[1].availability,undefined);
});
