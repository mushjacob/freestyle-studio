/** Undo pressed before an edit is saved belongs to that edit: when Freestyle refuses the edit, the step before it stays. The real
 * functions of every view are run here. */
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {StudioApiMixer} from './studio-api-mixer.js';
const views=['Vegetable Studio','Trashlab','Disabelton','Illogic Amateur','Illogic Amateur Classic','Street Band'],source=view=>readFileSync(new URL(`../${encodeURIComponent(view)}/app.js`,import.meta.url),'utf8');
const cut=(text,start,end)=>{const from=text.indexOf(start);assert.ok(from>=0,start);const to=text.indexOf(end,from);assert.ok(to>0,end);return text.slice(from,to);};
function queue(view,{refuse=[],now={project:1},effects={busy:false},reserve=()=>null}={}){
 const text=source(view),plain=cut(text,'let historyQueue=Promise.resolve()','\nconst slowTakes=')+cut(text,'function queueHistoryStep(direction){','\n// A Mixer gesture, pattern slice');
 const log=[],waiting=[...refuse],held={any:false,clock:0,last:0,undone(){},undo(){if(!waiting.length)return null;const refused=waiting.shift();const end=()=>{};end.refused=()=>refused;return end;}};
 const names={HISTORY_QUEUE_LIMIT:32,tempoTurn:{waiting:false,before:()=>false},tempoSaving:()=>false,mixerGestures:{busy:false,busyBefore:()=>false},rackEditsQueued:[],engine:{held,flush:async()=>{log.push('flush');await now.saving;},patternHistory:{reserved:[]}},clientLog(){},paintHistoryFeedback(){},effectEdits:{hideLast:()=>false,...effects},knobTurns:{hideLast:()=>false,redoLast:()=>false,busy:false},mixerSendsController:{busy:false},fileImportScope:()=>now.project,sameFileScope:scope=>scope===JSON.stringify(now.project),reserveHistoryPress:direction=>reserve(direction),historyPastEnd:()=>false,
  historyLine:{done:[]},document:{},$:()=>null,workspaceBusy:()=>false,historyStepWaits:()=>false,waitForMixerSaves:async()=>{},historyRouteOwner:()=>'journal',historyRouteApplied(){},undoStep:async()=>{log.push('undo');},redoStep:async()=>{log.push('redo');},fail(){},slowTakes:{press:()=>false,any:false},tempoAdaptBlocked:()=>false,historyFeedbackBusy:()=>true};
 const press=new Function(...Object.keys(names),'let lastOperationError=null,lastHistoryPress=null;'+plain+'\nreturn queueHistoryStep;')(...Object.values(names));return{press,log,steps:()=>log.filter(item=>item!=='flush')};
}
for(const view of views)test(`${view}: a refused edit takes its Undo with it, and only that one`,async()=>{
 const refused=queue(view,{refuse:[true]});await refused.press('undo');assert.deepEqual(refused.steps(),[]);
 const saved=queue(view,{refuse:[false]});await saved.press('undo');assert.deepEqual(saved.log,['flush','undo'],'saved first, then undone');
 const two=queue(view,{refuse:[true]});await Promise.all([two.press('undo'),two.press('undo')]);assert.deepEqual(two.steps(),['undo'],'the second press is for the step before it');
 const back=queue(view,{refuse:[true]});await Promise.all([back.press('undo'),back.press('redo')]);assert.deepEqual(back.steps(),[],'nothing was undone, so nothing comes back');
 const both=queue(view,{refuse:[true]});await Promise.all(['undo','undo','redo','redo'].map(both.press));assert.deepEqual(both.steps(),['undo','redo']);
 const now={project:1};let saved2;now.saving=new Promise(done=>{saved2=done;});const other=queue(view,{refuse:[false],now}),press=other.press('undo');now.project=2;saved2();await press;assert.deepEqual(other.steps(),[],'another project was opened while the edit was saved');
 const plain=queue(view);await Promise.all(['undo','redo','redo'].map(plain.press));assert.deepEqual(plain.log,['undo','redo','redo']);
});
/** The real queue and reservation over a history of `steps` saved steps; `other`: the steps of an owner with a history of its own. Saving takes one turn of the event loop. */
function presses(view,{steps,other=[]}){
 const text=source(view),log=[],shown=[],history={entries:Array.from({length:steps},(_,at)=>at+1),index:steps,reserved:[],virtualIndex(){return this.reserved.reduce((at,token)=>at+(token.direction==='undo'?-1:1),this.index);},nextEntry(direction){const at=this.virtualIndex();return this.entries[direction==='undo'?at-1:at]??null;},
  reserve(direction){const entry=this.nextEntry(direction);if(!entry)return null;const token={direction,entry,label:'',consumed:false};this.reserved.push(token);shown.push(direction+entry);return token;},rollbackReserved(reason){log.push('rolled back: '+reason);this.reserved=[];}};
 const now={error:null},save=direction=>async()=>{const at=history.index-(direction==='undo'?1:0),entry=history.entries[at];if(!entry){now.fail({code:'history_empty',message:'nothing'});return;}const token=history.reserved[0];if(token)token.consumed=true;await new Promise(done=>setTimeout(done,1));history.reserved.shift();history.index+=direction==='undo'?-1:1;log.push(direction+entry);};
 const names={now,HISTORY_QUEUE_LIMIT:32,tempoTurn:{waiting:false,before:()=>false},tempoSaving:()=>false,mixerGestures:{busy:false,busyBefore:()=>false},rackEditsQueued:[],engine:{held:{any:false,last:0,undone(){},undo:()=>null},flush:async()=>{},patternHistory:history},clientLog(){},paintHistoryFeedback(){},effectEdits:{hideLast:()=>false,busy:false},knobTurns:{hideLast:()=>false,redoLast:()=>false,busy:false},mixerSendsController:{busy:false},fileImportScope:()=>1,sameFileScope:()=>true,historyJournalRoute:()=>true,toast(){},
  historyLine:{done:[...other,...history.entries.map(()=>'journal')],undone:[]},document:{},$:()=>({}),workspaceBusy:()=>false,historyStepWaits:()=>false,waitForMixerSaves:async()=>{},historyRouteOwner:()=>'journal',historyRouteApplied(){},undoStep:save('undo'),redoStep:save('redo'),slowTakes:{press:()=>false,any:false},tempoAdaptBlocked:()=>false,historyFeedbackBusy:()=>true};
 const press=new Function(...Object.keys(names),'let lastOperationError=null;now.fail=error=>{lastOperationError=error;};'+cut(text,'let lastHistoryPress=null;','\n// FL performs every Undo/Redo press.')+cut(text,'let historyQueue=Promise.resolve()','\nconst slowTakes=')+cut(text,'function queueHistoryStep(direction){','\n// A Mixer gesture, pattern slice')+'\nreturn queueHistoryStep;')(...Object.values(names));
 return{log,shown,async all(...list){await Promise.all(list.map(press));return log;}};
}
for(const view of views)test(`${view}: one Undo more than there are steps does nothing, the Redo presses behind it count and show at once`,async()=>{
 const t=presses(view,{steps:2}),all=t.all('undo','undo','undo','redo','redo');assert.deepEqual(t.shown,['undo2','undo1','redo1','redo2'],'before anything is saved');assert.deepEqual(await all,['undo2','undo1','redo1','redo2'],'and nothing is taken back');
 const other=presses(view,{steps:1,other:['audio']}),both=other.all('undo','undo','redo');assert.deepEqual(other.shown,['undo1'],'the second Undo may be for another history: what comes after it is not foretold');assert.deepEqual(await both,['undo1','redo1']);
});
test('a step that is saved late takes its place among the steps of every owner',()=>{
 for(const view of views){
  const text=source(view),names={engine:{projectId:'p',patternHistory:{entries:[],index:0,dropRedo(){}}},clientLog(){},playlistClipboardRecords:[],audioSlices:[],audioClipMutes:{entries:[]}};
  const line=new Function(...Object.keys(names),cut(text,'const historyLine=','/** The owner that holds the step this press applies')+'\nreturn{line:historyLine,seen:historyJournalObserved,step:historyNewStep};')(...Object.values(names)),history=names.engine.patternHistory;
  const add=(entry,at=history.entries.length)=>{history.entries.splice(at,0,entry);history.index++;line.seen();};
  add({n:1});line.step('audio');add({n:2});add({n:'late'},1);assert.deepEqual(line.line.done,['journal','audio','journal','journal'],view);line.seen();assert.equal(line.line.done.length,4);
 }
});
test('a value that was on its way for long does not overwrite what somebody else set meanwhile',()=>{
 const again=(operation,attempt,resolution)=>StudioApiMixer.prototype.sendAgain.call({},operation,attempt,resolution),now=Date.now(),others={revision:3,explained:false},own={revision:3,explained:true};
 assert.equal(again({intent:{},startedAt:now-9000},20,own),true,'turning on moves the mix oneself: no reason to give up');assert.equal(again({intent:{},startedAt:now-9000},60,own),false);assert.equal(again({intent:{expected:1},startedAt:now},1,own),false,'an Undo step is sent again once');
 assert.equal(again({intent:{},startedAt:now},0,others),true,'just set: the newest value');assert.equal(again({intent:{},startedAt:now-60000},0,others),false);assert.equal(again({intent:{},startedAt:now-60000},0,own),true);
 assert.equal(again({intent:{expected:1},startedAt:now},0,others),false);assert.equal(again({intent:{expected:1},startedAt:now},0,own),true);assert.equal(again({intent:{expected:1},startedAt:now},1,own),false);
});
for(const view of views)test(`${view}: undoing an effect change is not broken off by something else that is being saved, and shows at once`,async()=>{
 const text=source(view),now={busy:false},engine={ready:true,loading:false,loadVersion:1,projectId:'p',session:{projectId:'p',trackId:'t',call:async()=>{now.busy=true;return'answer';}},patternHistory:{}},rack={id:'lane',kind:'lane',key:'lane'};
 const states=new Map(),painted=[],names={engine,project:{id:'p',cloud:{projectId:'p',trackId:'t'}},assertRangeIdle(){if(now.busy)throw new Error('Wait');},mixerChannelTarget:c=>c,rereadMixerFx(){},MixerToolsController:class{},pluginInventory:{},mixRevision:null,hostFetch:async()=>{now.busy=true;return'fetched';},mixerRoutingDialog:{},fail(){},
  currentMixerModel:()=>({rows:[{id:'other',kind:'lane',key:'other'},rack]}),currentMixerRow:()=>rack,activeEditor:()=>'channel-rack',mixerFxKey:row=>row.key,mixerFxStates:states,mixerScope:()=>[],effectEdits:{shown:()=>[{instance_id:'eq',bypassed:true}]},mixerRowChannel:row=>row,renderEffects:()=>painted.push(1),clientLog(){}};
 const make=new Function(...Object.keys(names),cut(text,'function previewMixerChain({','\nfunction mixerFxKey(')+'\n'+cut(text,'function scopedMixerOptions(c,{','\nasync function openSelectedMixerTools(')+'\nreturn{options:scopedMixerOptions,preview:previewMixerChain};')(...Object.values(names));
 now.busy=true;const step=make.options({id:'lane'},{historyStep:true});assert.equal(await step.call('bypass_plugin',{}),'answer');step.assertScope();assert.equal(await step.fetch('x'),'fetched');
 assert.throws(()=>make.options({id:'lane'}),/Wait/,'a dialog still waits its turn');
 engine.projectId='q';await assert.rejects(step.call('bypass_plugin',{}),{name:'AbortError'},'never into another project');engine.projectId='p';
 const back=make.preview({laneId:'lane',transform:rows=>rows.map(row=>({...row,bypassed:false}))});assert.equal(typeof back,'function','shown while another window has the focus');assert.equal(states.get('lane').plugins[0].bypassed,false);assert.equal(painted.length,1);back();assert.equal(states.has('lane'),false);
});
for(const view of views)test(`${view}: an Undo step that joins somebody else’s read of the effects does not fail with it`,async()=>{
 const from=name=>import(new URL(`../${encodeURIComponent(view)}/${name}`,import.meta.url)),[{MixerToolsController},{PluginInventoryCache}]=await Promise.all([from('mixer-tools.js'),from('plugin-inventory-cache.js')]);
 const cache=new PluginInventoryCache(),plugins=[{index:0,instance_id:'eq',type_id:'native-eq',name:'EQ',bypassed:true}],raw={id:'p',lanes:[{id:'lane',pluginChain:[]}]},asked=[];let answer;
 const reader=(turnedAway,wait)=>new MixerToolsController({project:{id:'p',cloud:{projectId:'p',trackId:'t',rawProject:raw,rawState:{studioApi:true}}},channel:{laneId:'lane'},assertScope(){if(turnedAway.now)throw new Error('Wait');},inventory:{cache,scope:()=>({projectId:'p',trackId:'t',loadVersion:1})},
  call:async name=>{asked.push(name);if(wait)await wait;return name==='list_plugins'?{lane_id:'lane',plugins}:raw;}});
 const display={now:false},shown=reader(display,new Promise(done=>{answer=done;})),step=reader({now:false});
 const first=shown.listLanePlugins('lane'),second=step.listLanePlugins('lane');await new Promise(done=>setTimeout(done,5));display.now=true;answer();
 await assert.rejects(first,/Wait/,'the display no longer wants it');assert.deepEqual((await second).plugins,plugins);assert.deepEqual(asked,['list_plugins'],'one read for both');
 const early=reader({now:true}).listLanePlugins('lane'),late=step.listLanePlugins('lane');await assert.rejects(early,/Wait/);assert.deepEqual((await late).plugins,plugins,'turned away before it was sent: read again');
 const refused=Object.assign(new Error('no'),{status:404});let reads=0;const one=cache.read({projectId:'p',laneId:'x'},async()=>{reads++;throw refused;},{fresh:true}),two=cache.read({projectId:'p',laneId:'x'},async()=>{reads++;},{fresh:true});await assert.rejects(one);await assert.rejects(two,{status:404});assert.equal(reads,1,'Freestyle’s own refusal counts for both');
});
for(const view of views)test(`${view}: Redo of a delete does not take a chain that was not read for an empty one`,async()=>{
 const {MixerToolsController,chainTransform}=await import(new URL(`../${encodeURIComponent(view)}/mixer-tools.js`,import.meta.url));
 const raw={id:'p',_studioApi:{etag:'e'},lanes:[{id:'lane',pluginChain:[{pluginKey:'labs',type:'labs'},{pluginKey:'eq',type:'native-eq'}]}]},seen=[],asked=[];
 const make=()=>new MixerToolsController({project:{id:'p',cloud:{projectId:'p',trackId:'t',rawProject:raw,rawState:{studioApi:true}}},channel:{laneId:'lane'},call:async name=>{asked.push(name);return raw;},onChainChanged:detail=>seen.push(detail),historyController:()=>make(),
  fetch:async()=>new Response(JSON.stringify({ok:true,removed:{instanceId:'eq',live:true,saved:true}}),{status:200,headers:{'content-type':'application/json'}})});
 await make().historyRun(controller=>MixerToolsController.removeById(controller,'eq','EQ'),{read:false});assert.deepEqual(seen.map(detail=>detail.plugins),[null]);assert.deepEqual(asked,[]);
 const read=make();read.plugins=[{index:0,instance_id:'labs'},{index:1,instance_id:'eq'}];await MixerToolsController.removeById(read,'eq','EQ');assert.deepEqual([read.liveChainRead,read.plugins.map(plugin=>plugin.instance_id)],['lane',['labs']],'a chain that was read stays known');
 const rows=[{index:0,instance_id:'labs',name:'LABS'}],back=chainTransform(rows,{op:'insert',id:'eq',type:'native-eq',name:'EQ',index:1});assert.deepEqual(chainTransform(back,{op:'remove',id:'eq'}).map(row=>row.instance_id),['labs'],'Redo right after Undo finds the effect that Undo brought back');
});
for(const view of views)test(`${view}: a saved step is not taken back at once while a newer effect change is still being saved`,async()=>{
 const asked=[],reserve=direction=>{asked.push(direction);return null;};
 await queue(view,{reserve,effects:{busy:true,hideLast:()=>({at:3})}}).press('undo');await queue(view,{reserve,effects:{busy:true}}).press('undo');assert.deepEqual(asked,[]);
 await queue(view,{reserve}).press('undo');assert.deepEqual(asked,['undo']);
});
for(const view of views)test(`${view}: the rack is drawn again when only the Playlist was painted for a new project, its knobs are never locked`,()=>{
 const text=source(view),part=cut(text,'let rackDrawnFor=null;','function queueRackControlSync(){'),sync=cut(text,'function queueRackControlSync(){','\nfunction toast(');
 const drawn=[],synced=[],widgets=[{sync:()=>synced.push(1)}],run=new Function('widgets','drawn',`let project={n:1},activeRackCancel=null,rackControlSyncTimer=null;const rackControlWidgets=widgets,setTimeout=run=>{run();return 1;},syncRackSwing=()=>{};${part}
  function renderRack(){rackDrawnFor=project;drawn.push(project.n);}${sync}
  return{change(n){project={n};},hold(on){activeRackCancel=on?()=>{}:null;},sync(){rackControlSyncTimer=null;queueRackControlSync();},renderRack};`)(widgets,drawn);
 run.renderRack();run.sync();assert.deepEqual([drawn.length,synced.length],[1,1],'the same project: only brought up to date');
 run.change(2);run.sync();assert.deepEqual(drawn,[1,2],'a new project: drawn again');
 run.hold(true);run.change(3);const before=synced.length;run.sync();assert.deepEqual([drawn.length,synced.length],[2,before],'something in the rack is held: neither drawn nor locked');
 run.hold(false);run.sync();assert.deepEqual(drawn,[1,2,3]);
 assert.match(text,/engine\.onProjectPreview=.*renderPlaylist\(\);if\(!areas\.includes\('rack'\)\)queueRackControlSync\(\);\};/);
});
for(const view of views)test(`${view}: a channel the rack lists stays selected while its pattern is being saved`,()=>{
 const text=source(view),lists=new Function('rackDisplayRows',cut(text,'function rackLists(id){','function syncRackFocus(){')+'return rackLists;');
 assert.equal(lists(()=>[{id:'r1',channel:null},{id:'r2',channel:{id:'labs'}}])('labs'),true);assert.equal(lists(()=>[{id:'r1',channel:null}])('labs'),false);assert.equal(lists(()=>{throw new Error('not read yet');})('labs'),false);
 assert.match(text,/selectedChannel=sourceIds\.includes\(selectedChannel\)\|\|rackLists\(selectedChannel\)\?selectedChannel:/);
});
for(const view of views)test(`${view}: a rack edit waits for the Undo presses before it, and a press waits for the rack edits before it`,async()=>{
 const text=source(view),queue=cut(text,'function rackHistorySaving(){','function fillRackChannel('),waits=cut(text,'function historyStepWaits(){','\n');
 const order=[],tick=()=>new Promise(resolve=>setTimeout(resolve,5));
 const at=new Function('order',`let historyQueue=Promise.resolve(),historyQueueDepth=0,historyPressCount=0,historyPressNow=0,historyPressesDone=0,rackEditQueue=Promise.resolve(),rackEditQueueDepth=0;
  const engine={patternHistory:{}},mixerGestures={busy:false,busyBefore:()=>false},effectEdits={busyBefore:()=>false},mixerSendsController=effectEdits,knobTurns=effectEdits,toast=text=>order.push('message '+text),historyEditSettled=()=>{},nextHistorySettle=()=>new Promise(()=>{}),sliceBusy=()=>false,tempoTurn={before:()=>false},tempoSaving=()=>false,historyEditInFlight=()=>false,mixerQueue=null,restMixer=null,laneMoveBusy=false,laneCreate=null,laneCreateDialog=null,fileDrop=null,audioImportBusy=false,importEditQueue=[],playlistClonePending=false;
  ${queue}\n${waits}
  const wait=()=>new Promise(resolve=>setTimeout(resolve,5));
  return{edit:name=>queueRackEdit(async()=>{order.push(name);await wait();}),
   undo(name){const press=++historyPressCount;historyQueueDepth++;historyQueue=historyQueue.then(async()=>{historyPressNow=press;const end=Date.now()+400;while(historyStepWaits()&&Date.now()<end)await wait();order.push(name);await wait();}).finally(()=>{historyQueueDepth--;historyPressNow=0;historyPressesDone=press;});return historyQueue;}};`)(order);
 const all=[at.undo('undo 1'),at.edit('fill'),at.undo('undo 2'),at.edit('rotate'),at.undo('undo 3')];await Promise.all(all);await tick();
 assert.deepEqual(order,['undo 1','fill','undo 2','rotate','undo 3']);
 assert.match(text,/token=waiting\|\|(tempoTurn\.waiting\|\|tempoSaving\(\)\|\|)?effectEdits\.busy\|\|(knobTurns\.busy\|\|)?(mixerSendsController\.busy\|\|)?mixerGestures\.busy\|\|rackEditsQueued\.length\?null:/);
});
test('an instrument the engine refuses leaves the Undo list usable and says why',()=>{
 const refused=new Function(cut(source('Vegetable Studio'),'function refusedByEngine(','\nasync function replaceChannelInstrumentNow(')+'\nreturn refusedByEngine;')();
 const no=refused(Object.assign(new Error('Try again in a moment.'),{status:502,engineStatus:403,code:'plugin_auth_required',details:{engineReason:'Sign in to use this instrument.'}}),'Omnisphere');
 assert.equal(no.message,'Omnisphere: Sign in to use this instrument.');assert.equal(no.dispatched,false);
 const lost=Object.assign(new Error('No answer'),{status:502});assert.equal(refused(lost,'Vital'),lost,'without an answer from the engine it stays uncertain');
});
