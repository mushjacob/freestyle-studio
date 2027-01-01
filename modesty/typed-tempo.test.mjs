/** A tempo typed into the toolbar: the save writes the tempo and then each pattern clip at its new place. Freestyle stores whole milliseconds;
 * at most tempos a beat is none, so the clip was refused ("has the wrong type") and the save stopped after the tempo. */
import test from 'node:test';import assert from 'node:assert/strict';
import {CloudSession,normalizeCloudProject} from './cloud-session.js';
const placement=(id,extra={})=>({id,patternId:'beat',laneId:'drums',name:'Pattern 1',busId:'master',startMs:4000,durationMs:2000,loopDurationMs:2000,loopPhaseMs:0,offsetMs:0,repeatCount:1,windowMs:null,muted:false,soloed:false,displayOrder:1,sourceBusOverrides:{},...extra});
function rig(one){
 const raw={id:'p1',title:'T',bpm:120,bpmSource:'set',lanes:[{id:'drums',name:'drums',kind:'pattern'}],clips:[],patterns:[{id:'beat',name:'Pattern 1',bars:1,lengthTicks:384,pattern:{events:[],sources:[]}}],placements:[placement('one',one)]};
 const session=new CloudSession({call:async()=>({})}),sent=[];Object.assign(session,{projectId:'p1',trackId:'t',rawProject:raw,project:normalizeCloudProject(raw,{studioApi:true},{projectId:'p1',trackId:'t'}),action:async(name,args)=>{sent.push([name,structuredClone(args)]);return{ok:true};},refresh:async()=>{}});return{session,sent};
}
test('a typed tempo is saved with its pattern clips, in whole milliseconds',async()=>{
 for(const bpm of[97,118,140,173.5,60]){
  const {session,sent}=rig(),next=structuredClone(session.project);next.bpm=bpm;await session.applyProject(session.project,next);assert.deepEqual(sent.map(([name])=>name),['set_project_tempo','update_pattern_placement']);
  const body=sent[1][1].placement;assert.equal(body.startMs,Math.round(8*60000/bpm));for(const key of['startMs','durationMs','loopDurationMs','offsetMs','loopPhaseMs','windowMs'])assert.ok(!Object.hasOwn(body,key)||Number.isInteger(body[key]),key+' at '+bpm+': '+body[key]);
 }
});
test('a moved clip without a trim window sends none',async()=>{
 const {session,sent}=rig(),next=structuredClone(session.project);next.clips[0].start+=1;await session.applyProject(session.project,next);assert.deepEqual([sent[0][1].placement.startMs,Object.hasOwn(sent[0][1].placement,'windowMs')],[4500,false]);
});
test('a trim window is sent, and so is taking it away',async()=>{
 const trimmed=rig({windowMs:1000}),next=structuredClone(trimmed.session.project);next.clips[0].start+=1;await trimmed.session.applyProject(trimmed.session.project,next);assert.equal(trimmed.sent[0][1].placement.windowMs>0,true);
 const open=rig({windowMs:1000}),whole=structuredClone(open.session.project);whole.clips[0].cloudRaw.windowMs=null;whole.clips[0].length=4;await open.session.applyProject(open.session.project,whole);assert.equal(open.sent[0][1].placement.windowMs,null);
});
test('the audio engine\'s older tempo does not replace the saved one',()=>{
 const {session}=rig();session.rawProject.bpm=session.project.bpm=97;session.adoptTransport({is_playing:false,position_seconds:0,bpm:120},{source:'live'});assert.equal(session.project.bpm,97);
 delete session.rawProject.bpm;session.adoptTransport({is_playing:false,position_seconds:0,bpm:110},{source:'live'});assert.equal(session.project.bpm,110);
});
