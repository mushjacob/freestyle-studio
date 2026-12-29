import test from 'node:test';
import assert from 'node:assert/strict';
import {EVERY_PATTERN,PatternChannelOps,rowsWithChannels} from './pattern-channel-ops.js';
import {STUDIO_API_OPERATIONS} from './studio-api-client.js';

const operations={...STUDIO_API_OPERATIONS,[EVERY_PATTERN]:{operationId:EVERY_PATTERN,method:'PATCH',path:'/projects/{project_id}/channels/{channel_key}',mutates:true}};
/** Two patterns with the same kick at different volumes, and a server that knows the route. */
function studio({known=operations,key='ck-1'}={}){
 const row=(id,volume)=>({id,pattern:{events:[],sources:[{id:`kick-${id}`,...key?{channelKey:key}:{},volume},{id:`hat-${id}`,volume:.5}]}});
 const state={patterns:[row('a',1),row('b',.6)],revision:1,calls:[],reads:0,steps:[]},source=(pattern,channel)=>state.patterns.find(item=>item.id===pattern).pattern.sources.find(item=>item.id===channel);
 const client={call:async(op,{path,body},{ifMatch})=>{
  state.calls.push({op,path,body:structuredClone(body)});assert.equal(ifMatch,JSON.stringify(`r${state.revision}`));state.revision++;const timelineRevision=`r${state.revision}`;
  if(op==='updatePatternChannel'){const channel=source(path.pattern_id,path.channel_id),before={volume:channel.volume},after={...channel,...body.channel};return{data:{ok:true,timelineRevision,channel:after,pattern:rowsWithChannels(state.patterns,[{patternId:path.pattern_id,channelId:path.channel_id,channel:after}])[0],undo:{op:'update',channel:before}}};}
  const targets=body.copies??state.patterns.map(({id})=>({patternId:id,channelId:`kick-${id}`,channel:body.channel})),before=targets.map(({patternId,channelId})=>({patternId,channelId,channel:{volume:source(patternId,channelId).volume}}));
  return{data:{ok:true,channelKey:path.channel_key,timelineRevision,copies:targets.map(({patternId,channelId,channel})=>({patternId,channelId,channel:{...source(patternId,channelId),...channel}})),undo:{op:'update',method:'PATCH',path:`/projects/project/channels/${path.channel_key}`,body:{copies:before}}}};
 }};
 const adopt=data=>{const rows=data.copies?rowsWithChannels(state.patterns,data.copies):[data.pattern];if(!rows)return false;state.patterns=state.patterns.map(item=>rows.find(row=>row.id===item.id)??item);return true;};
 const history={beginExternalStep:step=>step,finishExternalStep:(_,step)=>state.steps.push(step),failExternalStep:()=>{}};
 state.volumes=()=>state.patterns.map(({id})=>source(id,`kick-${id}`).volume);
 state.ops=new PatternChannelOps({client,operations:known,getScope:()=>({projectId:'project'}),read:async()=>{state.reads++;},adopt,revision:()=>`r${state.revision}`,savedSources:pattern=>state.patterns.find(item=>item.id===pattern).pattern.sources,history});return state;
}
test('a channel setting reaches every pattern in one request; Undo gives each pattern its own value back, Redo repeats it',async()=>{
 const s=studio();await s.ops.update('a','kick-a',{volume:.8});assert.deepEqual(s.volumes(),[.8,.8]);assert.equal(s.calls.length,1);assert.deepEqual(s.calls[0],{op:EVERY_PATTERN,path:{project_id:'project',channel_key:'ck-1'},body:{channel:{volume:.8}}});
 assert.equal(s.steps.length,1,'one Undo step');await s.steps[0].undo();assert.deepEqual(s.volumes(),[1,.6]);await s.steps[0].redo();assert.deepEqual(s.volumes(),[.8,.8]);await s.steps[0].undo();assert.deepEqual(s.volumes(),[1,.6]);assert.equal(s.reads,0);
});
test('Undo is refused when one of the patterns changed elsewhere',async()=>{
 const s=studio();await s.ops.update('a','kick-a',{volume:.8});s.patterns[1].pattern.sources[0].volume=.3;await assert.rejects(s.steps[0].undo(),/changed elsewhere/);assert.equal(s.calls.length,1);
});
test('after a conflict the key is checked again: a renumbered channel is never changed by mistake',async()=>{
 const renumber=s=>{for(const row of s.patterns)row.pattern.sources[0].channelKey='fl:3';};
 const s=studio({key:'fl:2'}),call=s.ops.client.call;let first=true;s.ops.client.call=async(...args)=>{if(first){first=false;throw Object.assign(new Error('stale'),{status:412});}return call(...args);};
 s.ops.read=async()=>{s.reads++;renumber(s);};await assert.rejects(s.ops.update('a','kick-a',{volume:.8}),/renumbered/);assert.equal(s.calls.length,0);assert.deepEqual(s.volumes(),[1,.6]);
 const t=studio({key:'fl:2'});await t.ops.update('a','kick-a',{volume:.8});renumber(t);await assert.rejects(t.steps[0].undo(),/changed elsewhere/);assert.equal(t.calls.length,1);
});
test('a conflict that leaves the key alone is sent again and saved',async()=>{
 const s=studio(),call=s.ops.client.call;let first=true;s.ops.client.call=async(...args)=>{if(first){first=false;throw Object.assign(new Error('stale'),{status:412});}return call(...args);};
 await s.ops.update('a','kick-a',{volume:.8});assert.deepEqual(s.volumes(),[.8,.8]);assert.equal(s.calls.length,1);
});
test('without the route, or for a channel without a key, only this pattern changes',async()=>{
 for(const s of[studio({known:STUDIO_API_OPERATIONS}),studio({key:null})]){await s.ops.update('a','kick-a',{volume:.8});assert.equal(s.calls[0].op,'updatePatternChannel');assert.deepEqual(s.volumes(),[.8,.6]);}
});
test('a receipt that names an unknown channel asks for a fresh read',()=>{
 const patterns=[{id:'a',pattern:{events:[],sources:[{id:'kick'}]}}];assert.equal(rowsWithChannels(patterns,[{patternId:'a',channelId:'gone',channel:{id:'gone'}}]),null);assert.equal(rowsWithChannels(patterns,[]),null);
 assert.equal(rowsWithChannels(patterns,[{patternId:'a',channelId:'kick',channel:{id:'kick',volume:2}}])[0].pattern.sources[0].volume,2);assert.equal(patterns[0].pattern.sources[0].volume,undefined,'the old rows stay as they are');
});
