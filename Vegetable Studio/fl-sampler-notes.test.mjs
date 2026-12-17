import test from 'node:test';
import assert from 'node:assert/strict';
import {flSamplerNoteOps} from './fl-sampler-notes.js';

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
