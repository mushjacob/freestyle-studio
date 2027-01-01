import test from 'node:test';
import assert from 'node:assert/strict';
import {MixRevisionTracker} from './mix-revision.js';
const wait=async check=>{for(let i=0;i<200&&!check();i++)await new Promise(resolve=>setTimeout(resolve,2));assert.ok(check());};
test('the live mixer of a new project is read again until its first track is there',async()=>{
 let tracks=false,reads=0;const page={hidden:false,addEventListener(){}},tracker=new MixRevisionTracker({backoffMs:4,page,client:{call:async name=>{
  if(name==='waitEngineMix')return new Promise(()=>{});reads++;
  if(!tracks)throw Object.assign(new Error('The project has no tracks yet.'),{status:400,code:'project_empty'});
  return{status:200,etag:'"mix-7"',data:{projectId:'p1',mixRevision:7,tracks:[{db_track_id:'lane',sends:[]}],buses:[],master:{}}};}}});
 tracker.start('p1');await wait(()=>reads>=3);assert.equal(tracker.mix,null);assert.equal(tracker.running,true);
 tracks=true;await wait(()=>tracker.mix);assert.equal(tracker.revision,7);assert.equal(tracker.available('p1'),true);tracker.stop();
});
test('any other refusal of the project ends the reading',async()=>{
 let reads=0;const tracker=new MixRevisionTracker({backoffMs:1,page:null,client:{call:async()=>{reads++;throw Object.assign(new Error('Not found.'),{status:404,code:'project_not_found'});}}});
 tracker.start('p1');await wait(()=>!tracker.running);assert.equal(reads,1);
});
