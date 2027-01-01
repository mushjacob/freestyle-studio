/** Instrument clips after a take: the timeline moved on, the edit is still about the same clip. */
import test from 'node:test';import assert from 'node:assert/strict';
import {holdsNow,repeatPlacement} from './placement-again.js';import {CloudSession} from './cloud-session.js';
const row=(id,startMs=0,more={})=>({id,patternId:'p',laneId:'l',startMs,durationMs:2000,loopDurationMs:2000,repeatCount:1,offsetMs:0,loopPhaseMs:0,windowMs:null,...more});
const moved=()=>Object.assign(new Error('moved on'),{status:412,code:'timeline_revision_conflict'}),none=async()=>{};
test('a copy, Undo, Redo and a move go out again with a key of their own when only something else had changed',async()=>{
 for(const [name,args]of [['create_pattern_placement',{placement:row('n')}],['delete_pattern_placement',{placement_id:'a'}],['update_pattern_placement',{placement_id:'a',placement:{startMs:500}}],['restore_pattern_placement',{placement_id:'b'}],['split_pattern_placement',{placement_id:'a',cut_ms:900}]]){
  const keys=[];let reads=0;const result=await repeatPlacement(name,args,{was:()=>[row('a')],sleep:none,read:async()=>{reads++;return{placements:[row('a',.4)]};},send:async more=>{keys.push(more.idempotency_key);if(keys.length<3)throw moved();return'done';}});
  assert.equal(result,'done',name);assert.equal(reads,2);assert.equal(keys[0],undefined);assert.ok(keys[1]&&keys[2]&&keys[1]!==keys[2]);
 }
});
test('a clip somebody else moved or removed is left alone; other refusals and other writes are not repeated',async()=>{
 assert.equal(holdsNow('update_pattern_placement',{placement_id:'a'},[row('a')],[row('a',1000)]),false);assert.equal(holdsNow('delete_pattern_placement',{placement_id:'a'},[row('a')],[]),false);assert.equal(holdsNow('split_pattern_placement',{placement_id:'a',undo:true},[row('a')],[row('a',0,{durationMs:900})]),true);
 for(const [name,args,error,now]of [['update_pattern_placement',{placement_id:'a'},moved(),[row('a',1000)]],['delete_pattern_placement',{placement_id:'a'},Object.assign(new Error('no'),{status:422}),[row('a')]],['set_track_muted',{},moved(),[row('a')]],['create_pattern_placement',{if_match:'"7"'},moved(),[row('a')]]]){
  let sent=0;await assert.rejects(repeatPlacement(name,args,{was:()=>[row('a')],sleep:none,read:async()=>({placements:now}),send:async()=>{sent++;throw error;}}),error);assert.equal(sent,1,name);
 }
});
test('the session sends the repeat with the new key, and names it when the answer stays away',async()=>{
 const calls=[];let answer=null;const session=new CloudSession({call:async(name,args)=>{calls.push([name,structuredClone(args)]);if(name==='get_project')return{project:{placements:[]}};if(args.action==='list_pattern_placements')return{ok:true,placements:[row('a')]};if(calls.filter(([n,a])=>n===name&&a.action!=='list_pattern_placements').length===1)throw moved();if(answer)throw answer;return{ok:true,id:'n'};}});
 Object.assign(session,{projectId:'x',trackId:'t',rawProject:{placements:[row('a')]}});await session.action('create_pattern_placement',{placement:row('n')},{refresh:false,idempotencyKey:'first-key'});
 const writes=()=>calls.filter(([n,args])=>n==='execute_pro_action'&&args.action!=='list_pattern_placements'),sent=writes().map(([,args])=>args);assert.deepEqual(calls.map(([n,args])=>args.action||n),['create_pattern_placement','get_project','list_pattern_placements','create_pattern_placement'],'first the revision, then the clips with all their fields');assert.equal(sent.length,2);assert.equal(sent[0].idempotency_key,'first-key');assert.notEqual(sent[1].idempotency_key,'first-key');assert.deepEqual(sent[1].arguments,sent[0].arguments);
 calls.length=0;answer=Object.assign(new Error('gone'),{status:504});const error=await session.action('create_pattern_placement',{placement:row('n')},{refresh:false,idempotencyKey:'second-key'}).catch(error=>error);
 assert.equal(error.status,504);assert.equal(error.idempotencyKey,writes()[1][1].idempotency_key);
});
test('a project read in the middle of a write: the list of instrument clips counts, not the number beside it',async()=>{
 const calls=[],complete={sourceBusOverrides:{},busId:'master',name:'P'},session=new CloudSession({call:async(name,args)=>{calls.push(args.action||name);return{ok:true,placements:[row('a',0,complete),row('b',2000,complete)]};}});Object.assign(session,{projectId:'x',trackId:'t'});
 const project={id:'x',truncated:false,lanes:[{id:'l'}],placements:[row('a',0,complete)],counts:{placements:2}},state=await session.hydrateCanonicalPlacements({patternPlacements:{placements:[row('a',0,complete)]}},project);
 assert.deepEqual(calls,['list_pattern_placements']);assert.deepEqual(state.patternPlacements.placements.map(entry=>entry.id),['a','b']);
});
test('a copy that is undone before the project was read again, and a clip moved twice, are known from what Freestyle confirmed',async()=>{
 for(const answer of [{ok:true,id:'n'},{ok:true,placement:row('n',4000)},{structuredContent:{ok:true,response:{placement:row('n',4000)}}}]){
  const known=new Map(),was=()=>[row('a')];let saved=[row('a'),row('n',4000)];const read=async()=>({placements:saved}),write=async(name,args,result={ok:true})=>{let sent=0;const done=await repeatPlacement(name,args,{was,known,read,sleep:none,send:async()=>{if(!sent++)throw moved();return result;}}).then(()=>true,()=>false);return[done,sent];};
  assert.deepEqual(await write('create_pattern_placement',{placement:(({id,...fields})=>fields)(row('n',4000))},answer),[true,2]);
  assert.deepEqual(await write('update_pattern_placement',{placement_id:'n',placement:{startMs:5000}}),[true,2]);saved=[row('a'),row('n',5000)];
  assert.deepEqual(await write('update_pattern_placement',{placement_id:'n',placement:{startMs:6000}}),[true,2],'moved again');saved=[row('a'),row('n',6000)];
  assert.deepEqual(await write('delete_pattern_placement',{placement_id:'n'}),[true,2]);assert.deepEqual(await write('restore_pattern_placement',{placement_id:'n'}),[true,2]);
  saved=[row('a'),row('n',9000)];assert.deepEqual(await write('delete_pattern_placement',{placement_id:'n'}),[false,1],'somebody else moved it');saved=[row('a')];assert.deepEqual(await write('delete_pattern_placement',{placement_id:'n'}),[false,1],'somebody else removed it');
 }
});
test('a repeat never puts an older value back: every field that is sent is compared, a value that is not known is a refusal',async()=>{
 const sent=row('a',500,{sourceBusOverrides:{},busId:'master',muted:false,name:'P'}),before=row('a',0,{sourceBusOverrides:{},busId:'master',muted:false,name:'P'});
 assert.equal(holdsNow('update_pattern_placement',{placement_id:'a',placement:sent},[before],[before]),true);
 for(const other of [{offsetMs:500},{loopDurationMs:1000},{windowMs:900},{sourceBusOverrides:{'plugin:labs':'bus-1'}},{muted:true},{busId:'bus-2'},{name:'Chorus'}]){
  assert.equal(holdsNow('update_pattern_placement',{placement_id:'a',placement:sent},[before],[{...before,...other}]),false,JSON.stringify(other));
  let writes=0;await assert.rejects(repeatPlacement('update_pattern_placement',{placement_id:'a',placement:sent},{was:()=>[before],sleep:none,read:async()=>({placements:[{...before,...other}]}),send:async()=>{writes++;throw moved();}}));assert.equal(writes,1);
 }
 const {offsetMs,...unknown}=before;assert.equal(holdsNow('update_pattern_placement',{placement_id:'a',placement:sent},[unknown],[{...before,offsetMs:500}]),false,'not known here, but set there');assert.equal(holdsNow('delete_pattern_placement',{placement_id:'a'},[unknown],[before]),true,'nothing set there');
 assert.equal(holdsNow('delete_pattern_placement',{placement_id:'a'},[before],[{...before,name:'Chorus'}]),true,'a new name does not keep a clip from being deleted');
});
