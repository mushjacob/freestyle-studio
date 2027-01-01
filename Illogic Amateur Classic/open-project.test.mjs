// A take ends in the project it was recorded in, and a project that Freestyle does not open is said at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import {CloudEngine} from './cloud-engine.js';

const TAKES={starting:{recordingContext:{}},recording:{recorder:{recording:true,state:'recording'}},connecting:{recorder:{state:'connecting'}},saving:{recorder:{state:'stopping'}}};
function studio(more={},answer=()=>true){
 const calls=[],engine=Object.create(CloudEngine.prototype);
 globalThis.__freestyleStudioHost={version:1,openProject:async id=>{calls.push('open '+id);const said=await answer(id);if(said!==null&&said!==false)engine.projectId=id;return said;}};
 Object.assign(engine,{recorder:{state:'idle'},recordingContext:null,projectId:'a',ready:true,loading:false,project:{id:'a'},held:{idle:async()=>{}},cancelPendingPlay(){},onStatus(){},flush:async()=>{calls.push('flush');},session:{trackId:'t',queue:null,create:async()=>{calls.push('create');return{projectId:'new',trackId:''};}},...more});
 return{engine,calls};
}
const WAYS={'another project':engine=>engine.openProject('b'),'a new project':engine=>engine.create('New'),'a copy':engine=>engine.duplicate('Copy'),'a DAW file':engine=>engine.importDawProject({size:1,name:'x.flp'}),'a project that is there already':engine=>engine.openViaHost('b'),'a project for this view':engine=>engine.load('b')};
test.after(()=>{delete globalThis.__freestyleStudioHost;});
for(const [way,open] of Object.entries(WAYS))test(`${way} waits for the take: nothing is made, saved or opened while one runs`,async()=>{
 for(const [state,more] of Object.entries(TAKES)){const {engine,calls}=studio(more);await assert.rejects(open(engine),/Stop recording and finish saving the take/,state);assert.deepEqual(calls,[],state);assert.equal(engine.projectId,'a');}
});
test('without a take the edits are saved first, then the page goes to the project',async()=>{
 let s=studio();await s.engine.openProject('b');assert.deepEqual(s.calls,['flush','open b']);
 s=studio();await s.engine.create('New');assert.deepEqual(s.calls,['flush','create','open new']);
});
test('a take that started while the last edits were being saved keeps its project too',async()=>{
 const {engine,calls}=studio();engine.flush=async()=>{engine.recordingContext={};};await assert.rejects(engine.openProject('b'),/Stop recording/);assert.deepEqual(calls,[]);
});
test('a project Freestyle does not open is said at once, in its words when it has some',async()=>{
 for(const answer of [null,false])await assert.rejects(studio({},()=>answer).engine.openProject('gone'),/did not open this project/);
 await assert.rejects(studio({},()=>{throw new Error('This project does not exist.');}).engine.openProject('gone'),/^Error: This project does not exist\.$/);
 const older=studio({},()=>undefined);await older.engine.openProject('b');assert.deepEqual(older.calls,['flush','open b']);
});
test('the project picker stays shut while a take runs, in this view or on the page, and opens after it',async()=>{
 globalThis.window??=new EventTarget();const {openProjectPicker,pickerCheck}=await import('./cloud-panel.js'),{engine}=studio();let opened=0,phase='idle';globalThis.__freestyleStudioHost={version:1,showProjectPicker:()=>++opened,recording:{state:()=>({phase})}};pickerCheck(()=>engine.assertNoTake());
 await openProjectPicker();assert.equal(opened,1);
 for(phase of ['arming','recording','saving'])await assert.rejects(openProjectPicker(),/Stop recording and finish saving the take/,phase);phase='idle';
 for(const more of Object.values(TAKES)){const was={recorder:engine.recorder,recordingContext:engine.recordingContext};Object.assign(engine,more);await assert.rejects(openProjectPicker(),/Stop recording/);Object.assign(engine,was);}
 assert.equal(opened,1);globalThis.__freestyleStudioHost={version:1,showProjectPicker:()=>++opened};await openProjectPicker();assert.equal(opened,2,'a page without recording');
});
