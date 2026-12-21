/** A tempo edit is saved without a false "Not saved" (cloud-session.js applyProject; QA run 2026-12-20, B8).
 *  The tempo receipt names no timeline revision. The save used to take that as "no revision", then tried to write
 *  every clip again (its milliseconds follow the tempo) and refused itself before sending anything. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {CloudSession} from './cloud-session.js';

const event={id:'e1',type:'midi',sourceId:'s1',startTick:0,durationTick:24,note:60,velocity:.8};
const placement=(id,startMs)=>({id,patternId:'p1',laneId:'lane',name:'Pattern 1',startMs,durationMs:2000,loopDurationMs:2000,repeatCount:1,offsetMs:0,loopPhaseMs:0,windowMs:null,displayOrder:0,busId:'master',sourceBusOverrides:{},muted:false,soloed:false});
function fixture(t,{serverKeepsBeats}){
 const id='room',calls=[];
 const saved={id,title:'Tempo',bpm:120,timelineRevision:7,_studioApi:{projectId:id},
  lanes:[{id:'lane',name:'Pattern 1',kind:'pattern'}],clips:[],
  patterns:[{id:'p1',ppq:96,bars:1,name:'Pattern 1',pattern:{sources:[{kind:'plugin',id:'s1',name:'Kick',pluginId:'flex'}],events:[event]}}],
  // Two clips of one bar at 120 BPM: bar 2 and bar 4.
  placements:[placement('c1',2000),placement('c2',6000)]};
 const session=new CloudSession({call:async(name,args)=>{
  if(name==='get_project')return structuredClone(saved);
  if(name==='list_buses')return {buses:[]};
  const action=args?.action??name,input=args?.arguments??args;calls.push({action,input:structuredClone(input),ifMatch:args?.ifMatch??args?.if_match??args?.options?.ifMatch??args?.headers?.['If-Match']??null});
  if(action==='set_project_tempo'){
   const ratio=saved.bpm/input.bpm;saved.bpm=input.bpm;
   // Freestyle either keeps every clip on its beat (FL-shaped projects) or leaves the stored milliseconds alone.
   if(serverKeepsBeats){for(const row of saved.placements)for(const key of ['startMs','durationMs','loopDurationMs'])row[key]=Math.round(row[key]*ratio);saved.timelineRevision++;}
   return {ok:true,bpm:input.bpm};
  }
  if(action==='update_pattern_placement'){
   const row=saved.placements.find(item=>item.id===input.placement_id);Object.assign(row,input.placement);saved.timelineRevision++;
   return {ok:true,placement:structuredClone(row),timelineRevision:saved.timelineRevision};
  }
  throw new Error('Unexpected call '+action);
 }});
 t.after(()=>session.close());
 return {saved,calls,session};
}

test('a tempo edit on a project whose clips Freestyle keeps on their beats writes the tempo and nothing else',async t=>{
 const {session,calls,saved}=fixture(t,{serverKeepsBeats:true});
 const before=await session.load('room'),next=structuredClone(before);
 assert.deepEqual(before.clips.map(clip=>clip.start),[4,12]);
 next.bpm=150;
 const after=await session.applyProject(before,next);
 assert.deepEqual(calls.map(call=>call.action),['set_project_tempo']);
 assert.equal(after.bpm,150);assert.equal(saved.bpm,150);
 assert.deepEqual(after.clips.map(clip=>clip.start),[4,12],'the clips stay on their bars');
});
test('where Freestyle leaves the stored milliseconds alone, the clips are moved to their beats after the tempo write',async t=>{
 const {session,calls,saved}=fixture(t,{serverKeepsBeats:false});
 session.supportsPlacementBatch=()=>false;
 const before=await session.load('room'),next=structuredClone(before);
 next.bpm=150;
 const after=await session.applyProject(before,next);
 assert.equal(calls[0].action,'set_project_tempo');
 assert.deepEqual(calls.map(call=>call.action),['set_project_tempo','update_pattern_placement','update_pattern_placement']);
 assert.deepEqual(saved.placements.map(row=>row.startMs),[1600,4800]);
 assert.deepEqual(after.clips.map(clip=>clip.start),[4,12]);
});
test('a clip somebody else moved while the tempo was saved is left as they saved it',async t=>{
 const {session,calls,saved}=fixture(t,{serverKeepsBeats:true});
 const before=await session.load('room'),next=structuredClone(before);
 next.bpm=150;
 saved.placements[1].startMs=9999;
 const after=await session.applyProject(before,next);
 assert.deepEqual(calls.map(call=>call.action),['set_project_tempo']);
 assert.equal(saved.placements[1].startMs,Math.round(9999*120/150));
 assert.equal(after.bpm,150);
});

test('the live room saves the whole tempo drag without a REST write or clip rewrite',async t=>{
 const {scorePlan}=await import('./fl-score-room.js');
 const {session,calls,saved}=fixture(t,{serverKeepsBeats:true});
 saved.dawView={daw:'fl',patterns:[{patternId:'p1',number:2}]};
 const before=await session.load('room'),next=structuredClone(before),sent=[];
 session.saveRoomScore=(a,b)=>{
  const plan=scorePlan(a,b,{tempo:120});
  if(!plan)return false;
  sent.push(...plan.ops);return true;
 };
 next.bpm=135;
 const result=await session.applyProject(before,next);
 assert.deepEqual(sent,[['tempo',135]]);
 assert.deepEqual(calls,[]);
 assert.deepEqual(result.clips.map(c=>c.start),[4,12]);
});
