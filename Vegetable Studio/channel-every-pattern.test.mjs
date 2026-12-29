import test from 'node:test';
import assert from 'node:assert/strict';
import {EVERY_PATTERN,PatternChannelOps,rowsWithChannels} from './pattern-channel-ops.js';
import {STUDIO_API_OPERATIONS} from './studio-api-client.js';
import {projectRackView} from './project-rack-view.js';
import {emptyRackSource,emptyRackSourceTemplate} from './rack-empty-score.js';
import {planChannelClone} from './rack-clone.js';
import {CloudEngine} from './cloud-engine.js';
import {normalizeCloudProject,serializeCloudPattern} from './cloud-session.js';
import {editTargetsUnchanged,rebaseLocalEdits,rebaseQueuedEdits} from './cloud-edit-rebase.js';
import {RackLevels} from './rack-levels.js';

const {[EVERY_PATTERN]:route,...withoutRoute}=STUDIO_API_OPERATIONS;
/** Two patterns with the same kick at different volumes, and a server that knows the route. */
function studio({known=STUDIO_API_OPERATIONS,key='ck-1'}={}){
 const row=(id,volume)=>({id,pattern:{events:[],sources:[{id:`kick-${id}`,...key?{channelKey:key}:{},volume},{id:`hat-${id}`,volume:.5}]}});
 const state={patterns:[row('a',1),row('b',.6)],revision:1,calls:[],reads:0,steps:[]},source=(pattern,channel)=>state.patterns.find(item=>item.id===pattern).pattern.sources.find(item=>item.id===channel);
 const client={call:async(op,{path,body},{ifMatch})=>{
  state.calls.push({op,path,body:structuredClone(body)});assert.equal(ifMatch,JSON.stringify(`r${state.revision}`));state.revision++;const timelineRevision=`r${state.revision}`;
  if(op==='updatePatternChannel'){const channel=source(path.pattern_id,path.channel_id),before={volume:channel.volume},after={...channel,...body.channel};return{data:{ok:true,timelineRevision,channel:after,pattern:rowsWithChannels(state.patterns,[{patternId:path.pattern_id,channelId:path.channel_id,channel:after}])[0],undo:{op:'update',channel:before}}};}
  const targets=body.copies??state.patterns.map(({id})=>({patternId:id,channelId:`kick-${id}`,channel:body.channel})),before=targets.map(({patternId,channelId,channel})=>({patternId,channelId,channel:Object.fromEntries(Object.keys(channel).map(name=>[name,source(patternId,channelId)[name]??null]))}));
  return{data:{ok:true,channelKey:path.channel_key,timelineRevision,copies:targets.map(({patternId,channelId,channel})=>({patternId,channelId,channel:{...source(patternId,channelId),...channel}})),undo:{op:'update',method:'PATCH',path:`/projects/project/channels/${path.channel_key}`,body:{copies:before}}}};
 }};
 const adopt=data=>{const rows=data.copies?rowsWithChannels(state.patterns,data.copies):[data.pattern];if(!rows)return false;state.patterns=state.patterns.map(item=>rows.find(row=>row.id===item.id)??item);return true;};
 const history={beginExternalStep:step=>step,finishExternalStep:(_,step)=>state.steps.push(step),failExternalStep:()=>{}};
 state.volumes=()=>state.patterns.map(({id})=>source(id,`kick-${id}`).volume);
 state.ops=new PatternChannelOps({client,operations:known,getScope:()=>({projectId:'project'}),read:async()=>{state.reads++;},adopt,revision:()=>`r${state.revision}`,savedSources:pattern=>state.patterns.find(item=>item.id===pattern).pattern.sources,history});return state;
}
test('a channel setting reaches every pattern in one request; Undo gives each pattern its own value back, Redo repeats it',async()=>{
 assert.equal(route.method,'PATCH');assert.equal(route.path,'/projects/{project_id}/channels/{channel_key}');const s=studio();await s.ops.update('a','kick-a',{volume:.8});assert.deepEqual(s.volumes(),[.8,.8]);assert.equal(s.calls.length,1);assert.deepEqual(s.calls[0],{op:EVERY_PATTERN,path:{project_id:'project',channel_key:'ck-1'},body:{channel:{volume:.8}}});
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
 for(const s of[studio({known:withoutRoute}),studio({key:null})]){await s.ops.update('a','kick-a',{volume:.8});assert.equal(s.calls[0].op,'updatePatternChannel');assert.deepEqual(s.volumes(),[.8,.6]);}
});
test('a server without the route: the change is saved for this pattern, and the route is not asked again',async()=>{
 for(const status of[405,404]){const s=studio(),call=s.ops.client.call;let asked=0;s.ops.client.call=async(op,...rest)=>{if(op===EVERY_PATTERN){asked++;throw Object.assign(new Error('unknown'),{status});}return call(op,...rest);};
  await s.ops.update('a','kick-a',{volume:.8});await s.ops.update('a','kick-a',{volume:.7});assert.deepEqual(s.volumes(),[.7,.6]);assert.equal(asked,1);assert.equal(s.steps.length,2);}
 const s=studio(),call=s.ops.client.call;s.ops.client.call=async(op,...rest)=>{if(op===EVERY_PATTERN)throw Object.assign(new Error('gone'),{status:404});return call(op,...rest);};s.ops.read=async()=>{for(const row of s.patterns)row.pattern.sources[0].channelKey='ck-2';};
 await assert.rejects(s.ops.update('a','kick-a',{volume:.8}),/gone/);assert.deepEqual(s.volumes(),[1,.6],'the channel got another key: nothing is guessed');
});
test('a receipt that names an unknown channel asks for a fresh read',()=>{
 const patterns=[{id:'a',pattern:{events:[],sources:[{id:'kick'}]}}];assert.equal(rowsWithChannels(patterns,[{patternId:'a',channelId:'gone',channel:{id:'gone'}}]),null);assert.equal(rowsWithChannels(patterns,[]),null);
 assert.equal(rowsWithChannels(patterns,[{patternId:'a',channelId:'kick',channel:{id:'kick',volume:2}}])[0].pattern.sources[0].volume,2);assert.equal(patterns[0].pattern.sources[0].volume,undefined,'the old rows stay as they are');
});

