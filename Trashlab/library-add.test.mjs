/** + on a sound of the Browser (library-browser.js): every click adds its sound, also quick ones, also while a new project gets its
 * first track, and again after a try that did not get through. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {CloudLibraryBrowser} from './library-browser.js';

const tick=()=>new Promise(done=>setTimeout(done,5));
function fixture({register}={}){
 const h={scope:{projectId:'p1',trackId:'',loadVersion:1,contextVersion:1},selected:'pat-1',calls:[],added:[],shown:[],said:[],ids:0,fail:[]};
 const project=()=>({cloud:{projectId:h.scope.projectId,rawState:{studioApi:true}},selectedPattern:h.selected,patterns:[],channels:[]});
 h.browser=new CloudLibraryBrowser({container:null,getProject:project,getRegistrationScope:()=>h.scope,idFactory:()=>'id-'+(++h.ids),onProgress:text=>h.said.push(text),
  client:{call:async(operation,request,options)=>{h.calls.push({operation,name:request.body.name,key:options.idempotencyKey});await tick();await register?.(h);if(h.fail.length)throw h.fail.shift();const id='file-'+request.body.name;return{status:201,data:{projectId:request.path.project_id,audioFileId:id,sample:{id:'s-'+id,audioFileId:id,name:request.body.name}}};}},
  onAddStart:item=>{const entry={name:item.name,done:()=>entry.over=true};h.shown.push(entry);return entry;},
  onSampleMaterialized:async payload=>{await tick();if(h.attach)await h.attach(payload);h.added.push(payload);}});
 h.browser.render=()=>{};h.browser.addAvailability=()=>({enabled:true});
 h.sound=name=>({id:'sound-'+name,name,_libraryView:'sounds',_rowKind:'sound',materializable:true,canAdd:true,register:{catalog_sound_id:'cat-'+name}});return h;
}

test('quick clicks: each sound is shown at once and added, one after the other',async()=>{
 const h=fixture(),all=['Kick','Snare','Hat'].map(name=>h.browser.addSound(h.sound(name)));
 assert.deepEqual(h.shown.map(entry=>entry.name),['Kick','Snare','Hat'],'shown with the click');
 await Promise.all(all);assert.deepEqual(h.added.map(payload=>payload.source.audioFileId),['file-Kick','file-Snare','file-Hat']);
 assert.ok(h.added.every((payload,index)=>payload.shown===h.shown[index]));assert.ok(h.shown.every(entry=>entry.over));
});
test('a new project that gets its first track and loads again meanwhile is still the same project',async()=>{
 const h=fixture({register:h=>{h.scope={projectId:'p1',trackId:'first',loadVersion:2,contextVersion:4};h.selected='pat-2';}});
 await h.browser.addSound(h.sound('Kick'));assert.equal(h.added.length,1);h.added[0].guard();
});
test('a sound is never added to another project',async()=>{
 const h=fixture({register:h=>{h.scope={...h.scope,projectId:'p2'};}});
 await assert.rejects(h.browser.addSound(h.sound('Kick')),/Another project/);assert.equal(h.added.length,0);assert.equal(h.shown[0].over,true,'what was shown for it goes');
 const waiting=fixture(),first=waiting.browser.addSound(waiting.sound('Kick')),second=waiting.browser.addSound(waiting.sound('Snare'));
 waiting.scope={...waiting.scope,projectId:'p2'};await assert.rejects(first);await assert.rejects(second,/Another project/);assert.ok(waiting.calls.every(call=>call.name!=='Snare'));
});
test('a try without an answer is repeated with the same key, and others are not held up',async()=>{
 const h=fixture();h.fail.push(new Error('connection lost'));
 await assert.rejects(h.browser.addSound(h.sound('Kick')));await h.browser.addSound(h.sound('Snare'));await h.browser.addSound(h.sound('Kick'));
 assert.deepEqual(h.added.map(payload=>payload.source.name),['Snare','Kick']);
 assert.equal(h.calls[2].key,h.calls[0].key);assert.notEqual(h.calls[1].key,h.calls[0].key);
 await h.browser.addSound(h.sound('Kick'));assert.notEqual(h.calls[3].key,h.calls[0].key,'the same sound once more is a new one');
});
test('when only the last step did not get through, the next try says so',async()=>{
 const h=fixture();h.attach=()=>{h.attach=null;throw new Error('no answer');};
 await assert.rejects(h.browser.addSound(h.sound('Kick')));await h.browser.addSound(h.sound('Kick'));
 assert.equal(h.added.length,1);assert.equal(h.added[0].retry,true);
});
