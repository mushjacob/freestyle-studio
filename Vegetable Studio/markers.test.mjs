import test from 'node:test';import assert from 'node:assert/strict';
import {CloudMarkers} from './cloud-markers.js';import {addMarker,renameMarker,sameMarkers} from './markers.js';
/** Freestyle gives the fields of a marker back in its own order. */
const freestyle=()=>{let markers=[],revision=0;return{sent:[],async call(name,{body}={}){if(name==='setMarkers'){markers=body.markers.map(({id,kind,name:title,tick,...rest})=>({...rest,id,kind,name:title,tick}));revision++;this.sent.push(markers.map(m=>m.name));}return{data:{markers:structuredClone(markers),revision}};}};};
test('a marker is undone and redone, although Freestyle returns its fields in another order',async()=>{
 const client=freestyle(),engine={projectId:'p',ready:true},markers=new CloudMarkers({engine,client});await markers.load();
 const added=addMarker(markers.markers,{tick:960});await markers.write(added.markers);await markers.write(renameMarker(markers.markers,added.marker.id,'Chorus'));
 assert.equal((await markers.step('undo')).label,'Edit markers');assert.equal(markers.markers[0].name,'Marker 1');await markers.step('undo');assert.equal(markers.markers.length,0);
 await markers.step('redo');await markers.step('redo');assert.equal(markers.markers[0].name,'Chorus');assert.deepEqual(client.sent.at(-1),['Chorus']);
});
test('a marker somebody else changed is not undone',async()=>{
 const client=freestyle(),engine={projectId:'p',ready:true},markers=new CloudMarkers({engine,client});await markers.load();await markers.write(addMarker([],{tick:0,name:'A'}).markers);
 markers.markers=[{...markers.markers[0],name:'B'}];await assert.rejects(async()=>markers.step('undo'),{code:'markers_changed_elsewhere'});
 assert.equal(sameMarkers([{id:'a',tick:1,name:'x'}],[{name:'x',tick:1,id:'a'}]),true);assert.equal(sameMarkers([{id:'a',tick:1,name:'x'}],[{name:'x',tick:2,id:'a'}]),false);
});