const saw=(id,channelKey,more={})=>({id,kind:'sample',name:'Saw',audioFileId:'saw',volume:1,...channelKey?{channelKey}:{},...more}),rack=(selected,...patterns)=>projectRackView({id:'project',selectedPattern:selected,patterns:patterns.map((sources,index)=>({id:'abc'[index],pattern:{events:[],sources}}))});
test('the rack lists a channel once, by its key, also without a rack id or with another sample range',()=>{
 const {rows,diagnostics}=rack('a',[saw('1','ck-1')],[saw('2','ck-1')],[saw('3','ck-1',{rackId:'r',sampleRange:{startSec:0,endSec:1}})]);assert.equal(rows.length,1);assert.deepEqual(rows[0].memberships.map(member=>member.sourceId),['1','2','3']);assert.equal(rows[0].current.membership.sourceId,'1');assert.ok(!diagnostics.some(item=>/binding_(conflict|incomplete)$/.test(item.code)));
 assert.equal(rack('a',[saw('1','ck-1',{rackId:'r'}),saw('2','ck-2',{rackId:'r'})]).rows.length,2,'two keys are two channels, whatever they share');
 assert.equal(rack('a',[saw('1')],[saw('2')]).rows.length,2,'without a key as before');
});
test('a row keeps its id when a new channel gets its key',()=>{
 assert.equal(rack('a',[saw('1',null,{rackId:'r'})]).rows[0].id,rack('a',[saw('1','ck-1',{rackId:'r'})]).rows[0].id);
});
test('using a channel in another pattern takes its settings and its key; a clone is a channel of its own',()=>{
 const row=rack('b',[saw('1','ck-1',{volume:.4,sampler:{pan:.5}})],[]).rows[0];assert.deepEqual(emptyRackSource(row,{id:'new'}),saw('new','ck-1',{volume:.4,sampler:{pan:.5}}));
 assert.match(emptyRackSourceTemplate(rack('c',[saw('1','ck-1')],[saw('2','ck-1',{volume:.2})],[]).rows[0]).reason,/different settings/);
 const source=saw('1','ck-1',{rackId:'r'}),pattern={id:'a',cloudRaw:{pattern:{sources:[source],events:[]}},cloudSources:{ui:'1'},steps:{},notes:{}},plan=planChannelClone({patterns:[pattern],channels:[{id:'ui',name:'Saw',type:'sample',patternSource:true,patternId:'a',sourceId:'1',cloudSource:source}]},'ui');
 assert.equal(plan.channel.cloudSource.channelKey,undefined);assert.equal(plan.channel.cloudSource.audioFileId,'saw');
});
test('an instrument saved with an empty instrument type is one row, not a second one beside its track',()=>{
 const piano={id:'lane',kind:'plugin',name:'Piano',laneId:'lane',instrumentType:''},patterns=[{id:'a',pattern:{events:[],sources:[piano]}},{id:'b',pattern:{events:[],sources:[]}}];
 const {rows}=projectRackView({id:'project',selectedPattern:'b',patterns,lanes:[{id:'lane',kind:'instrument',name:'Piano'}]});assert.equal(rows.length,1);assert.equal(rows[0].memberships.length,1);assert.equal(rows[0].lane.id,'lane');
});

