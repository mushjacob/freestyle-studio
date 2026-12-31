import test from 'node:test';
import assert from 'node:assert/strict';
import {EVERY_PATTERN,PatternChannelOps,channelPreview,patternBodies,rowsWithChannels} from './pattern-channel-ops.js';
import {STUDIO_API_OPERATIONS} from './studio-api-client.js';
import {projectRackView,rackOrderedSources,starterLabsRank} from './project-rack-view.js';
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
 state.ops=new PatternChannelOps({client,operations:known,getScope:()=>({projectId:'project'}),read:async()=>{state.reads++;},adopt,revision:()=>`r${state.revision}`,savedSources:pattern=>state.patterns.find(item=>item.id===pattern).pattern.sources,savedPatterns:()=>state.patterns,history});return state;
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
test('an instrument lane is one row, whether a pattern names its type or not, and with different keys; two types stay two rows',()=>{
 const piano=(instrumentType,channelKey)=>({id:`p-${channelKey}`,kind:'plugin',name:'LABS',laneId:'lane',instrumentType,channelKey}),view=(...types)=>projectRackView({id:'project',selectedPattern:'a',patterns:types.map((type,index)=>({id:'abc'[index],pattern:{events:[],sources:[piano(type,`ck-${index}`)]}})),lanes:[{id:'lane',kind:'instrument',name:'LABS'}]}).rows;
 for(const types of[['labs',''],['','labs'],['labs',null,'labs']]){const rows=view(...types);assert.equal(rows.length,1,types.join());assert.equal(rows[0].memberships.length,types.length);}
  // A pattern that holds the lane twice (the old second row could be used in a pattern) keeps two rows, in every order.
 const twice=order=>projectRackView({id:'project',selectedPattern:'a',patterns:order.map((types,index)=>({id:'abc'[index],pattern:{events:[],sources:types.map((type,n)=>({...piano(type,`ck-${n}`),id:`p-${index}-${n}`}))}})),lanes:[{id:'lane',kind:'instrument',name:'LABS'}]}).rows.map(row=>row.memberships.length).sort();
 assert.deepEqual(twice([[''],['labs','']]),[1,2]);assert.deepEqual(twice([['labs',''],['']]),[1,2]);assert.deepEqual(twice([['labs'],['','labs'],['']]),[2,2]);
 assert.equal(view('labs','other').length,2);assert.deepEqual(view('','labs','other').map(row=>row.memberships.length).sort(),[1,2]);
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
test('a note drawn over a pattern someone else changed, or that got new settings, is put beside it; anything else is reported',()=>{
 const before=pageProject(),run=(saved,pending=draw(before))=>{const seen=[],rejected=[],engine={pending,snapshot:before,localBase:null,accept(project,shown=project){seen.push(shown);},settleSaveWaiters(){},onEditSettled(){},onEditRejected:error=>rejected.push(error)};CloudEngine.prototype.acceptSaved.call(engine,saved);return{engine,seen,rejected};},mine=project=>Object.values(project.patterns[0].notes).flat().filter(note=>note.id==='mine').length;
 const saved=pageProject({},[],{steps:[0,8]}),both=run(saved);assert.equal(both.rejected.length,0);assert.equal(mine(both.engine.pending),1);assert.deepEqual(score(both.engine.pending),['1:64','step 0','step 8']);
 const kept=run(pageProject({volume:.5}));assert.equal(kept.rejected.length,0);assert.equal(mine(kept.engine.pending),1);assert.equal(written(kept.engine.pending).volume,.5);
 const renamed=structuredClone(before);renamed.patterns[0].name='Mine';const lost=run(saved,renamed);assert.equal(lost.engine.pending,null);assert.equal(lost.seen[0],saved);assert.match(lost.rejected[0].message,/Repeat the edit/);
});
/** `pageProject` with notes someone drew: [id, start, pitch]. */
const withNotes=(notes,options)=>{const project=pageProject({},[],options),pattern=project.patterns[0],id=Object.keys(pattern.cloudSources)[0],raw=structuredClone(project.cloud.rawProject);raw.patterns[0].pattern.events.push(...notes.map(([id,start,pitch,more])=>({id,type:'sample',sourceId:'kick',note:pitch,pitch,tick:start*96,startTick:start*96,durationTick:96,velocity:.8,...more})));assert.ok(id);return normalizeCloudProject(raw,{},{projectId:'project',trackId:null});};
const kickNotes=project=>{const pattern=project.patterns[0];return pattern.notes[Object.keys(pattern.cloudSources)[0]]??=[];},change=(project,run)=>{const next=structuredClone(project);run(kickNotes(next),next.patterns[0]);return next;};
const score=project=>serializeCloudPattern(project.patterns[0],project).pattern.events.map(event=>event.durationTick==null?`step ${event.tick/24}`:`${event.startTick/96}:${event.note}`).sort();
test('a note edited behind a step save that met another person\u2019s change goes onto their version, one note at a time',()=>{
 const base=click(withNotes([['n1',0,60],['n2',2,62]]),3),saved=withNotes([['n1',0,60],['n2',2,62],['theirs',3,67]],{steps:[0,3,8]}),run=edit=>score(rebaseQueuedEdits(change(base,edit),base,saved)),kept=['3:67','step 0','step 3','step 8'];
 assert.deepEqual(run(notes=>notes.push({id:'mine',start:1,duration:1,pitch:64,velocity:.8})),['0:60','1:64','2:62',...kept].sort(),'drawn');
 assert.deepEqual(run(notes=>{notes.find(note=>note.id==='n1').pitch=72;}),['0:72','2:62',...kept].sort(),'moved');
 assert.deepEqual(run(notes=>{notes.splice(notes.findIndex(note=>note.id==='n2'),1);}),['0:60',...kept].sort(),'deleted');
 assert.deepEqual(run((notes,pattern)=>{pattern.steps[Object.keys(pattern.cloudSources)[0]][5]=true;notes.push({id:'mine',start:1,duration:1,pitch:64,velocity:.8});}),['0:60','1:64','2:62','step 5',...kept].sort(),'a step and a note');
});
test('a refused save with a note and a step is put onto the fresh project and sent again; the same note changed there is refused by name',async()=>{
 const base=withNotes([['n1',0,60]]),next=change(base,(notes,pattern)=>{pattern.steps[Object.keys(pattern.cloudSources)[0]][5]=true;notes.push({id:'mine',start:1,duration:1,pitch:64,velocity:.8});}),error=()=>Object.assign(new Error('timeline changed'),{status:412});
 const retry=(next,fresh,refusal,pending=null)=>{const engine={ready:true,projectId:'project',loadVersion:1,pending,patternHistory:{captureEdit:(from,to)=>({from,to})},session:{projectId:'project',trackId:null,contextVersion:1,refresh:async()=>{engine.session.project=fresh;}}};return CloudEngine.prototype.retryAfterTimelineConflict.call(engine,refusal,{base,next,requests:[]});};
 const theirs=withNotes([['n1',0,60],['theirs',3,67]],{steps:[0,8]});for(const pending of[null,change(next,notes=>notes.pop())]){const result=await retry(next,theirs,error(),pending);assert.deepEqual(score(result.next),['0:60','1:64','3:67','step 0','step 5','step 8']);assert.equal(result.repeatable,true);assert.deepEqual(score(result.base),score(theirs));}
 const refused=error();assert.equal(await retry(change(base,notes=>{notes[0].pitch=72;}),withNotes([['n1',0,65]]),refused),null);assert.match(refused.message,/^Not saved: “a” changed in Freestyle/);
 const renamed=structuredClone(next);renamed.patterns[0].name='Mine';assert.equal(await retry(renamed,theirs,error()),null,'a rename with it is not a note edit');
});
test('the same note changed by both is reported; a note both deleted, or already there, is not',()=>{
 const base=click(withNotes([['n1',0,60]]),3),move=change(base,notes=>{notes.find(note=>note.id==='n1').pitch=72;}),remove=change(base,notes=>{notes.splice(notes.findIndex(note=>note.id==='n1'),1);}),add=change(base,notes=>notes.push({id:'mine',start:1,duration:1,pitch:64,velocity:.8}));
 for(const local of[move,remove])assert.throws(()=>rebaseQueuedEdits(local,base,withNotes([['n1',0,65]],{steps:[0,3]})),error=>error.code==='edit_rebase_conflict'&&/Repeat the edit/.test(error.message));
 assert.throws(()=>rebaseQueuedEdits(move,base,withNotes([],{steps:[0,3]})),/Repeat the edit/);assert.deepEqual(score(rebaseQueuedEdits(remove,base,withNotes([],{steps:[0,3,8]}))),['step 0','step 3','step 8']);
 assert.deepEqual(score(rebaseQueuedEdits(add,base,withNotes([['n1',0,60],['fl:2:s-mine',1,64]],{steps:[0,3]}))),['0:60','1:64','step 0','step 3'],'FL saved it first, under its own id');
});
test('a note that comes back under another id is still the same note',()=>{
 const base=click(withNotes([['n1',0,60],['n2',2,62]]),3),saved=withNotes([['fl:2:s-n1',0,60],['x9',2,62],['theirs',3,67]],{steps:[0,3]}),next=change(base,notes=>{notes.find(note=>note.id==='n1').start=1;notes.find(note=>note.id==='n2').pitch=50;});
 const merged=rebaseQueuedEdits(next,base,saved);assert.deepEqual(score(merged),['1:60','2:50','3:67','step 0','step 3']);assert.deepEqual(serializeCloudPattern(merged.patterns[0],merged).pattern.events.filter(event=>event.durationTick!=null).map(event=>event.id).sort(),['fl:2:s-n1','theirs','x9']);
});
test('another person\u2019s name and length stay beside a note drawn here',()=>{
 const base=click(withNotes([['n1',0,60]]),3),saved=withNotes([['n1',0,60]],{steps:[0,3]}),raw=structuredClone(saved.cloud.rawProject);Object.assign(raw.patterns[0],{name:'Theirs',bars:2,lengthTicks:768});const theirs=normalizeCloudProject(raw,{},{projectId:'project',trackId:null});
 const row=rebaseQueuedEdits(change(base,notes=>notes.push({id:'mine',start:1,duration:1,pitch:64,velocity:.8})),base,theirs).patterns[0];assert.equal(row.name,'Theirs');assert.equal(row.bars,2);assert.equal(serializeCloudPattern(row,theirs).lengthTicks,768);
});
test('a note drawn behind a save keeps a channel someone else added, and finds the channel its own first note added',()=>{
 const hat={id:'hat',kind:'sample',name:'Hat',audioFileId:'hat',volume:1,order:1},base=click(pageProject(),3),note=(id,start)=>({id,start,duration:1,pitch:64,velocity:.8}),merged=rebaseQueuedEdits(change(base,notes=>notes.push(note('mine',1))),base,pageProject({},[hat],{steps:[0,3]}));
 assert.deepEqual(serializeCloudPattern(merged.patterns[0],merged).pattern.sources.map(source=>source.id),['kick','hat']);assert.deepEqual(score(merged),['1:64','step 0','step 3']);
 // The first note put the lane's instrument into the pattern; the save names its channel differently on the page.
 const first=pageProject();first.channels.push({id:'lane',laneId:'lane',type:'instrument',name:'Piano',volume:1});first.patterns[0].notes.lane=[note('one',0)];const second=structuredClone(first);second.patterns[0].notes.lane.push(note('two',2));
 const raw=structuredClone(first.cloud.rawProject);raw.patterns[0].pattern.sources.push({id:'lane',kind:'plugin',name:'Piano',laneId:'lane',volume:1,order:1});raw.patterns[0].pattern.events.push({id:'one',type:'midi',sourceId:'lane',note:64,startTick:0,durationTick:96,velocity:.8});raw.lanes=[{id:'lane',kind:'instrument',name:'Piano'}];
 const saved=normalizeCloudProject(raw,{},{projectId:'project',trackId:null});assert.ok(!Object.hasOwn(saved.patterns[0].cloudSources,'lane'),'another name on the page');assert.deepEqual(score(rebaseQueuedEdits(second,first,saved)),['0:64','2:64','step 0']);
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
 // Opening a new project can switch its link on; a new title or tempo is a change.
 const shared=(more)=>{const next=project(.8,'2026-01-01T00:00:09Z');return{...next,cloud:{...next.cloud,rawProject:{...next.cloud.rawProject,...more}}};};
 assert.equal(history.drifted(shared({share:{linkEnabled:true},role:'owner',studioUrl:'https://x'})),false);assert.equal(history.drifted(shared({title:'Renamed'})),true);assert.equal(history.drifted(shared({timingMap:{revision:2}})),true);
 assert.equal(history.drifted(project(.3,'2026-01-01T00:00:09Z')),true);history.observe(project(.3,'2026-01-01T00:00:09Z'));assert.match(String(history.blocked),/changed outside/);
});

test('an instrument step that FL Studio saved under another id is still that step: switched off it stays off, and it is never doubled',()=>{
 const make=(ids,more=[])=>normalizeCloudProject({id:'project',name:'P',bpm:120,timelineRevision:'r1',lanes:[{id:'lane',kind:'instrument',name:'Piano'}],placements:[],patterns:[{id:'a',name:'a',ppq:96,bars:1,lengthTicks:384,pattern:{version:1,sources:[{id:'piano',kind:'plugin',laneId:'lane',name:'Piano',volume:1,order:0}],events:[...ids.map(([id,tick,velocity=.8])=>({id:id??`vegetable-step:piano:${tick}`,type:'midi',sourceId:'piano',startTick:tick,durationTick:24,note:60,velocity})),...more]}}]},{},{projectId:'project',trackId:null});
 const base=make([[null,0],[null,48]]),events=(saved,change,rebase=rebaseLocalEdits)=>{const local=structuredClone(base);change(local.patterns[0].steps.piano);const out=rebase(local,base,saved);return serializeCloudPattern(out.patterns[0],out).pattern.events.map(event=>[event.startTick,event.velocity]).sort((a,b)=>a[0]-b[0]);};
 assert.equal(base.patterns[0].steps.piano[2],.8);
 for(const saved of[make([['x1',0],['x2',48]]),make([['x1',0],['x2',48],['theirs',96]]),make([[null,0],[null,48],['theirs',96]])]){
  const theirs=saved.patterns[0].notes.piano.some(note=>note.id==='theirs')?[[96,.8]]:[];
  assert.deepEqual(events(saved,steps=>{steps[2]=false;}),[[0,.8],...theirs]);
  assert.deepEqual(events(saved,steps=>{steps[2]=.5;}),[[0,.8],[48,.5],...theirs]);
  assert.deepEqual(events(saved,steps=>{steps[2]=false;},rebaseQueuedEdits),[[0,.8],...theirs],'also for steps only, queued behind a save');assert.deepEqual(events(saved,steps=>{steps[2]=.5;},rebaseQueuedEdits),[[0,.8],[48,.5],...theirs]);
 }
 assert.deepEqual(events(make([['x1',0],['x2',48],['x3',72]]),steps=>{steps[3]=.8;}),[[0,.8],[48,.8],[72,.8]]);
});
test('a channel save is fenced: a project read under way when it starts is not adopted over it',async()=>{
 const s=studio(),seen=[];s.ops.fence=async write=>{seen.push(['start',s.volumes()[0]]);const result=await write();seen.push(['end',s.calls.length]);return result;};
 await s.ops.update('a','kick-a',{volume:.8});assert.deepEqual(seen,[['start',1],['end',1]]);await s.steps[0].undo();assert.equal(seen.length,4,'Undo too');
});

const starterSources=(first=0)=>[{id:'plugin:labs',kind:'plugin',name:'LABS',laneId:'',instrumentType:'labs',channelKey:'ck-l',order:first},...['Kick','Snare','Hi Hat','808'].map((name,index)=>({id:`sample:${index}`,kind:'sample',name,audioFileId:`a${index}`,rackId:['kick-audio','snare-audio','hihat-audio','808-audio'][index],channelKey:`ck-${index}`,order:first?index:index+1}))];
const starterLanes=[{id:'l1',kind:'instrument',trackType:'plugin',name:'LABS',pluginChain:[{type:'labs'},{type:'native-eq'}]},{id:'l2',kind:'instrument',trackType:'pattern',name:'Pattern 1',pluginChain:[{type:'native-reverb'}]}],names=(sources,lanes=starterLanes)=>projectRackView({id:'project',selectedPattern:'a',patterns:[{id:'a',pattern:{events:[],sources}}],lanes}).rows.map(row=>row.name);
test('a new project’s rack is Kick, Snare, Hi Hat, 808 and one LABS: no pattern and no second LABS in it',()=>{
 assert.deepEqual(names(starterSources()),['Kick','Snare','Hi Hat','808','LABS']);
 assert.deepEqual(names([...starterSources(),{id:'s5',kind:'sample',name:'Bongo',audioFileId:'b',rackId:'b',channelKey:'ck-b',order:5}]),['Kick','Snare','Hi Hat','808','LABS','Bongo'],'new channels come after it');
});
test('an instrument track that no channel plays keeps its own row, also a second one of the same type',()=>{
 assert.deepEqual(names(starterSources(),[...starterLanes,{id:'l3',kind:'instrument',trackType:'plugin',name:'LABS 2',pluginChain:[{type:'labs'}]},{id:'l4',kind:'instrument',trackType:'plugin',name:'Serum',pluginChain:[{type:'serum'}]}]).slice(0,5),['Kick','Snare','Hi Hat','808','LABS']);
 assert.deepEqual(names(starterSources(),[...starterLanes,{id:'l3',kind:'instrument',trackType:'plugin',name:'LABS 2',pluginChain:[{type:'labs'}]},{id:'l4',kind:'instrument',trackType:'plugin',name:'Serum',pluginChain:[{type:'serum'}]}]).slice(5).sort(),['LABS 2','Serum']);
});
test('a moved channel ends the starter order: the saved order counts',()=>{
 const moved=starterSources().map(source=>source.id==='plugin:labs'?{...source,order:1}:source.id==='sample:0'?{...source,order:0}:source);assert.equal(starterLabsRank(moved),null);assert.deepEqual(names(moved),['Kick','LABS','Snare','Hi Hat','808']);
 assert.deepEqual(rackOrderedSources(starterSources()).map(source=>source.name),['Kick','Snare','Hi Hat','808','LABS']);assert.deepEqual(rackOrderedSources(moved),moved);
});
test('Undo and Redo of a channel change can be shown before the server answers',async()=>{
 const s=studio();await s.ops.update('a','kick-a',{volume:.8});const {previewModel}=s.steps[0],volumes=raw=>raw.patterns.map(row=>row.pattern.sources[0].volume),raw={patterns:structuredClone(s.patterns)};
 assert.equal(previewModel('undo',raw),true);assert.deepEqual(volumes(raw),[1,.6]);assert.equal(previewModel('redo',raw),true);assert.deepEqual(volumes(raw),[.8,.8]);assert.deepEqual(s.volumes(),[.8,.8],'the saved rows stay as they are');
 raw.patterns[1].pattern.sources[0].volume=.3;assert.equal(previewModel('undo',raw),false,'another value by now: nothing is shown');assert.deepEqual(volumes(raw),[.8,.3]);
});
test('a preview compares what the channels hold, not how the answer is written',()=>{
 const row=sources=>[{id:'a',data:{pattern:{sources,events:[]}}}],before=patternBodies(row([{id:'k',volume:1,laneId:null}])),after=patternBodies(row([{id:'k',volume:.5}])),show=channelPreview(before,after),raw={patterns:row([{volume:.5,id:'k',pitch:null}])};
 assert.equal(show('undo',raw),true);assert.equal(raw.patterns[0].data.pattern.sources[0].volume,1);assert.equal(channelPreview(after,patternBodies(row([{volume:.5,id:'k'}]))),null,'nothing changed, nothing to show');
});
test('LABS stays below the 808 in a pattern that uses only some of the channels',()=>{
 const all=starterSources(),shown=second=>projectRackView({id:'project',selectedPattern:'b',patterns:[{id:'a',pattern:{events:[],sources:all}},{id:'b',pattern:{events:[],sources:second}}],lanes:starterLanes}).rows.map(row=>row.name),order=['Kick','Snare','Hi Hat','808','LABS'];
 assert.deepEqual(shown([]),order,'an empty pattern');assert.deepEqual(shown([all[1]]),order,'only the kick');assert.deepEqual(shown([all[0]]),order,'only LABS');
 const moved=all.map(source=>({...source,order:{LABS:4,Kick:1,Snare:0,'Hi Hat':2,808:3}[source.name]}));assert.deepEqual(shown(moved),['Snare','Kick','Hi Hat','808','LABS'],'moved in this pattern: its own order counts, nothing jumps to the end');
});
