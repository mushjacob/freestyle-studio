/** What waits here for its turn (a new track, a step, a cut, a mixer value) must not undo or overwrite newer work: somebody else's, or
 * one's own. The real functions of all six views. */
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const views=['Vegetable Studio','Trashlab','Disabelton','Illogic Amateur','Illogic Amateur Classic','Street Band'],load=(view,name)=>import(new URL(`../${encodeURIComponent(view)}/${name}`,import.meta.url)),source=view=>readFileSync(new URL(`../${encodeURIComponent(view)}/app.js`,import.meta.url),'utf8');
const cut=(text,start,end)=>{const from=text.indexOf(start);assert.ok(from>=0,start);const to=text.indexOf(end,from+1);assert.ok(to>0,end);return text.slice(from,to);},clone=value=>structuredClone(value);
for(const view of views)test(`${view}: a new track is only the one Freestyle names, never the one somebody else adds meanwhile`,async()=>{
 const text=source(view),ids=cut(text,'const madeLaneIds=','\nconst laneToSend=')+'\n'+cut(text,'const laneToSend=','\n'),model=lanes=>({cloud:{timelineLaneIds:lanes.map(lane=>lane.id),rawProject:{lanes}}}),actions=[],deleted=[],drawn=[];
 const names={engine:{projectId:'p',project:model([{id:'a',name:'A'}]),refresh:async()=>{},session:{rawProject:{}}},project:{cloud:{timelineLaneIds:['local-1'],rawProject:{lanes:[]}}},uid:()=>'1',laneRowHints:()=>new Map(),setLaneRowHint(){},replaceLaneRowHints(){},rowOfNewTrack:()=>1,showNewTrack:(shown,row)=>drawn.push(row.id),showTrackOrder:()=>true,showDeletedTrack:()=>true,
  actInTurn:(label,run,change)=>{actions.push({label,run,change});},laneContents:()=>({empty:true,clipIds:[],sources:[]}),playlistTrackName:()=>'New',deletePlaylistTrackNow:id=>deleted.push(id),deleteBlockReason:()=>null,confirmPlaylistTrackDelete:()=>true};
 const {add,remove}=new Function(...Object.keys(names),ids+cut(text,'function newTrackInTurn(','\n}\n')+'\n}\n'+cut(text,'async function deletePlaylistTrack(','\n}\n')+'\n}\nreturn{add:newTrackInTurn,remove:deletePlaylistTrack};')(...Object.values(names));
 let finish;add({name:'New',id:'local-1'},({onCreated})=>new Promise((done,fail)=>{finish={done:id=>{if(id)onCreated(id);done();},fail};}));await remove(0,{confirmed:true});const [create,erase]=actions,running=create.run();
 const others=model([{id:'a',name:'A'},{id:'theirs',name:'Theirs'}]);create.change(others);assert.deepEqual(drawn,['local-1'],'the new track is still shown beside it');
 assert.equal(await erase.run(),null);assert.deepEqual(deleted,[],'nothing is deleted while the track has no saved id');
 drawn.length=0;assert.equal(create.change(model([{id:'a',name:'A'},{id:'mine',name:'New'}])),false,'the saved one is there: not drawn twice');assert.deepEqual(drawn,[]);
 finish.done('mine');await running;await erase.run();assert.deepEqual(deleted,['mine']);
 actions.length=0;deleted.length=0;names.project.cloud.timelineLaneIds=['local-2'];add({name:'New',id:'local-2'},()=>Promise.reject(new Error('refused')));await remove(0,{confirmed:true});await assert.rejects(actions[0].run(),/refused/);await actions[1].run();assert.deepEqual(deleted,[],'refused: there is nothing to delete');
});
const row=(steps,notes={})=>({id:'pat',cloudId:'pat',name:'Beat',bars:1,steps:{kick:steps},notes,cloudSources:{kick:'s'},cloudRaw:{ppq:96,lengthTicks:384,bars:1,pattern:{sources:[{id:'s'}],events:[]}}}),beat=(steps,notes)=>({id:'p',bpm:120,selectedPattern:'pat',channels:[{id:'kick'}],patterns:[row(steps,notes)],clips:[],audioClips:[],cloud:{projectId:'p'}}),on=(...at)=>Array.from({length:16},(_,step)=>at.includes(step)),steps=project=>project.patterns[0].steps.kick.flatMap((value,step)=>value?[step]:[]);
for(const view of views)test(`${view}: a step that waited is put beside the one somebody else set`,async()=>{
 const {rebaseQueuedEdits}=await load(view,'cloud-edit-rebase.js'),run=(mine,base,saved)=>steps(rebaseQueuedEdits(beat(mine),beat(base),beat(saved)));
 assert.deepEqual(run(on(0,3,5),on(0,3),on(0,3,9)),[0,3,5,9]);assert.deepEqual(run(on(0),on(0,3),on(0,3,9)),[0,9],'taken away here, set there');assert.deepEqual(run(on(0,3),on(0),on(0,3)),[0,3],'both set the same one');
 const asNote=beat(on(0),{kick:[{id:'n',start:.75,duration:.25,pitch:60,velocity:100/128}]});assert.deepEqual(rebaseQueuedEdits(beat(on(0)),beat(on(0,3)),asNote).patterns[0].notes.kick,[],'a step that was read back as a note is the same step');
 const {HeldEdits}=await load(view,'held-edits.js'),app=source(view),engine=readFileSync(new URL(`../${encodeURIComponent(view)}/cloud-engine.js`,import.meta.url),'utf8');assert.ok(app.includes('rebase:(local,base,saved)=>rebaseQueuedEdits('));for(const part of ['next=rebaseQueuedEdits(local,this.localBase','kept=rebaseQueuedEdits(this.pending,local'])assert.ok(engine.includes(part),part);
 const live={projectId:'p',ready:true,snapshot:beat(on(0)),pending:null,update(project){this.pending=project;}};let wait=true;const held=new HeldEdits({engine:live,blocked:()=>wait,rebase:rebaseQueuedEdits,later(){}});
 held.show(clone(live.snapshot));held.act(()=>new Promise(()=>{}),{label:'other'});assert.equal(held.take(beat(on(0,5))),true);live.snapshot=beat(on(0,9));assert.deepEqual(steps(held.show(clone(live.snapshot))),[0,5,9]);
});
for(const view of views)test(`${view}: a Cut that is saved late does not replace what was copied after it`,async()=>{
 const {PlaylistClipboard}=await load(view,'playlist-clipboard.js');let n=0;const board=new PlaylistClipboard({idFactory:()=>'id-'+ ++n,createKey:()=>'key-'+ ++n}),audio=(id,start)=>({id,cloudId:id,laneId:'l',track:0,cloudTrackIndex:0,start,length:2,offset:0,offsetKnown:true,name:id,volume:1,mute:false,cloudRaw:{id,laneId:'l',startMs:start*500,durationSec:1,audioOffsetSec:0,audioFileId:'f'}});
 const project=(...clips)=>({id:'p',bpm:120,patterns:[],clips:[],audioClips:clips,cloud:{projectId:'p',trackId:'t',timelineLaneIds:['l']}}),a=audio('a',0),b=audio('b',4),c=audio('c',8);
 const finish=(plan,entry,after)=>{const requests=board.cutReadRequests(plan),timing=clip=>({start_ms:clip.cloudRaw.startMs,duration_sec:1,audio_offset_sec:0});const results=requests.map(request=>({ok:true,projectId:'p',operation:'delete',dry_run:true,applied:false,ripple:false,lane_ids:request.lane_ids,start_ms:request.start_ms,end_ms:request.end_ms,idempotency_key:request.idempotency_key,ops:[{op:'remove',id:entry.id,expected:timing(entry)}],inverse_ops:[{op:'restore',id:entry.id,...timing(entry)}]}));board.prepareCut(plan,results);return board.confirmCut(plan,{project:after,receipt:{ok:true,project_id:'p',applied:true,applied_ops:1}});};
 const first=board.press();board.copy({project:project(a,b,c),selectedIds:['b']});finish(board.cut({project:project(a,b,c),selectedIds:['a'],epoch:first}),a,project(b,c));assert.deepEqual(board.snapshot().entries.map(entry=>entry.clip.id),['b'],'copied after the Cut was pressed, before it was its turn');
 const one=board.press(),two=board.press();finish(board.cut({project:project(b,c),selectedIds:['b'],epoch:one}),b,project(c));finish(board.cut({project:project(c),selectedIds:['c'],epoch:two}),c,project());assert.deepEqual(board.snapshot().entries.map(entry=>entry.clip.id),['c'],'of two cuts the later one stays');
 assert.ok(source(view).includes("epoch=action==='cut'?playlistClipboard.press():null"));
});
for(const view of views)test(`${view}: how old a mixer value is counts from the moment it was set`,async()=>{
 const [{StudioApiMixer,HAND_VALUE_MS},{MixerControlQueue}]=await Promise.all([load(view,'studio-api-mixer.js'),load(view,'mixer-control-queue.js')]),text=source(view),asked=[],sent=[];
 const queue=new MixerControlQueue({persist:async(target,control,value,scope,setAt)=>{sent.push([value,setAt]);}}),before=Date.now();await queue.set({kind:'lane',id:'l'},'gain',.5,{before:1});assert.equal(sent[0][0],.5);assert.ok(sent[0][1]>=before&&sent[0][1]<=Date.now());
 const mixer=Object.assign(Object.create(StudioApiMixer.prototype),{engine:{projectId:'p'},mixRevision:{mix:null},records:[],applyMix:async(changes,options)=>{asked.push(options.setAt);return{changes,undoChanges:[]};},setControl:async(target,control,value,options)=>{asked.push(options.setAt);}});
 const change=(id,control='gain')=>({target:{kind:'lane',id},control,value:.5,before:1});await mixer.applyChanges([change('a'),change('b')],{setAt:7}).catch(()=>{});assert.equal(asked[0],7);
 const again=(startedAt,explained)=>StudioApiMixer.prototype.sendAgain.call({},{intent:{},startedAt},0,{revision:3,explained});assert.equal(again(Date.now()-HAND_VALUE_MS-1000,false),false,'somebody else set a newer one meanwhile');assert.equal(again(Date.now(),false),true);
 const api=readFileSync(new URL(`../${encodeURIComponent(view)}/studio-api-mixer.js`,import.meta.url),'utf8');assert.ok(api.includes("this.sendAgain({startedAt:setAt,intent:expected===null?{}:{expected}},attempt,resolution)"));assert.ok(api.includes("operation={kind:'write',startedAt:setAt,"));
 for(const part of ['restMixer.setControl(target,control,value,{setAt})','restMixer.applyChanges(changes,{setAt})','const setAt=Date.now(),rows=currentMixerModel().rows'])assert.ok(text.includes(part),part);
});
for(const view of views)test(`${view}: Undo brings a removed or replaced effect back with the mix of its slot`,async()=>{
 const {MixerToolsController,chainTransform}=await load(view,'mixer-tools.js'),mixes=[],calls=[];
 const controller=()=>({catalogLoaded:true,plugins:[],async loadPluginNow(type,args){this.pluginMutation={result:{instanceId:'new'},before:[]};this.plugins=[{instance_id:'new',type_id:type,index:args.position,bypassed:args.bypassed,mix:1}];},async bypassNow(){},async slotMixNow(plugin,mix){mixes.push([plugin.instance_id,mix]);}});
 assert.equal(await MixerToolsController.addAt(controller(),'native-eq',1,false,null,.35),'new');await MixerToolsController.addAt(controller(),'native-eq',1,false,null,1);await MixerToolsController.addAt(controller(),'native-eq',1,false);assert.deepEqual(mixes,[['new',.35]]);
 assert.equal(chainTransform([],{op:'insert',id:'eq',type:'native-eq',name:'EQ',index:0,mix:.35})[0].mix,.35);
 for(const [kind,name] of [['lane','set_plugin_mix'],['bus','execute_pro_action']]){
  const rest=Object.assign(Object.create(MixerToolsController.prototype),{target:{kind,id:'x'},trusted:true,plugins:[{instance_id:'eq',index:2,mix:1}],context:()=>({}),ensurePlugin:async plugin=>plugin,pluginOperation:async(op,prepare)=>{calls.push([op,await prepare()]);}});Object.defineProperty(rest,'isRestMode',{value:true});
  await rest.slotMixNow(rest.plugins[0],.35);const [op,request]=calls.at(-1),args=request.args.arguments??request.args;assert.equal(op,'mix');assert.equal(request.name,name);assert.equal(args.mix,.35);assert.equal(args.plugin_index,2);assert.equal(rest.plugins[0].mix,.35);await assert.rejects(rest.slotMixNow(rest.plugins[0],2));
 }
 const adapter=readFileSync(new URL(`../${encodeURIComponent(view)}/studio-api-adapter.js`,import.meta.url),'utf8');for(const part of ["set_plugin_mix:'setLanePluginMix'","set_bus_plugin_mix:'setBusPluginMix'"])assert.ok(adapter.includes(part));
 const tools=readFileSync(new URL(`../${encodeURIComponent(view)}/mixer-tools.js`,import.meta.url),'utf8');assert.ok(tools.includes('restore?.bypassed??bypassed,restore,mix)'));assert.ok(tools.includes('restoreOld,oldMix)'));assert.ok(tools.includes('restoreNew,newMix)'));
});
for(const view of views.filter(view=>!['Vegetable Studio','Disabelton'].includes(view)))test(`${view}: a MIDI take never lands in another project, nor on another track`,async()=>{
 const run=async meanwhile=>{
  const engine={projectId:'p',stop:async()=>{},positionAt:()=>({beat:4})},project={cloud:{timelineLaneIds:['a','l']},patterns:[],clips:[],channels:[{id:'i'}]},made=[],failed=[],play={classList:{remove(){}}};
  const names={engine,project,$:()=>play,paintRecordingButton(){},takeBeat:()=>4,recordingRegion:{saving(){}},instrumentPanel:null,musicalTypingAudition:{},clientLog(){},toast(){},workspaceBusy:()=>meanwhile.busy?.()??false,regionCreatePending:false,createPatternRegionAt:async(row,start,kind,options)=>{made.push(row);assert.deepEqual([options.notes.length,options.bars,options.channel.id],[1,1,'i'],'the notes, their length and the instrument come with the region: one save, one Undo step');return null;},pianoLaneInstrument:()=>({id:'i'}),takeToRegionNotes:()=>[{}],takeLengthBeats:()=>4,regionStartAt:at=>at,uid:()=>'n',fail:error=>failed.push(error.message),endRecordingRegion(){}};
  const finish=new Function(...Object.keys(names),"let midiTake={projectId:'p',laneId:'l',row:1,startBeat:0,name:'Keys',channel:{id:'i'},take:{finish:()=>[{}]}};"+cut(source(view),'async function finishMidiRecording(','\n}\n')+'\n}\nreturn finishMidiRecording;')(...Object.values(names));
  meanwhile.now?.(engine,project);const done=finish();meanwhile.then?.(engine,project);assert.equal(await done,false);return{made,failed};
 };
 let busy=true;const other=await run({busy:()=>busy,then:engine=>setTimeout(()=>{engine.projectId='q';busy=false;},20)});assert.deepEqual(other.made,[]);assert.match(other.failed[0],/Another project was opened/);
 const moved=await run({now:(engine,project)=>{project.cloud.timelineLaneIds=['l','a'];}});assert.deepEqual(moved.made,[0],'the track moved up');
 const gone=await run({now:(engine,project)=>{project.cloud.timelineLaneIds=['a'];}});assert.deepEqual(gone.made,[]);assert.match(gone.failed[0],/no longer there/);
});
for(const view of views)test(`${view}: a value saved before the engine's mix is known reaches the running engine too, also while it is still loading`,async()=>{
 const {StudioApiMixer}=await load(view,'studio-api-mixer.js'),run=async(control,value,{refusals=0,during=null}={})=>{
  const calls=[],shown=[],saved={gain:'volume',mute:'muted',solo:'soloed'}[control],engine={projectId:'p',ready:true,loadVersion:1,session:{projectId:'p',trackId:'t',contextVersion:1},project:{id:'p',cloud:{projectId:'p',trackId:'t',rawState:{studioApi:true},rawProject:{id:'p',lanes:[{id:'l'}]}}},flush:async()=>{}};
  const client={call:async(operationId,{body})=>{calls.push([operationId,body.gain??body.muted??body.soloed??body.solo??body.volume]);if(operationId==='updateLane')return{status:200,data:{ok:true,projectId:'p',laneId:'l',lane:{id:'l',[saved]:body[saved]}}};if(refusals-->0)throw Object.assign(new Error('not loaded'),{status:409,code:'target_not_loaded'});return{status:200,data:{ok:true,projectId:'p',laneId:'l'}};}};
  const mixer=new StudioApiMixer({engine,client,persistLaneMix:true,savedLaneMix:true,idFactory:()=>'key-1234567890'}),tell=mixer.tellEngine.bind(mixer),told=[];mixer.readSaved=async()=>({savedValue:control==='gain'?.8:!value,etag:null});
  mixer.tellEngine=(...args)=>{const done=tell(...args,{waits:[1,1,1],pause:async()=>{shown.push(mixer.untold({kind:'lane',id:'l'},control)?.value);await during?.(mixer);}});told.push(done);return done;};
  const result=await mixer.setControl({kind:'lane',id:'l'},control,value),reached=await told[0];await Promise.all(told);return{calls,shown,reached,status:result.receipt.status,left:mixer.telling.size};
 };
 const gain=await run('gain',.08);assert.deepEqual(gain.calls,[['updateLane',.08],['setLaneGain',.08]],'the last thing the engine hears is the saved value');assert.equal(gain.status,'confirmed');assert.equal(gain.left,0);
 for(const [control,operation] of [['mute','setLaneMute'],['solo','setLaneSolo']])assert.deepEqual((await run(control,true)).calls.map(call=>call[0]),['updateLane',operation]);
 const loading=await run('mute',true,{refusals:2});assert.equal(loading.calls.filter(call=>call[0]==='setLaneMute').length,3);assert.equal(loading.reached,true);assert.deepEqual(loading.shown,[true,true],'the saved value shows meanwhile');
 const off=await run('gain',.08,{refusals:99});assert.equal(off.status,'confirmed','no engine runs: it starts from the saved value');assert.equal(off.reached,false);assert.equal(off.calls.length,5);assert.equal(off.left,0);
 let again=false;const newer=await run('gain',.08,{refusals:1,during:async mixer=>{if(again)return;again=true;await mixer.setControl({kind:'lane',id:'l'},'gain',.5);}});assert.equal(newer.calls.at(-1)[1],.5,'an older value never follows a newer one');assert.equal(newer.reached,false);
});
for(const view of views)test(`${view}: a mixer click is not lost when the project moves on while it is being saved`,async()=>{
 const {StudioApiMixer}=await load(view,'studio-api-mixer.js'),run=async({refusals,options={},theirs=null})=>{
  const tags=[],engine={projectId:'p',ready:true,loadVersion:1,session:{projectId:'p',trackId:'t',contextVersion:1},project:{id:'p',cloud:{projectId:'p',trackId:'t',rawState:{studioApi:true},rawProject:{id:'p',lanes:[{id:'l'}]}}},flush:async()=>{}};let reads=0;
  const client={call:async(operationId,{body},{ifMatch}={})=>{if(operationId!=='updateLane')return{status:200,data:{ok:true,projectId:'p',laneId:'l'}};tags.push(ifMatch);if(tags.length<=refusals)throw Object.assign(new Error('moved on'),{status:412,code:'timeline_revision_conflict'});return{status:200,data:{ok:true,projectId:'p',laneId:'l',lane:{id:'l',muted:body.muted}}};}};
  const mixer=new StudioApiMixer({engine,client,persistLaneMix:true,savedLaneMix:true,idFactory:()=>'key-1234567890'});mixer.readSaved=async()=>({savedValue:reads++&&theirs!==null?theirs:false,etag:'"rev-'+reads+'"'});
  return mixer.setControl({kind:'lane',id:'l'},'mute',true,options).then(result=>({tags,status:result.receipt.status}),error=>({tags,error}));
 };
 const clicked=await run({refusals:2});assert.deepEqual(clicked.tags,['"rev-1"','"rev-2"','"rev-3"'],'each time on a fresh read');assert.equal(clicked.status,'confirmed');
 const undone=await run({refusals:1,options:{expected:false},theirs:true});assert.equal(undone.tags.length,1,'Undo does not go over what somebody else changed');assert.equal(undone.error.status,412);
});