/** The project as the page holds it, with the kick's settings in both patterns. */
function pageProject(settings={},more=[],{steps=[0],placements=[]}={}){
 const row=(id,steps)=>({id,name:id,ppq:96,bars:1,lengthTicks:384,pattern:{version:1,sources:[{id:'kick',kind:'sample',name:'Kick',audioFileId:'kick',rackId:'r',channelKey:'ck-1',volume:1,order:0,...settings},...more],events:steps.map(step=>({id:`${id}-${step}`,type:'sample',sourceId:'kick',tick:step*24,velocity:.8}))}});
 const raw={id:'project',name:'P',bpm:120,timelineRevision:'r1',lanes:[],placements:placements.map(item=>({id:'clip',patternId:'a',startMs:0,durationMs:2000,pattern:row('a',steps).pattern,...item})),patterns:[row('a',steps),row('b',[4])]};return normalizeCloudProject(raw,{},{projectId:'project',trackId:null});
}
const click=(project,step)=>{const next=structuredClone(project),pattern=next.patterns[0],id=Object.keys(pattern.cloudSources)[0];pattern.steps[id][step]=true;return next;};
const written=project=>{const {pattern}=serializeCloudPattern(project.patterns[0],project);return{volume:pattern.sources[0].volume,pan:pattern.sources[0].sampler?.pan,ticks:pattern.events.map(event=>event.tick).sort((a,b)=>a-b)};};
function behind(before,saved,step){const seen=[],rejected=[],engine={pending:click(before,step),snapshot:before,localBase:null,rebaseIds:null,inFlight:null,accept(project,shown=project){seen.push(shown);},settleSaveWaiters(){},onEditSettled(){},onEditRejected:error=>rejected.push(error)};CloudEngine.prototype.acceptSaved.call(engine,saved);return{engine,seen,rejected};}
test('a step clicked while a channel setting is being saved stays, and is written with the new setting',()=>{
 const before=pageProject(),saved=pageProject({volume:.5,sampler:{pan:.4}}),{engine,seen}=behind(before,saved,3);
 assert.deepEqual(written(engine.pending),{volume:.5,pan:.4,ticks:[0,72]});assert.deepEqual(written(seen[0]),{volume:.5,pan:.4,ticks:[0,72]},'it stays on screen');assert.deepEqual(engine.pending.patterns[1],saved.patterns[1],'the other pattern is not touched');
});
test('a step refused because only channel settings changed meanwhile is put onto the new ones',()=>{
 const before=pageProject(),next=click(before,3),fresh=pageProject({volume:.5});assert.equal(editTargetsUnchanged(before,next,fresh).ok,true);assert.deepEqual(written(rebaseLocalEdits(next,before,fresh)),{volume:.5,pan:undefined,ticks:[0,72]});
});
const draw=project=>{const next=structuredClone(project),pattern=next.patterns[0],id=Object.keys(pattern.cloudSources)[0];(pattern.notes[id]??=[]).push({id:'mine',start:1,duration:1,pitch:64,velocity:.8});return next;};
test('a step someone else added meanwhile stays beside the one clicked here, in every way the two can meet',()=>{
 const before=pageProject(),saved=pageProject({volume:.5},[],{steps:[0,8]}),{engine,seen}=behind(before,saved,3);
 assert.deepEqual(written(engine.pending),{volume:.5,pan:undefined,ticks:[0,72,192]});assert.deepEqual(written(seen[0]).ticks,[0,72,192],'both are shown');
 assert.deepEqual(written(rebaseQueuedEdits(click(click(before,3),5),click(before,3),pageProject({},[],{steps:[0,3,8]}))).ticks,[0,72,120,192],'a second click behind a save');
});
test('a note drawn over a pattern someone else changed is reported, never written over it; with only new settings it is kept',()=>{
 const before=pageProject(),run=saved=>{const seen=[],rejected=[],engine={pending:draw(before),snapshot:before,localBase:null,accept(project,shown=project){seen.push(shown);},settleSaveWaiters(){},onEditSettled(){},onEditRejected:error=>rejected.push(error)};CloudEngine.prototype.acceptSaved.call(engine,saved);return{engine,seen,rejected};};
 const saved=pageProject({},[],{steps:[0,8]}),lost=run(saved);assert.equal(lost.engine.pending,null);assert.equal(lost.seen[0],saved);assert.match(lost.rejected[0].message,/Repeat the edit/);
 const kept=run(pageProject({volume:.5}));assert.equal(kept.rejected.length,0);assert.equal(Object.values(kept.engine.pending.patterns[0].notes).flat().filter(note=>note.id==='mine').length,1);assert.equal(written(kept.engine.pending).volume,.5);
});
test('a step clicked while a channel is being added is put beside the new channel',()=>{
 const {engine,rejected}=behind(pageProject(),pageProject({},[{id:'hat',kind:'sample',name:'Hat',audioFileId:'hat',volume:1,order:1}]),3);
 assert.equal(rejected.length,0);assert.deepEqual(written(engine.pending).ticks,[0,72]);assert.equal(serializeCloudPattern(engine.pending.patterns[0],engine.pending).pattern.sources.length,2);
});
test('another person\u2019s step in the pattern does not refuse a clip move; it does refuse \u201cMake unique\u201d',()=>{
 const base=pageProject({},[],{placements:[{}]}),fresh=pageProject({},[],{steps:[0,8],placements:[{}]}),moved=structuredClone(base),unique=structuredClone(base);moved.clips[0].start=4;unique.clips[0].patternId='b';
 assert.equal(editTargetsUnchanged(base,moved,fresh).ok,true);assert.equal(editTargetsUnchanged(base,unique,fresh).ok,false);assert.equal(editTargetsUnchanged(base,moved,pageProject({},[],{placements:[{startMs:500}]})).ok,false,'the clip itself was moved');
});
test('a second quick turn starts from the first one and only a change that is not saved is taken back',()=>{
 const levels=new RackLevels(),first=levels.add('kick',{volume:.7});assert.equal(levels.value('kick','volume',.5),.7);const second=levels.add('kick',{volume:.6});first();
 assert.deepEqual(levels.instead('kick',['volume','muted']),{volume:.6,muted:null},'the first is refused while the second is being saved');second();assert.deepEqual(levels.instead('kick',['volume']),{volume:null});assert.equal(levels.value('kick','volume',.5),.5);
 levels.add('kick',{muted:false});assert.equal(levels.value('kick','muted',true),false);assert.equal(levels.value('hat','muted',true),true);
});
test('an edit made during a channel save waits for it, also when that save fails',async()=>{
 const log=[],engine=Object.assign(Object.create(CloudEngine.prototype),{ready:true,_interacting:false,editSeq:0,inFlight:null,localBase:null,pending:null,async flushBatch(){log.push('edit saved');this.pending=null;}});
 for(const failing of[false,true]){const s=studio(),call=s.ops.client.call;log.length=0;s.ops.flush=()=>engine.flush();s.ops.hold=()=>engine.holdEdits();let edited;
  s.ops.client.call=async(...args)=>{engine.pending={};edited=engine.flush({idle:true});await new Promise(resolve=>setTimeout(resolve,5));log.push('channel answered');if(failing)throw Object.assign(new Error('no'),{status:400});return call(...args);};
  await s.ops.update('a','kick-a',{volume:.8}).then(()=>assert.equal(failing,false),()=>assert.equal(failing,true));await edited;assert.deepEqual(log,['channel answered','edit saved']);assert.equal(engine.editHold,null);}
});
test('the sample stays known after a change: the answer leaves out its length and address; another sample is read again',()=>{
 const file={audioUrl:'/a',durationSec:2,mimeType:'audio/wav'},patterns=[{id:'a',pattern:{sources:[{id:'kick',audioFileId:'one',volume:1,...file}],events:[]}}],answer=channel=>rowsWithChannels(patterns,[{patternId:'a',channelId:'kick',channel:{id:'kick',...channel}}]);
 assert.deepEqual(answer({audioFileId:'one',volume:.5})[0].pattern.sources,[{id:'kick',audioFileId:'one',volume:.5,...file}]);assert.equal(answer({audioFileId:'two',volume:.5}),null);
 assert.equal(answer({audioFileId:'two',volume:.5,audioUrl:'/b',durationSec:1,mimeType:'audio/mp3'})[0].pattern.sources[0].durationSec,1);assert.equal(patterns[0].pattern.sources[0].volume,1);
});
test('another sample: Undo and Redo work although the answers leave out its length and address',async()=>{
 const s=studio(),call=s.ops.client.call,samples=()=>s.patterns.map(row=>row.pattern.sources[0].audioFileId);for(const row of s.patterns)Object.assign(row.pattern.sources[0],{audioFileId:'one',durationSec:2,audioUrl:'/one'});
 s.ops.client.call=async(...args)=>{const answer=await call(...args);for(const copy of answer.data.copies)for(const key of['audioUrl','durationSec'])delete copy.channel[key];return answer;};
 s.ops.read=async()=>{for(const row of s.patterns)Object.assign(row.pattern.sources[0],s.calls.at(-1).body.copies?.find(copy=>copy.patternId===row.id).channel??s.calls.at(-1).body.channel);};
 await s.ops.update('a','kick-a',{audioFileId:'two',durationSec:1,audioUrl:'/two'});assert.deepEqual(samples(),['two','two']);await s.steps[0].undo();assert.deepEqual(samples(),['one','one']);await s.steps[0].redo();assert.deepEqual(samples(),['two','two']);
});

