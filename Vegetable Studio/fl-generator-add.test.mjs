/** "Add FL Studio generator" (fl-generator-add.js) and what the page says of a channel that stays a cloud lane. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {createFlGeneratorAdder,flGeneratorBlockReason,flGeneratorOutcome,flGeneratorRequest,FL_GENERATOR_SETTLE_MS,FL_GENERATOR_WAIT_MS} from './fl-generator-add.js';
import {FL_CLOUD_LANE_HEADING,FL_CLOUD_LANE_NOTE,generatorMenuItems} from './plugin-add-menus.js';
import {flAudioDropOps} from './fl-audio-drop.js';
import {roomNoticeText} from './session-notice.js';

const RACK={'ch/count':2,'ch/0/name':'Kick','ch/0/kind':'sampler','ch/1/name':'Loop','ch/1/kind':'audio','cs/1':{f:'m:loop.wav',k:'audio_clip'}};
/** A room the test owns: `fl(ops)` is a desktop's write, `echo()` the server taking this page's own. */
function rig({state={...RACK}}={}){
 const sent=[],told=[],timers=[];let open=true,joined=true,project='p1';
 const write=ops=>{for(const [key,value]of ops){if(value===null)delete state[key];else state[key]=value;}};
 const adder=createFlGeneratorAdder({getState:()=>state,getProjectId:()=>project,joined:()=>joined,
  send:ops=>{if(!open)return false;sent.push(ops);write(ops);adder.room();return true;},tell:(text,ok)=>told.push([text,ok]),
  later:(fn,ms)=>{const timer={fn,ms,live:true};timers.push(timer);return timer;},cancel:timer=>{timer.live=false;}});
 return{adder,state,sent,told,timers,echo:()=>adder.room(),fl(ops,detail){write(ops);adder.room(detail);},
  expire(){for(const timer of timers.filter(item=>item.live)){timer.live=false;timer.fn();}},
  set open(value){open=value;},set joined(value){joined=value;},set project(value){project=value;}};
}
const added=(channel,g)=>[['ch/count',channel+1],[`ch/${channel}/kind`,'plugin'],[`ch/${channel}/name`,g]];

