/** The EQ's controls work from the first moment, and quick changes in a row stay as they were turned. */
import test from 'node:test';import assert from 'node:assert/strict';
import {LaneEqController} from './eq-editor.js';
const flat=()=>Array.from({length:8},(_,band)=>({band,enabled:false,type:'bell',frequency_hz:1000,gain_db:0,q:1})),low={type:'low_shelf',frequency_hz:90,q:.7},look=band=>band.type==='bell'&&!band.enabled?{...band,...low}:band;
const until=async ready=>{for(let i=0;i<200&&!ready();i++)await new Promise(resolve=>setTimeout(resolve,1));assert.ok(ready(),'in time');};
let lanes=0;
function rig(bands=flat(),{laneId='lane-'+(++lanes)}={}){
 const t={saved:bands,sent:[],steps:[],reads:[],answers:[],laneId};
 const send=request=>request.operationId==='getLaneEq'?new Promise((resolve,reject)=>t.reads.push({now:()=>resolve({projectId:'p',laneId,live:true,inserts:[],eq:{bands:t.saved.map(band=>({...band}))}}),refuse:()=>reject(new Error('The project is still opening.'))}))
  :new Promise((resolve,reject)=>{const band=Number(request.path.band),{persist,...value}=request.body;t.sent.push({band,persist,...value});t.answers.push({now:()=>{t.saved=t.saved.map(row=>row.band===band?{band,...value}:row);resolve({eq:{bands:t.saved.map(row=>({...row}))}});},refuse:()=>reject(new Error('Refused.'))});});
 t.eq=new LaneEqController({send,projectId:'p',laneId,look,tickMs:0,setTimer:callback=>setTimeout(callback,0),onCommit:step=>t.steps.push([step.before.gain_db,step.after.gain_db])});return t;
}
test('the bands are there before the first read; what was turned is put on top of what it says',async()=>{
 const t=rig([{band:0,enabled:true,type:'bell',frequency_hz:2000,gain_db:-4,q:2},...flat().slice(1)]);assert.equal(t.eq.bands.length,8);
 const read=t.eq.load(),turned=t.eq.commit(0,{enabled:true,...low,gain_db:3}),other=t.eq.commit(1,{enabled:true,...low,gain_db:5});assert.equal(t.eq.band(0).gain_db,3);assert.equal(t.sent.length,0);
 t.reads[0].now();await read;assert.deepEqual(t.eq.band(0),{band:0,enabled:true,type:'bell',frequency_hz:2000,gain_db:3,q:2},'only the gain was turned');assert.deepEqual(t.eq.band(1),{band:1,enabled:true,...low,gain_db:5});
 await until(()=>t.answers.length===1);t.answers[0].now();await turned;await until(()=>t.answers.length===2);t.answers[1].now();await other;
 assert.equal(t.sent[0].frequency_hz,2000);assert.deepEqual(t.steps,[[-4,3],[0,5]]);assert.equal(t.saved[0].type,'bell');
});
test('two turns before the first read are two steps of Undo, each from where the last one ended',async()=>{
 const t=rig(),read=t.eq.load(),one=t.eq.commit(0,{enabled:true,...low,gain_db:3}),two=t.eq.commit(0,{enabled:true,...low,gain_db:6});t.reads[0].now();await read;assert.equal(t.eq.band(0).gain_db,6);
 await until(()=>t.answers.length===1);t.answers[0].now();await one;assert.equal(t.eq.band(0).gain_db,6,'the first answer does not turn it back');await until(()=>t.answers.length===2);t.answers[1].now();await two;assert.deepEqual(t.steps,[[0,3],[3,6]]);assert.equal(t.saved[0].gain_db,6);
});
test('quick turns while the first is being saved: nothing flickers back, also when the EQ is read again meanwhile',async()=>{
 const t=rig(),read=t.eq.load();t.reads[0].now();await read;const one=t.eq.commit(0,{enabled:true,...low,gain_db:2}),two=t.eq.commit(0,{gain_db:8}),again=t.eq.load();t.reads[1].now();await again;assert.equal(t.eq.band(0).gain_db,8);
 await until(()=>t.answers.length===1);t.answers[0].now();await one;assert.equal(t.eq.band(0).gain_db,8);await until(()=>t.answers.length===2);t.answers[1].now();await two;assert.equal(t.eq.band(0).gain_db,8);assert.deepEqual(t.steps,[[0,2],[2,8]]);
});
test('a refused turn goes back to what is saved; a newer one stays',async()=>{
 const t=rig(),read=t.eq.load();t.reads[0].now();await read;const one=t.eq.commit(0,{enabled:true,...low,gain_db:2});await until(()=>t.answers.length===1);const two=t.eq.commit(0,{gain_db:8});t.answers[0].refuse();await assert.rejects(one);assert.equal(t.eq.band(0).gain_db,8);
 await until(()=>t.answers.length===2);t.answers[1].refuse();await assert.rejects(two);assert.equal(t.eq.band(0).gain_db,0);assert.equal(t.steps.length,0);
});
test('a band held while the first read arrives stays in the hand, and its step starts from what the read says',async()=>{
 const t=rig([{band:0,enabled:true,...low,gain_db:-6},...flat().slice(1)]),read=t.eq.load();t.eq.preview(0,{enabled:true,gain_db:1});await new Promise(resolve=>setTimeout(resolve,5));assert.equal(t.sent.length,0,'nothing is sent before the read');
 t.reads[0].now();await read;assert.equal(t.eq.band(0).gain_db,1);await until(()=>t.answers.length===1);assert.equal(t.sent[0].persist,false);t.answers[0].now();const done=t.eq.commit(0,{gain_db:4});await until(()=>t.answers.length===2);t.answers[1].now();await done;assert.deepEqual(t.steps,[[-6,4]]);
});
test('an EQ that was seen before opens as it was; a refused first read does not lose a turn',async()=>{
 const t=rig([{band:0,enabled:true,...low,gain_db:-6},...flat().slice(1)]),read=t.eq.load();t.reads[0].now();await read;const u=rig(t.saved,{laneId:t.laneId});assert.equal(u.eq.band(0).gain_db,-6);
 const turned=u.eq.commit(0,{gain_db:2});await until(()=>u.reads.length===1);u.reads[0].refuse();await until(()=>u.reads.length===2);u.reads[1].now();await until(()=>u.answers.length===1);u.answers[0].now();await turned;assert.deepEqual(u.steps,[[-6,2]]);
});
test('Undo in a panel that is closed by now shows in the one that is open',async()=>{
 const t=rig([{band:0,enabled:true,...low,gain_db:-6},...flat().slice(1)]),read=t.eq.load();t.reads[0].now();await read;const u=rig(t.saved,{laneId:t.laneId}),other=rig(),again=u.eq.load();u.reads[0].now();await again;let painted=0;u.eq.addEventListener('change',()=>painted++);
 const undo=t.eq.applyExact(t.saved[0],{...t.saved[0],gain_db:0},{known:t.eq.confirmedBand(0),target:t.eq.target});await until(()=>t.answers.length===1);assert.equal(u.eq.band(0).gain_db,0,'at once');assert.equal(u.eq.confirmedBand(0).gain_db,-6);t.answers[0].now();await undo;assert.equal(u.eq.band(0).gain_db,0);assert.equal(u.eq.confirmedBand(0).gain_db,0);assert.ok(painted>0);assert.equal(other.eq.band(0).gain_db,0);assert.equal(other.eq.band(0).enabled,false);
 u.eq.preview(0,{gain_db:5});t.eq.adopt({...t.saved[0],gain_db:1});assert.equal(u.eq.band(0).gain_db,5,'not under the hand');assert.equal(u.eq.confirmedBand(0).gain_db,1);
});
