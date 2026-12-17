import test from 'node:test';
import assert from 'node:assert/strict';
import {flSamplerNoteOps,flSamplerRefresh} from './fl-sampler-notes.js';

const source={kind:'sample',id:'kick',dawRef:{daw:'fl',channel:0}};
const hit={id:'1234abcd',type:'sample',sourceId:'kick',note:63,startTick:24,durationTick:48,velocity:.8};
const pattern=(events=[],sources=[source])=>({ppq:96,pattern:{sources,events,importSource:{format:'flp',patternId:2}}});
const key='pn/2/0/s-1234abcd',state={ppq:192},note={t:48,k:63,l:96,v:.8};

test('adds a pitched sampler note to its exact FL channel and uses the room PPQ',()=>{
 assert.deepEqual(flSamplerNoteOps(state,pattern(),pattern([hit])),[[key,note]]);
 assert.deepEqual(flSamplerNoteOps({...state,[key]:note},pattern(),pattern([hit])),[]);
 assert.deepEqual(flSamplerNoteOps({...state,[key]:[48,63,96,.8]},pattern(),pattern([hit])),[]);
});

test('moves and deletes only the acknowledged note, preserving FL expression',()=>{
 const room={...state,[key]:{...note,pan:47}},next={...hit,startTick:48,note:67,muted:true};
 assert.deepEqual(flSamplerNoteOps(room,pattern([hit]),pattern([next])),[[key,{...note,pan:47,t:96,k:67,m:true}]]);
 assert.deepEqual(flSamplerNoteOps(room,pattern([hit]),pattern()),[[key,null]]);
 assert.deepEqual(flSamplerNoteOps(room,pattern([hit]),pattern([hit])),[]);
});

test('never reverts concurrent edits or restores an absent note',()=>{
 const next=pattern([{...hit,note:64}]);
 for(const room of [state,{...state,[key]:null},{...state,[key]:{...note,t:96}}]){
  assert.deepEqual(flSamplerNoteOps(room,pattern([hit]),next),[]);
  assert.deepEqual(flSamplerNoteOps(room,pattern([hit]),pattern()),[]);
 }
 assert.deepEqual(flSamplerNoteOps({...state,[key]:{...note,k:67}},pattern(),next),[]);
});

test('the existing bridge remains responsible for grids, plug-ins, native keys and ambiguous bindings',()=>{
 for(const edit of [
  pattern([{...hit,id:'fl:0:step-1'}]),pattern([{...hit,id:'fnote00001'}]),pattern([{...hit,durationTick:null}]),
  pattern([hit],[{...source,kind:'plugin'}]),pattern([hit],[{...source,dawRef:null}]),pattern([hit,hit]),
  pattern([hit],[source,source]),pattern([{...hit,type:'midi'}]),
 ])assert.deepEqual(flSamplerNoteOps(state,pattern(),edit),[]);
 assert.deepEqual(flSamplerNoteOps({},pattern(),pattern([hit])),[]);
 assert.deepEqual(flSamplerNoteOps(state,pattern([hit]),pattern([hit],[{...source,dawRef:{daw:'fl',channel:1}}])),[]);
});

test('canonical FL DTO through the real Rack/Piano serializer keeps the sampler and its 96 PPQ binding',async()=>{
 const {normalizeCloudProject,serializeCloudPattern}=await import('./cloud-session.js');
 const src={id:'fl:0',kind:'sample',rackId:'fl:0',name:'808 Kick',rootPitch:60,dawRef:{daw:'fl',channel:0,name:'808 Kick',group:'Unsorted'}};
 const dto={id:'p',ppq:96,bars:1,lengthTicks:384,name:'Pattern 1',pattern:{
  version:1,importSource:{format:'flp',patternId:1,shape:'fl-v2'},sources:[src],
  events:[{id:'fl:0:step-1',sourceId:'fl:0',type:'sample',tick:24,startTick:24,velocity:.78125}]}};
 const raw={id:'room',patterns:[dto],placements:[],clips:[],lanes:[],dawView:{daw:'fl'}};
 const view=normalizeCloudProject(raw,{studioApi:true},{projectId:'room'});
 const pattern=view.patterns[0],channel=Object.keys(pattern.notes)[0];
 const before=serializeCloudPattern(pattern,view);
 pattern.notes[channel].push({id:'e5da801f',start:1.5,duration:.5,pitch:62,velocity:.75});
 const after=serializeCloudPattern(pattern,view);
 assert.equal(after.pattern.events.length,2);
 assert.deepEqual(flSamplerNoteOps({ppq:96,'ch/0/g/1':'01'},before,after),[
  ['pn/1/0/s-e5da801f',{t:144,k:62,l:48,v:.75}]]);
});

test('moves and deletes the projected sampler id without re-adding or duplicating its piano key',()=>{
 const saved={...hit,id:'fl:0:s-1234abcd'},raw=pattern([hit]),before=pattern([saved]);
 const live={...state,[key]:{...note,v:.8031,pan:47}},move=pattern([{...saved,note:65,startTick:48}]);
 assert.deepEqual(flSamplerNoteOps(live,before,move),[[key,{...note,t:96,k:65,pan:47}]]);
 assert.deepEqual(flSamplerNoteOps(live,before,pattern()),[[key,null]]);
 assert.deepEqual(flSamplerNoteOps(live,raw,before),[]);
 assert.deepEqual(flSamplerNoteOps(state,pattern(),before),[]);
 assert.deepEqual(flSamplerNoteOps(state,before,move),[]);
 assert.deepEqual(flSamplerNoteOps({...live,[key]:{...note,t:96}},before,move),[]);
 assert.deepEqual(flSamplerNoteOps(live,before,pattern([saved,hit])),[]);
 assert.deepEqual(flSamplerNoteOps(live,before,pattern([{...saved,id:'fl:1:s-1234abcd'}])),[]);
});

test('coalesces sampler saves into an idle refresh for the same host project and edit context',()=>{
 const calls=[],engine={session:{contextVersion:4},projectId:'one',loadVersion:1,scheduleInteractiveRefresh:changed=>calls.push(changed)};
 const {sent,updated}=flSamplerRefresh(engine);
 updated({id:'one'});sent();sent();updated({id:'other'});
 assert.deepEqual(calls,[]);
 updated({id:'one'});updated({id:'one'});
 assert.deepEqual(calls,[true]);
 sent();engine.loadVersion++;updated({id:'one'});
 sent();engine.session.contextVersion++;updated({id:'one'});
 sent();engine.projectId='two';updated({id:'one'});
 assert.deepEqual(calls,[true]);
});