test('a request is the next free channel with the instrument’s name; nothing else is asked for',()=>{
 assert.deepEqual(flGeneratorRequest(RACK,' 3x Osc ').ops,[['cg/2',{g:'3x Osc',fm:'native'}]]);
 for(const name of ['','   ',null,'a/b','a\\b','a\nb','x'.repeat(129)])assert.throws(()=>flGeneratorRequest(RACK,name),{code:'fl_generator_invalid'});
 // The rack is not settled: a channel somebody just added, no count from FL yet, or a full rack.
 for(const state of [{...RACK,'cg/2':{g:'FLEX',fm:'native'}},{...RACK,'cs/2':{f:'m:x.wav'}},{'ch/0/name':'Kick'},{},{'ch/count':1000}])
  assert.throws(()=>flGeneratorRequest(state,'FLEX'),{code:'fl_generator_rack_busy'});
});
test('no request without edit rights, a connected room and an FL Studio in it',()=>{
 const room=(...peers)=>({peers:()=>peers}),fl={id:'mac-1',daw:'FL Studio',dawConnected:true};
 assert.equal(flGeneratorBlockReason({connected:true,room:room(fl)}),null);
 assert.match(flGeneratorBlockReason({connected:true,viewer:true,room:room(fl)}),/ask the owner for edit access/);
 assert.match(flGeneratorBlockReason({connected:false,room:room(fl)}),/live session is not connected/);
 for(const peer of [{...fl,dawConnected:false},{...fl,unsynced:true},{...fl,daw:'Logic Pro'},{id:'web-1',daw:'Freestyle Studio',dawConnected:false}])
  assert.match(flGeneratorBlockReason({connected:true,room:room(peer)}),/FL Studio is not connected/);
 assert.match(flGeneratorBlockReason({connected:true,room:null}),/FL Studio is not connected/);
});
test('"added" is said only when FL Studio’s own rack has the channel, not when the room took the request',()=>{
 const r=rig();r.adder.add('3x Osc');r.echo();
 assert.deepEqual(r.told,[['Waiting for FL Studio to add 3x Osc…',true]]);assert.equal(r.adder.waiting,true);
 assert.throws(()=>r.adder.add('FLEX'),{code:'fl_generator_waiting'});
 r.fl([['ch/count',3]]);assert.equal(r.told.length,1,'a longer rack does not say yet what was added');
 r.fl([['ch/2/kind','plugin'],['ch/2/name','3x Osc']]);assert.equal(r.told.length,1,'a plug-in is there, but not yet which one');
 r.fl([['cg/2',{g:'3x Osc',fm:'native',st:'m:state.json'}]]);
 assert.deepEqual(r.told.slice(1),[['FL Studio added 3x Osc as channel 3.',true]]);
 assert.equal(r.adder.waiting,false);r.expire();assert.equal(r.told.length,2);assert.equal(r.sent.length,1,'nothing is withdrawn');
});
test('FL lists a plug-in and says no more about it: it is the one asked for, after a short wait',()=>{
 const r=rig();r.adder.add('FLEX');r.fl(added(2,'FLEX'));r.echo();
 assert.deepEqual(r.timers.map(timer=>[timer.ms,timer.live]),[[FL_GENERATOR_WAIT_MS,false],[FL_GENERATOR_SETTLE_MS,true]]);
 assert.equal(r.told.length,1);r.expire();
 assert.deepEqual(r.told.slice(1),[['FL Studio added FLEX as channel 3.',true]]);assert.equal(r.sent.length,1);assert.equal(r.adder.waiting,false);
});
test('another plug-in whose kind arrives before its name is not claimed, and its key stays',()=>{
 const r=rig();r.adder.add('FLEX');r.fl(added(2,'Sytrus'));assert.equal(r.told.length,1);
 r.fl([['cg/2',{g:'Sytrus',fm:'native',st:'m:s.json'}]]);
 assert.match(r.told.at(-1)[0],/^FLEX was not added: another channel/);assert.equal(r.sent.length,1);assert.equal(r.state['cg/2'].g,'Sytrus');
});
test('an instrument added in Studio at the same index and with the same value is not taken out while FL is silent',()=>{
 const r=rig();r.adder.add('3x Osc');r.fl([['cg/2',{g:'3x Osc',fm:'native'}],['ch/count',3]]);r.expire();
 assert.equal(r.sent.length,1,'no null for a channel the room has');assert.deepEqual(r.state['cg/2'],{g:'3x Osc',fm:'native'});
 assert.match(r.told.at(-1)[0],/has not confirmed 3x Osc.*has a channel in its place by now/);assert.equal(r.told.at(-1)[1],false);
});
test('FL’s own spelling and its state reference are its answer; an FL layer is not a plug-in',()=>{
 const made=flGeneratorRequest(RACK,'3X OSC');
 assert.equal(flGeneratorOutcome({...RACK,'cg/2':{g:'3x Osc',fm:'native',st:'m:state.json'}},made),'added');
 const layer=flGeneratorRequest(RACK,'Layer'),state={...RACK,'cg/2':layer.value,'ch/count':3};
 assert.equal(flGeneratorOutcome({...state,'ch/2/kind':'layer'},layer),'added');assert.equal(flGeneratorOutcome({...state,'ch/2/kind':'audio'},layer),'taken');
});
test('a name FL Studio does not answer is withdrawn, so the next channel gets the number FL gives it',()=>{
 const r=rig();r.adder.add('3xx Osc');
 assert.deepEqual(r.timers.map(timer=>timer.ms),[FL_GENERATOR_WAIT_MS]);
 const drop=()=>flAudioDropOps(r.state,{sha256:'ab'.repeat(32),ext:'wav',name:'take.wav',playlistTrack:1,startTick:0,lengthTicks:96,id:'s-0001'}).channel;
 assert.equal(drop(),3,'the unanswered request counts as a channel');
 r.expire();
 assert.deepEqual(r.sent.at(-1),[['cg/2',null]]);assert.equal(drop(),2);
 assert.equal(r.told.length,2);assert.equal(r.told[1][1],false);assert.match(r.told[1][0],/has not confirmed 3xx Osc after 20 seconds/);assert.doesNotMatch(r.told[1][0],/withdrawn/);
 r.adder.add('3x Osc');assert.deepEqual(r.sent.at(-1),[['cg/2',{g:'3x Osc',fm:'native'}]]);
});
test('a request that cannot be withdrawn is said to be still there',()=>{
 for(const cut of [r=>{r.open=false;},r=>{r.joined=false;}]){
  const r=rig();r.adder.add('FLEX');cut(r);r.expire();
  assert.match(r.told.at(-1)[0],/could not be withdrawn, so FL Studio may still add it/);assert.equal(r.told.at(-1)[1],false);
 }
});
test('another channel at the same moment: nothing is claimed, and only this page’s own key is removed',()=>{
 const mine=rig();mine.adder.add('FLEX');mine.fl([['ch/count',3],['ch/2/kind','sampler']]);
 assert.match(mine.told.at(-1)[0],/^FLEX was not added: another channel/);assert.deepEqual(mine.sent.at(-1),[['cg/2',null]],'a sampler has no instrument key');
 const theirs=rig();theirs.adder.add('FLEX');theirs.fl([['cg/2',{g:'Sytrus',fm:'native',st:'m:s.json'}],...added(2,'Sytrus')]);
 assert.match(theirs.told.at(-1)[0],/^FLEX was not added/);assert.equal(theirs.sent.length,1);assert.equal(theirs.state['cg/2'].g,'Sytrus');
});
test('a request the room lost is told; one it refused is told once, by the room’s own notice',()=>{
 const lost=rig();lost.adder.add('FLEX');lost.joined=false;lost.fl([['cg/2',null]]);
 assert.equal(lost.told.length,1,'away: nothing is known yet');
 lost.joined=true;lost.echo();
 assert.match(lost.told.at(-1)[0],/^FLEX was not added: the live session does not have the request any more/);
 const refused=rig();refused.adder.add('FLEX');refused.fl([['cg/2',null]],{refused:true});
 assert.equal(refused.told.length,1);assert.equal(refused.adder.waiting,false);
 assert.equal(roomNoticeText({kind:'refused',code:'invalid_op',keys:['cg/2'],reverted:true}),'Not applied: the instrument on channel 3, because the live session did not accept its value. It was put back here.');
});
test('a frame the room did not take is an error, and nothing is followed',()=>{
 const r=rig();r.open=false;
 assert.throws(()=>r.adder.add('FLEX'),{code:'fl_generator_not_sent'});
 assert.equal(r.adder.waiting,false);assert.deepEqual(r.told,[]);assert.deepEqual(r.timers,[]);
});
test('another project opened meanwhile: its room is neither read as an answer nor written to',()=>{
 const r=rig();r.adder.add('FLEX');r.project='p2';r.fl([['cg/2',null]]);r.expire();
 assert.equal(r.told.length,1);assert.equal(r.sent.length,1);assert.equal(r.adder.waiting,false);
 // The same key can be there for the other project's own reasons: running out of time does not remove it.
 const quiet=rig();quiet.adder.add('FLEX');quiet.project='p2';quiet.expire();
 assert.equal(quiet.told.length,1);assert.equal(quiet.sent.length,1);assert.equal(quiet.adder.waiting,false);
});
test('a cloud instrument is said not to appear in FL Studio, over the list and in the note',()=>{
 assert.match(FL_CLOUD_LANE_NOTE,/does not appear in FL Studio/);assert.match(FL_CLOUD_LANE_HEADING,/not in FL Studio/);
 const instruments=[{id:'a',name:'Pad',category:'Synth'}],run=()=>{};
 const rows=generatorMenuItems({instruments,onAdd:run,onMore:run,heading:FL_CLOUD_LANE_HEADING});
 assert.deepEqual([rows[0][0],rows[0][3]],[FL_CLOUD_LANE_HEADING,true]);assert.equal(rows[1][0],'Pad');
 assert.equal(generatorMenuItems({instruments,onAdd:run,onMore:run})[0][0],'Pad');
});
