import test from 'node:test';import assert from 'node:assert/strict';
import {ProjectLayers,ShownSteps,changeRange} from './project-layers.js';import {takeTurn,holdTurn,selectionNow} from './audacity-turns.js';
const clip=(id,start,length,laneId='a')=>({id,cloudId:id,start,length,offset:0,track:0,laneId,cloudRaw:{}}),project=(...audioClips)=>({id:'p',bpm:120,clips:[],channels:[{id:'a',name:'Audio 1'}],audioClips,cloud:{timelineLaneIds:['a','b']}});
const view=(...clips)=>{const state={real:project(...clips),painted:0};state.layers=new ProjectLayers({real:()=>state.real,paint:()=>state.painted++});state.seen=()=>state.layers.draw(()=>state.layers.project().audioClips.map(row=>[row.start,row.length,row.offset]).sort((a,b)=>a[0]-b[0]));return state;};
test('an edit shows at once; the saved project stays as it is',()=>{
 const t=view(clip('x',0,8)),{end}=t.layers.add(p=>changeRange(p,{operation:'delete',laneIds:['a'],from:2,to:4,ripple:true}));
 assert.deepEqual(t.seen(),[[0,2,0],[2,4,4]]);assert.equal(t.painted,1);assert.equal(t.layers.project(),t.real,'code that is not drawing sees what is saved');assert.equal(t.real.audioClips.length,1);
 t.real=project(clip('x',0,2),{...clip('new',2,4),offset:4});assert.deepEqual(t.seen(),[[0,2,0],[2,4,4]],'nothing doubles once it is saved');end();assert.deepEqual(t.seen(),[[0,2,0],[2,4,4]]);assert.equal(t.layers.any,false);
});
test('an edit of a piece that has no name in Freestyle yet stays right when it gets one',()=>{
 const t=view(clip('x',0,8)),{end:first}=t.layers.add(p=>changeRange(p,{operation:'split',laneIds:['a'],from:3,to:3})),{end:second}=t.layers.add(p=>{p.audioClips=p.audioClips.filter(row=>row.start<3);});assert.deepEqual(t.seen(),[[0,3,0]]);
 t.real=project(clip('x',0,3),{...clip('y',3,5),offset:3});first();assert.deepEqual(t.seen(),[[0,3,0]]);second();assert.equal(t.seen().length,2);
});
test('split, trim and delete leave other lanes alone',()=>{
 const p=project(clip('x',0,8),clip('z',0,8,'b'));changeRange(p,{operation:'trim-to-selection',laneIds:['a'],from:1,to:3});assert.deepEqual(p.audioClips.map(row=>[row.id,row.start,row.length,row.offset]),[['x',1,2,1],['z',0,8,0]]);
 const q=project(clip('x',0,8),clip('later',10,2));changeRange(q,{operation:'delete',laneIds:['a'],from:0,to:8,ripple:false});assert.deepEqual(q.audioClips.map(row=>row.id),['later']);assert.equal(q.audioClips[0].start,10);
});
test('tracks: a new name and a removed track',()=>{
 const t=view(clip('x',0,4)),{end:name}=t.layers.add(p=>{p.channels[0].name='Voice';}),{end:gone}=t.layers.add(p=>{p.cloud.timelineLaneIds=p.cloud.timelineLaneIds.filter(id=>id!=='b');});
 t.layers.draw(()=>{assert.equal(t.layers.project().channels[0].name,'Voice');assert.deepEqual(t.layers.project().cloud.timelineLaneIds,['a',null]);});name();gone();assert.equal(t.real.channels[0].name,'Audio 1');
});
test('edits are saved one after another, also while a hand holds something',async()=>{
 const w={engine:{},selection:{start:1,end:2},selectedTracks:new Set([0])},log=[];let done;
 const first=takeTurn(w,'a',()=>new Promise(resolve=>{log.push('a');done=resolve;})),second=takeTurn(w,'b',async()=>{log.push('b');});await new Promise(resolve=>setTimeout(resolve,20));assert.deepEqual(log,['a']);assert.equal(w.busy,true);
 w.clipGesture={};done();await first;await new Promise(resolve=>setTimeout(resolve,30));assert.deepEqual(log,['a']);w.clipGesture=null;await second;assert.deepEqual(log,['a','b']);assert.equal(w.busy,false);
 const give=await holdTurn(w,'c');assert.equal(w.busy,true);const last=takeTurn(w,'d',async()=>log.push('d'));await new Promise(resolve=>setTimeout(resolve,20));assert.equal(log.length,2);give();give();await last;assert.equal(log.at(-1),'d');
});
test('a waiting edit keeps the selection it was made with',()=>{
 const w={selection:{start:1,end:2},selectedTracks:new Set([0]),selectedClip:'x'},then=selectionNow(w);w.selection={start:5,end:6};w.selectedClip='y';assert.deepEqual(then(()=>[w.selection.start,w.selectedClip]),[1,'x']);assert.deepEqual([w.selection.start,w.selectedClip],[5,'y']);
});
test('a new track is there at once and becomes the one Freestyle makes',()=>{
 const t=view(clip('x',0,4)),lanes=()=>t.layers.draw(()=>t.layers.project().cloud.timelineLaneIds.join()),track=id=>p=>{p.cloud.timelineLaneIds.push(id);p.channels.push({id,laneId:id,name:id});};
 const one=t.layers.add(track('pending-1')),two=t.layers.add(track('pending-2'));assert.equal(lanes(),'a,b,pending-1,pending-2');
 t.real={...t.real,cloud:{timelineLaneIds:['a','b','n1']}};assert.equal(lanes(),'a,b,n1,pending-2');one.end();assert.equal(lanes(),'a,b,n1,pending-2');t.real={...t.real,cloud:{timelineLaneIds:['a','b','n1','n2']}};assert.equal(lanes(),'a,b,n1,n2');two.end();assert.equal(lanes(),'a,b,n1,n2');
});
test('Undo and Redo show at once, also for an edit that is still being saved',async()=>{
 const t=view(clip('x',0,8)),w={engine:{},layers:t.layers,steps:new ShownSteps(),getProject:()=>t.real};let save;
 const cut=takeTurn(w,'Cut',()=>new Promise(resolve=>{save=()=>{t.real=project(clip('x',0,2),{...clip('y',2,4),offset:4});w.step.recorded=true;resolve();};}),{step:true,show:p=>changeRange(p,{operation:'delete',laneIds:['a'],from:2,to:4,ripple:true})});
 assert.equal(t.seen().length,2);const step=w.steps.take('undo'),end=t.layers.lay(step.undo);assert.deepEqual(t.seen(),[[0,8,0]]);
 await new Promise(resolve=>setTimeout(resolve,20));save();await cut;assert.deepEqual(t.seen(),[[0,8,0]],'the saved cut does not come back into the picture');t.real=project(clip('x',0,8));end();assert.deepEqual(t.seen(),[[0,8,0]]);
 const again=w.steps.take('redo');assert.equal(again,step);const redo=t.layers.lay(again.redo);assert.deepEqual(t.seen(),[[0,2,0],[2,4,4]]);w.steps.giveBack('redo',again);redo();assert.deepEqual(t.seen(),[[0,8,0]]);
 await assert.rejects(takeTurn(w,'Trim',async()=>{throw new Error('no');},{step:true,show:p=>{p.audioClips=[];}}));assert.deepEqual(t.seen(),[[0,8,0]]);assert.equal(w.steps.past.length,0);
});
test('Undo of a copy that is not saved yet shows at once, also while the project already has it under another id',()=>{
 const base={id:'p',bpm:120,audioClips:[],channels:[],clips:[{id:'a',cloudId:'a',patternId:'q',start:0,length:4,track:0,laneId:'l'}],cloud:{timelineLaneIds:['l']}};let real=base,copies=0;
 const layers=new ProjectLayers({real:()=>real}),copy=project=>{project.clips.push({...project.clips[0],id:'copy-'+(++copies),cloudId:undefined,start:4});},starts=()=>layers.draw(()=>layers.project().clips.map(clip=>clip.start).join(' '));
 const shown=layers.add(copy);assert.equal(starts(),'0 4');real={...base,clips:[...base.clips]};copy(real);assert.equal(starts(),'0 4');
 const back=layers.lay(shown.undo);assert.equal(starts(),'0');const again=layers.lay(shown.redo);assert.equal(starts(),'0 4');again();shown.end();assert.equal(starts(),'0');back();assert.equal(starts(),'0 4');
});
