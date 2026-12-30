import test from 'node:test';
import assert from 'node:assert/strict';
import {pluginArt,pluginArtImage} from './tl-plugin-art.js';

const live={location:{hostname:'freestyle.audio'}},local={location:{hostname:'localhost'}};
test('a catalog row and the loaded plug-in show the same picture',()=>{
 const row=pluginArt({id:'valhalla_vintage_verb'},live);assert.ok(row.startsWith('/plugin-icons/'));
 assert.equal(pluginArt({id:'e8caff92-ee51-479c-8e43-3b3ff917c2a6',type:'valhalla_vintage_verb'},live),row);assert.equal(pluginArt({id:'e8caff92',type_id:'valhalla_vintage_verb'},live),row);assert.equal(pluginArt('valhalla_vintage_verb',live),row);
});
test('a plug-in without a picture has none',()=>{for(const plugin of [{id:'native-eq'},{id:'toString'},{},null,undefined,''])assert.equal(pluginArt(plugin,live),'');assert.equal(pluginArtImage({id:'native-eq'}),'');});
test('Freestyle’s own address for a row wins; only a plain path on Freestyle is used',()=>{
 assert.equal(pluginArt({id:'labs',iconUrl:'/plugin-icons/new.png'},live),'/plugin-icons/new.png');
 for(const iconUrl of ['//other.example/a.png','https://other.example/a.png','javascript:alert(1)','/a".png'])assert.equal(pluginArt({id:'labs',iconUrl},live),'/plugin-icons/labs.png');
});
test('a local copy of the view takes the pictures from Freestyle',()=>assert.equal(pluginArt({id:'labs'},local),'https://freestyle.audio/plugin-icons/labs.png'));
