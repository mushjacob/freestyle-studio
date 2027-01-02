/** Freestyle sets the tempo of a new project by its first take: with the take, before or after its Undo step, and the pattern clips follow seconds
 * later. None of that is a change by somebody else: the take stays undoable, and so does what was done before it. */
import test from 'node:test';import assert from 'node:assert/strict';
const views=['Vegetable Studio','Trashlab','Disabelton','Illogic Amateur','Illogic Amateur Classic','Street Band'],kits=new Map();
for(const view of views){
 const from=name=>import(new URL(`../${encodeURIComponent(view)}/${name}`,import.meta.url));
 const parts=await Promise.all(['new-tempo.js',['Vegetable Studio','Disabelton'].includes(view)?'recording-take-history.js':'cloud-recording-persistence.js','cloud-pattern-history.js','cloud-audio-import-history.js','cloud-session.js','playlist-clone.js','cloud-placement-history.js','cloud-audio-history.js'].map(from));kits.set(view,Object.assign({},...parts));
}
const timeMap=bpm=>({fingerprint:'f'+bpm,implicit:true,isConstantTempo:true,meter:[{bar:1,denominator:4,numerator:4,tick:0,ticks_per_bar:384}],meterChanges:1,patternMeters:0,ppq:96,revision:0,tempo:[{bpm,curve:'constant',tick:0}],tempoSegments:1});
const lane=(id,kind='audio')=>({id,name:id,kind,...kind==='audio'?{trackType:'vocal'}:{}}),clip=(id,extra={})=>({id,laneId:'vocal',name:id,startMs:2000,durationSec:7,sourceDurationSec:7,audioOffsetSec:0,audioSourceId:null,...extra});
const placement=(id,extra={})=>({id,patternId:'beat',laneId:'drums',laneName:'drums',name:'Pattern 1',busId:'master',startMs:0,durationMs:2000,loopDurationMs:2000,loopPhaseMs:0,offsetMs:0,repeatCount:1,windowMs:null,muted:false,soloed:false,gain:1,displayOrder:1,notes:[],sourceBusOverrides:{},timingBpm:null,createdAt:'2027-01-01T00:00:00Z',updatedAt:'2027-01-01T00:00:00Z',...extra});
function rig(view){
 const kit=kits.get(view),{RecordingTakeHistory,CloudPatternHistory,AudioImportHistoryController,normalizeCloudProject,projectPlaylistCloneRead}=kit;let n=1;
 const raw={id:'p1',title:'T',bpm:120,bpmSource:'default',key:null,scale:null,timingMap:timeMap(120),lanes:[lane('vocal'),lane('drums','pattern')],clips:[],patterns:[{id:'beat',name:'Pattern 1',bars:1,lengthTicks:384,pattern:{events:[],sources:[]}}],placements:[placement('one'),placement('two',{startMs:4000,displayOrder:2})],counts:{},timelineRevision:'1',_studioApi:{projectId:'p1',etag:'"1"'}};
 const engine={projectId:'p1',ready:true,loadVersion:1,session:{projectId:'p1',trackId:'vocal',contextVersion:1,rawState:{studioApi:true},addEventListener(){}},flush:async()=>{}},history=new CloudPatternHistory({engine});engine.patternHistory=history;
 const show=(project,rawProject)=>{engine.session.rawProject=rawProject;engine.project=engine.session.project=project;history.observe(project);},saved=()=>{raw.counts={clips:raw.clips.length,lanes:raw.lanes.length,patterns:1,placements:raw.placements.length};raw._studioApi.etag=`"${++n}"`;return structuredClone(raw);};
 // The project as the view reads it every few seconds, and the read of the take's own step.
 const refresh=()=>{const now=saved();show(normalizeCloudProject(structuredClone(now),{studioApi:true},{projectId:'p1',trackId:'vocal'}),now);};refresh();
 const scope={projectId:'p1',trackId:'vocal',loadVersion:1,contextVersion:1},readAs=options=>async()=>{const next=projectPlaylistCloneRead(engine,saved(),scope,options);engine.session.rawState=next.rawState;show(next.project,next.rawProject);};
 const call=async(name,args)=>{const op=args.ops[0];if(op.op==='remove'){call.gone=raw.clips.find(row=>row.id===op.id);raw.clips=raw.clips.filter(row=>row!==call.gone);return{ok:true,project_id:'p1',applied:true,applied_ops:1,undo:{inverse_ops:[{op:'restore',id:op.id,...op.expected}]}};}raw.clips.push(call.gone);return{ok:true,project_id:'p1',applied:true,applied_ops:1,undo:{inverse_ops:[{op:'remove',id:op.id}]}};};
 const take=async(options={newTempo:true})=>{const own=new RecordingTakeHistory({history:()=>history,getProject:()=>engine.project,createController:async()=>new AudioImportHistoryController({before:engine.project,getProject:()=>engine.project,getScope:()=>scope,read:readAs(options),call})});await own.prepare();assert.equal(own.beginNow(),true);return own;};
 const tempo=(bpm=118)=>Object.assign(raw,{bpm,bpmSource:'set',key:'C',scale:'major',timingMap:timeMap(bpm)}),follow=(bpm=118,keys=['startMs','durationMs','loopDurationMs'])=>{raw.placements=raw.placements.map(row=>({...row,...Object.fromEntries(keys.map(key=>[key,Math.round(row[key]*120/bpm)])),timingBpm:bpm,updatedAt:'2027-01-01T00:00:09Z'}));};
 const finish=()=>{raw.clips=raw.clips.map(row=>({...row,audioSourceId:'src',durationSec:7.0004,sourceDurationSec:7.0004}));};
 const back=async()=>{await history.applyAudioImport('undo',history.entries[history.index-1],history.capture());assert.deepEqual(raw.clips,[]);assert.equal(history.blocked,null);await history.applyAudioImport('redo',history.entries[history.index],history.capture());assert.equal(raw.clips.length,1);assert.equal(history.blocked,null);};
 return{kit,raw,engine,history,refresh,take,gone:change=>change(call.gone),tempo,follow,finish,back,step:label=>history.recordExternalStep({kind:'mixer',label,undo:async()=>{},redo:async()=>{}})};
}
for(const view of views){
 test(`${view}: the tempo comes with the take: it has its step, and Undo and Redo work after the pattern clips followed`,async()=>{
  const r=rig(view);r.step('fader');const own=await r.take();r.raw.clips.push(clip('take'));r.tempo();assert.deepEqual(await own.commit('take'),{undoable:true});assert.equal(r.engine.project.bpm,118);assert.equal(r.history.index,2);
  r.follow();r.refresh();assert.equal(r.history.blocked,null);await r.back();
  const t=rig(view),late=await t.take();t.raw.clips.push(clip('take'));t.tempo();assert.equal((await late.commit('take')).undoable,true);t.follow();t.finish();await t.back();
 });
 test(`${view}: the tempo comes after the step of the take, alone or with everything else`,async()=>{
  for(const order of[['tempo','follow','finish'],['finish','tempo','follow'],['tempo+finish','follow'],['tempo+follow+finish']]){
   const r=rig(view);r.step('fader');const own=await r.take();r.raw.clips.push(clip('take'));assert.equal((await own.commit('take')).undoable,true);assert.equal(r.engine.project.bpm,120);
   for(const moment of order){for(const part of moment.split('+'))r[part]();r.refresh();assert.equal(r.history.blocked,null,order+' at '+moment);}assert.equal(r.history.entries.length,2);await r.back();
  }
 });
 test(`${view}: a take that Freestyle saves slowly brings the tempo with it`,async()=>{
  const r=rig(view);r.step('fader');const own=await r.take();assert.equal(own.release(),true);r.raw.clips.push(clip('take'));r.tempo();r.refresh();assert.equal(r.history.blocked,null);r.follow();r.refresh();assert.equal(r.history.blocked,null);
  assert.equal((await own.commit('take')).undoable,true);assert.equal(r.history.index,2);await r.back();
 });
 test(`${view}: what anybody else changes still counts`,async()=>{
  const done=async()=>{const r=rig(view);r.step('fader');const own=await r.take();r.raw.clips.push(clip('take'));await own.commit('take');return r;};
  const moved=await done();moved.tempo();moved.follow();moved.raw.placements[1].startMs+=500;moved.refresh();assert.ok(moved.history.blocked,'a pattern clip was moved too');
  const named=await done();named.tempo();named.raw.placements[0].name='Other';named.refresh();assert.ok(named.history.blocked,'renamed');
  const again=await done();again.tempo();again.refresh();assert.equal(again.history.blocked,null);again.tempo(90);again.refresh();assert.ok(again.history.blocked,'a tempo somebody set afterwards');
  const empty=rig(view);empty.step('fader');empty.tempo(90);empty.refresh();assert.ok(empty.history.blocked,'without any audio it is somebody\'s choice');
 });
 test(`${view}: a clip with notes: their times follow the tempo in the same answer and are no edit`,async()=>{
  const r=rig(view),hit=bpm=>[{startMs:Math.round(1000*120/bpm),durationMs:Math.round(125*120/bpm),pitch:36}];r.raw.placements=r.raw.placements.map(row=>({...row,notes:hit(120)}));r.refresh();r.step('fader');
  const own=await r.take();r.raw.clips.push(clip('take'));r.tempo();assert.equal((await own.commit('take')).undoable,true);r.follow();r.raw.placements=r.raw.placements.map(row=>({...row,notes:hit(118)}));r.refresh();assert.equal(r.history.blocked,null);await r.back();
 });
 test(`${view}: stretching the whole song to a new tempo is an edit`,async()=>{
  const r=rig(view);r.step('fader');const own=await r.take();r.raw.clips.push(clip('take'));await own.commit('take');
  r.tempo(100);r.follow(100);r.raw.clips=r.raw.clips.map(row=>({...row,startMs:2400,durationSec:8.4,sourceDurationSec:8.4,audioSourceId:'stretched'}));r.refresh();assert.ok(r.history.blocked);
  const t=rig(view);t.step('fader');const second=await t.take();t.raw.clips.push(clip('take'));t.tempo();await second.commit('take');t.refresh();t.tempo(100);t.follow(100);t.refresh();assert.ok(t.history.blocked,'after the tempo was set, a new one is a choice');
 });
 test(`${view}: a move keeps the strict rule, and a tempo that is not saved yet is not overwritten`,async()=>{
  const strict=rig(view),own=await strict.take(undefined);own.controller.read=async()=>strict.kit.projectPlaylistCloneRead(strict.engine,structuredClone(strict.raw),{projectId:'p1',trackId:'vocal'});strict.raw.clips.push(clip('take'));strict.tempo();assert.match((await own.commit('take')).reason,/tempo changed/);
  const typed=rig(view);typed.engine.project={...typed.engine.project,bpm:130};typed.tempo();assert.throws(()=>typed.kit.projectPlaylistCloneRead(typed.engine,structuredClone(typed.raw),{projectId:'p1',trackId:'vocal'},{newTempo:true}),/tempo changed/);
 });
 test(`${view}: places far into the song come back on the beat, and a small move by somebody else is theirs`,()=>{
  const {tempoFactor,retimedRows,carryRetimed}=kits.get(view),at=(startMs,extra={})=>placement('far',{startMs,...extra}),followed=(row,bpm,was=120)=>({...row,...Object.fromEntries(['startMs','durationMs','loopDurationMs'].map(key=>[key,Math.round(row[key]*was/bpm)])),timingBpm:bpm});
  for(const [ms,expected]of[[60000,77419],[120000,154839]]){const now=at(4000),rows=retimedRows([now],[followed(now,93)],93,120),older={kind:'placement',row:at(ms)};carryRetimed(older,rows);assert.equal(older.row.startMs,expected,'an older place at '+ms+' ms');}
  for(const bpm of[93,118,140.5]){const row=at(120000),now=followed(row,bpm);assert.equal(tempoFactor(row,now,bpm,120),120/bpm);for(const ms of[2,20,40,60,-20])assert.equal(tempoFactor(row,{...now,startMs:now.startMs+ms},bpm,120),null,ms+' ms at '+bpm);}
  const first=at(0);assert.equal(tempoFactor(first,{...first,durationMs:4000,loopDurationMs:4000,timingBpm:120},120,120),null,'made twice as long, the tempo is the same');assert.equal(tempoFactor(first,{...first,durationMs:4000,loopDurationMs:4000,timingBpm:118},118,120),null);
  assert.equal(tempoFactor(first,{...first,timingBpm:118},118),1,'the tempo it was made at is not known: only its note of the tempo may be new');assert.equal(tempoFactor(first,followed(first,118),118),null);
  const again=followed(first,118);assert.equal(tempoFactor(again,followed(again,90,118),90,120),118/90,'a clip says itself which tempo it was for');
 });
 test(`${view}: both roundings are allowed for at every place of a fine grid, also when the new tempo is slower`,async()=>{
  const {tempoFactor}=kits.get(view),step=62.5,half={up:value=>Math.floor(value+.5),down:value=>Math.ceil(value-.5)};
  for(const bpm of[70,93,118,180])for(const [name,whole]of Object.entries(half))for(let i=0;i<=1024;i++){
   const row=placement('fine',{startMs:whole(i*step)}),now={...row,startMs:whole(i*step*120/bpm),durationMs:whole(2000*120/bpm),loopDurationMs:whole(2000*120/bpm),timingBpm:bpm};
   if(tempoFactor(row,now,bpm,120)!==120/bpm)assert.fail(`${row.startMs} to ${now.startMs} ms at ${bpm}, rounded ${name}`);
   for(const ms of[20,-20,3,-3])if(now.startMs+ms!==row.startMs/* the start that stays in time */&&tempoFactor(row,{...now,startMs:now.startMs+ms},bpm,120)!==null)assert.fail(`moved by ${ms} ms at ${i}, ${bpm}`);
  }
  // A clip on the second sixteenth: 187.5 ms at 120, saved as 188; 321.43 ms at 70, saved as 321 and not as 322.
  const song=async(bpm,start,order,foreign=0)=>{const r=rig(view);Object.assign(r.raw.placements[1],{startMs:188});r.refresh();r.step('fader');const own=await r.take();r.raw.clips.push(clip('take'));await own.commit('take');for(const part of order){if(part==='tempo')r.tempo(bpm);else{r.follow(bpm);r.raw.placements[1].startMs=start+foreign;}if(order.apart)r.refresh();}r.refresh();return r;};
  for(const [bpm,start]of[[70,321],[93,242]])for(const order of[['tempo','follow'],Object.assign(['tempo','follow'],{apart:true})]){
   const r=await song(bpm,start,order);assert.equal(r.history.blocked,null,`${bpm}, ${order.apart?'one after the other':'together'}`);await r.back();
   for(const ms of[20,-20])assert.ok((await song(bpm,start,order,ms)).history.blocked,`moved by ${ms} ms at ${bpm}`);
  }
 });
 test(`${view}: a pattern clip that somebody else makes longer is an edit when the tempo did not change`,async()=>{
  const r=rig(view);r.step('fader');const own=await r.take();r.raw.clips.push(clip('take'));await own.commit('take');Object.assign(r.raw.placements[0],{durationMs:4000,loopDurationMs:4000,timingBpm:120});r.refresh();assert.ok(r.history.blocked);
  const t=rig(view);t.step('fader');const second=await t.take();t.raw.clips.push(clip('take'));await second.commit('take');for(const row of t.raw.placements)row.timingBpm=120;t.raw.bpmSource='set';t.refresh();assert.equal(t.history.blocked,null,'only the note of the tempo is new');
 });
 test(`${view}: a pattern clip further into the song keeps its start in time, only its lengths follow`,async()=>{
  const lengths=['durationMs','loopDurationMs'];
  for(const order of[['tempo','follow'],['tempo+follow'],['tempo+follow+finish']]){
   const r=rig(view);r.raw.placements[1].startMs=5000;r.refresh();r.step('fader');const own=await r.take();r.raw.clips.push(clip('take'));await own.commit('take');
   for(const moment of order){for(const part of moment.split('+'))part==='follow'?r.follow(118,lengths):r[part]();r.refresh();assert.equal(r.history.blocked,null,order+' at '+moment);}
   assert.deepEqual(r.raw.placements.map(row=>[row.startMs,row.durationMs]),[[0,2034],[5000,2034]]);await r.back();assert.equal(r.history.entries.length,2);
   r.raw.placements[1].startMs+=20;r.refresh();assert.ok(r.history.blocked,'moved by somebody else');
  }
  const {carryRetimed,retimedRows}=kits.get(view),was=[placement('one'),placement('two',{startMs:5000})],now=was.map(row=>({...row,durationMs:2034,loopDurationMs:2034,timingBpm:118})),older=()=>placement('two',{startMs:7000,durationMs:4000});
  const stayed=older();carryRetimed({row:stayed},retimedRows(was,now,118,120));assert.deepEqual([stayed.startMs,stayed.durationMs],[7000,4068],'an older start stays in time as well');
  now[1].startMs=5085;const moved=older();carryRetimed({row:moved},retimedRows(was,now,118,120));assert.deepEqual([moved.startMs,moved.durationMs],[7119,4068],'where starts follow, an older one does too');
 });
 test(`${view}: a clip step from before the take carries what was completed in the read of the take's own step`,async()=>{
  const {placementHistorySide,placementHistoryEqual}=kits.get(view),stays=['durationMs','loopDurationMs'];
  for(const [bpm,inside]of[[120,true],[118,true],[118,false]]){
   const r=rig(view);r.raw.placements[1].startMs=5000;r.refresh();const entry={kind:'placement',placementId:'two',operation:'create',before:null,after:placementHistorySide(r.engine.project,'two')};r.history.entries.push(entry);r.history.index=1;
   const follow=()=>{r.tempo(bpm);r.follow(bpm,stays);},own=await r.take();r.raw.clips.push(clip('take'));if(inside)follow();assert.equal((await own.commit('take')).undoable,true);if(!inside){follow();r.refresh();}
   assert.equal(r.history.blocked,null);assert.equal(placementHistoryEqual(placementHistorySide(r.engine.project,'two'),entry.after),true,bpm+' BPM, '+(inside?'in the same read':'later'));await r.back();assert.equal(placementHistoryEqual(placementHistorySide(r.engine.project,'two'),entry.after),true);
  }
 });
 test(`${view}: a take that was taken back before it was completed comes back completed: its other steps carry that`,async()=>{
  const {audioHistorySide,audioSideSaved}=kits.get(view),r=rig(view),own=await r.take();r.raw.clips.push(clip('take'));assert.equal((await own.commit('take')).undoable,true);
  const entry={kind:'audio',clipId:'take',laneId:'vocal',before:audioHistorySide(r.engine.project,'take'),after:{...audioHistorySide(r.engine.project,'take'),geometry:{start_ms:4000,duration_sec:7,audio_offset_sec:0}}};r.history.entries.push(entry);
  await r.history.applyAudioImport('undo',r.history.entries[0],r.history.capture());assert.deepEqual(r.raw.clips,[]);r.gone(row=>Object.assign(row,{audioSourceId:'src',durationSec:7.0004,sourceDurationSec:7.0004}));
  await r.history.applyAudioImport('redo',r.history.entries[0],r.history.capture());assert.equal(r.history.blocked,null);
  for(const side of[entry.before,entry.after])assert.deepEqual([side.metadata.audioSourceId,side.metadata.sourceDurationSec,side.geometry.duration_sec],['src',7.0004,7.0004]);assert.equal(audioSideSaved(audioHistorySide(r.engine.project,'take'),entry.before),true);assert.equal(entry.after.geometry.start_ms,4000);
 });
 test(`${view}: the pattern clips follow one after another, with a read in between`,async()=>{
  const follow=(r,at,from,bpm)=>{r.raw.placements=r.raw.placements.map((row,index)=>index===at?{...row,durationMs:Math.round(row.durationMs*from/bpm),loopDurationMs:Math.round(row.loopDurationMs*from/bpm),timingBpm:bpm}:row);};
  for(const order of[[0,1],[1,0]]){
   const r=rig(view);r.raw.placements[1].startMs=5000;r.refresh();r.step('fader');const own=await r.take();r.raw.clips.push(clip('take'));await own.commit('take');r.tempo(118);r.refresh();
   for(const at of order){follow(r,at,120,118);r.refresh();assert.equal(r.history.blocked,null,'clip '+at);}
   // Then a tempo typed by hand: Freestyle forgets the tempo of the clips until they have followed it.
   const typed=rig(view);typed.raw.bpmSource='set';typed.raw.placements[1].startMs=5000;typed.refresh();typed.step('fader');
   for(const [from,bpm]of[[120,97],[97,140]]){typed.tempo(bpm);typed.raw.placements=typed.raw.placements.map(row=>({...row,timingBpm:null}));const now=structuredClone(typed.raw);typed.engine.project=typed.engine.session.project=kits.get(view).normalizeCloudProject(now,{studioApi:true},{projectId:'p1',trackId:'vocal'});typed.engine.session.rawProject=now;assert.equal(typed.step('tempo '+bpm),true);
    for(const at of order){follow(typed,at,from,bpm);typed.refresh();assert.equal(typed.history.blocked,null,from+' to '+bpm+', clip '+at);}}
  }
 });
 test(`${view}: a second tempo before the clips have followed the first, or before the view has seen it`,()=>{
  const {placementHistorySide,placementHistoryEqual,normalizeCloudProject}=kits.get(view);
  const follow=(r,from,bpm,stamp=bpm)=>{r.raw.placements=r.raw.placements.map(row=>({...row,durationMs:Math.round(row.durationMs*from/bpm),loopDurationMs:Math.round(row.loopDurationMs*from/bpm),timingBpm:stamp}));};
  const typed=(r,bpm)=>{r.tempo(bpm);r.raw.placements=r.raw.placements.map(row=>({...row,timingBpm:null}));const now=structuredClone(r.raw);r.engine.project=r.engine.session.project=normalizeCloudProject(now,{studioApi:true},{projectId:'p1',trackId:'vocal'});r.engine.session.rawProject=now;assert.equal(r.step('tempo '+bpm),true);};
  for(const seen of['both at the end','the first with the second','nothing of the first','each at once']){
   const r=rig(view);r.raw.bpmSource='set';r.raw.placements[1].startMs=5000;r.refresh();const entry={kind:'placement',placementId:'two',operation:'create',before:null,after:placementHistorySide(r.engine.project,'two')};r.history.entries.push(entry);r.history.index=1;
   const check=when=>{assert.equal(r.history.blocked,null,seen+', '+when);assert.equal(placementHistoryEqual(placementHistorySide(r.engine.project,'two'),entry.after),true,seen+', '+when);};
   typed(r,97);check('after the first');if(seen==='each at once'){follow(r,120,97);r.refresh();check('the first followed');}if(seen==='the first with the second')follow(r,120,97);
   typed(r,140);check('after the second');if(seen==='both at the end'){follow(r,120,97,null);r.refresh();check('late');}
   follow(r,seen==='nothing of the first'?120:97,140);r.refresh();check('at the end');assert.equal(r.history.index,3);assert.equal(r.history.placedAt,null);
   typed(r,97);check('back');follow(r,140,97);r.refresh();check('back and followed');r.raw.placements[1].durationMs+=30;r.refresh();assert.ok(r.history.blocked,'somebody made it longer');
  }
 });
 test(`${view}: a tempo changed as a step of its own: the pattern clips follow it later, and the list stays usable`,()=>{
  const r=rig(view);r.raw.bpmSource='set';r.raw.placements[1].startMs=5000;r.refresh();r.step('fader');
  for(const [from,bpm]of[[120,97],[97,140]]){r.tempo(bpm);const now=structuredClone(r.raw);r.engine.project=r.engine.session.project=kits.get(view).normalizeCloudProject(now,{studioApi:true},{projectId:'p1',trackId:'vocal'});r.engine.session.rawProject=now;assert.equal(r.step('tempo '+bpm),true);
   r.raw.placements=r.raw.placements.map(row=>({...row,durationMs:Math.round(row.durationMs*from/bpm),loopDurationMs:Math.round(row.loopDurationMs*from/bpm),timingBpm:bpm}));r.refresh();assert.equal(r.history.blocked,null,from+' to '+bpm);}
  assert.equal(r.history.index,3);r.raw.placements[0].durationMs+=40;r.refresh();assert.ok(r.history.blocked);
 });
 test(`${view}: a step that Freestyle refused because something else was saved at that moment starts over`,async()=>{
  const r=rig(view),scope=r.history.context(),refusal=(more={},status='rejected')=>Object.assign(new Error('changed'),{status:412,patternHistoryReceipt:{scope,kind:'placement',status,completedCount:0},...more});
  const run=async errors=>{let sent=0;r.history.blocked=null;r.history.applyStep=async()=>{assert.equal(r.history.blocked,null);const error=errors[sent++];if(error){r.history.blocked='refused';throw error;}return'done';};const result=await r.history.applyStepAgain('undo').catch(error=>error.message);return[result,sent,r.history.blocked];};
  assert.deepEqual(await run([]),['done',1,null]);assert.deepEqual(await run([refusal()]),['done',2,null]);assert.deepEqual(await run([refusal(),refusal()]),['done',3,null]);assert.deepEqual(await run([refusal(),refusal(),refusal()]),['changed',3,'refused']);
  for(const error of[refusal({operationUncertain:true}),refusal({},'uncertain'),refusal({status:409}),refusal({patternHistoryReceipt:{scope,status:'rejected',completedCount:1}}),refusal({patternHistoryReceipt:{scope:{...scope,projectId:'other'},status:'rejected'}})])assert.deepEqual(await run([error]),['changed',1,'refused']);
 });
 test(`${view}: after a take the project is read again, also when its Undo step failed`,async()=>{
  const {CloudEngine}=await import(new URL(`../${encodeURIComponent(view)}/cloud-engine.js`,import.meta.url)),{RecordingTakeHistory}=kits.get(view);let scope='a',reads=0;
  const engine={interactiveScope:()=>({scope}),scheduleInteractiveRefresh:changed=>{assert.equal(changed,true);reads++;}},again=after=>CloudEngine.prototype.readTakeAgain.call(engine,after),wait=ms=>new Promise(done=>setTimeout(done,ms));
  again([1,8]);await wait(30);assert.equal(reads,2);again([5]);again([5]);await wait(30);assert.equal(reads,3,'a second take starts over');again([5]);scope='b';await wait(30);assert.equal(reads,3,'another project was opened');
  scope='c';for(const running of[{recorder:{state:'recording'}},{recorder:{state:'connecting'}},{recordingContext:{}}]){Object.assign(engine,{recorder:{state:'idle'},recordingContext:null},running);again([2]);await wait(15);assert.equal(reads,3,'the next take runs');}Object.assign(engine,{recorder:{state:'idle'},recordingContext:null});again([2]);await wait(15);assert.equal(reads,4);
  let told=0;const take=new RecordingTakeHistory({history:()=>null,getProject:()=>null,createController:async()=>{throw new Error('no history');},saved:()=>told++});await take.commit('x').catch(()=>{});assert.equal(told,1);
 });
 test(`${view}: a step from before the take carries the new places`,()=>{
  const r=rig(view),{placementHistorySide,placementHistoryEqual,carryRetimed,retimedRows}=r.kit,was=structuredClone(r.raw.placements),now=placementHistorySide(r.engine.project,'two');
  const before=structuredClone(now);for(const part of[before.canonical,before.document,before.write])part.startMs=6000;const entry={kind:'placement',placementId:'two',before,wanted:structuredClone(now)};
  r.tempo();r.follow();r.refresh();const rows=retimedRows(was,r.raw.placements,118,120);assert.equal(rows.size,2);carryRetimed(entry,rows);carryRetimed(entry,rows);
  assert.equal(placementHistoryEqual(entry.wanted,placementHistorySide(r.engine.project,'two')),true);for(const part of[entry.before.canonical,entry.before.document,entry.before.write])assert.equal(part.startMs,6102);
 });
}