test('a later save time alone never locks Undo when the project is read again; another person\u2019s change still does',async()=>{
 const {CloudPatternHistory}=await import('./cloud-pattern-history.js');
 const project=(volume,updatedAt)=>normalizeCloudProject({id:'p',title:'P',bpm:120,timelineRevision:updatedAt,lanes:[],placements:[],clips:[],patterns:['a','b'].map(id=>({id,name:id,bars:1,ppq:96,updatedAt,pattern:{sources:[{id:`kick-${id}`,kind:'sample',name:'Kick',audioFileId:'f',volume}],events:[]}}))});
 const history=new CloudPatternHistory({engine:{session:{}}});history.context=()=>({projectId:'p',trackId:'t',contextVersion:1});
 history.observe(project(.8,'2026-01-01T00:00:00Z'));history.entries=[{kind:'external_step'}];history.index=1;
 history.observe(project(.8,'2026-01-01T00:00:05Z'));assert.equal(history.blocked,null);assert.equal(history.entries.length,1);assert.equal(history.drifted(project(.8,'2026-01-01T00:00:09Z')),false);
 assert.equal(history.drifted(project(.3,'2026-01-01T00:00:09Z')),true);history.observe(project(.3,'2026-01-01T00:00:09Z'));assert.match(String(history.blocked),/changed outside/);
});
