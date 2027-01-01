// A take ends in the project it was recorded in, and a project that Freestyle does not open is said at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import {CloudEngine} from './cloud-engine.js';
import {AudacityProjectSaveDialog} from './audacity-project-save-view.js';

const TAKES={starting:{recordingContext:{}},recording:{recorder:{recording:true,state:'recording'}},connecting:{recorder:{state:'connecting'}},saving:{recorder:{state:'stopping'}}};
function studio(more={},answer=()=>true){
 const calls=[],engine=Object.create(CloudEngine.prototype);
 globalThis.__freestyleStudioHost={version:1,openProject:async id=>{calls.push('open '+id);return answer(id);}};
 Object.assign(engine,{recorder:{state:'idle'},recordingContext:null,projectId:'a',ready:true,...more});return{engine,calls};
}
const copyOf=engine=>new AudacityProjectSaveDialog({getProject:()=>({id:'a'}),engine}).controller;
const WAYS={'another project':engine=>engine.openProject('b'),'a new project':engine=>engine.create('New'),'a copy':engine=>engine.duplicate('Copy'),'a DAW file':engine=>engine.importDawProject({size:1,name:'x.flp'}),'the saved copy':async engine=>copyOf(engine).openProject('b')};
test.after(()=>{delete globalThis.__freestyleStudioHost;});
for(const [way,open] of Object.entries(WAYS))test(`${way} waits for the take: nothing is made or opened while one runs`,async()=>{
 for(const [state,more] of Object.entries(TAKES)){const {engine,calls}=studio(more);await assert.rejects(open(engine),/Stop recording and finish saving the take/,state);assert.deepEqual(calls,[],state);}
});
test('without a take the page goes to the project',async()=>{const s=studio();await s.engine.openProject('b');await copyOf(s.engine).openProject('c');assert.deepEqual(s.calls,['open b','open c']);});
test('a project Freestyle does not open is said at once, in its words when it has some',async()=>{
 for(const answer of [null,false])await assert.rejects(studio({},()=>answer).engine.openProject('gone'),/did not open this project/);
 await assert.rejects(studio({},()=>{throw new Error('This project does not exist.');}).engine.openProject('gone'),/^Error: This project does not exist\.$/);
 await studio({},()=>undefined).engine.openProject('b');
});
test('the project picker stays shut while a take runs, in this view or on the page, and opens after it',async()=>{
 globalThis.window??=new EventTarget();const {openProjectPicker,pickerCheck}=await import('./cloud-panel.js'),{engine}=studio();let opened=0,phase='idle';globalThis.__freestyleStudioHost={version:1,showProjectPicker:()=>++opened,recording:{state:()=>({phase})}};pickerCheck(()=>engine.assertNoTake());
 await openProjectPicker();assert.equal(opened,1);
 for(phase of ['arming','recording','saving'])await assert.rejects(openProjectPicker(),/Stop recording and finish saving the take/,phase);phase='idle';
 for(const more of Object.values(TAKES)){const was={recorder:engine.recorder,recordingContext:engine.recordingContext};Object.assign(engine,more);await assert.rejects(openProjectPicker(),/Stop recording/);Object.assign(engine,was);}
 assert.equal(opened,1);globalThis.__freestyleStudioHost={version:1,showProjectPicker:()=>++opened};await openProjectPicker();assert.equal(opened,2,'a page without recording');
});
