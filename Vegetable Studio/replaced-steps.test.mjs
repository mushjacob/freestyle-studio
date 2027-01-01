/** A fader moved several times quickly: a move that a newer one replaced is not saved itself, but it is an Undo step of its own, recorded when
 * the newer value is saved. Undo pressed meanwhile waits for it. The real history, held edits, gestures and functions of every view are run here. */
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const views=['Vegetable Studio','Trashlab','Disabelton','Illogic Amateur','Illogic Amateur Classic','Street Band'],kits=new Map();
for(const view of views){
 const from=name=>import(new URL(`../${encodeURIComponent(view)}/${name}`,import.meta.url)),parts=await Promise.all(['cloud-pattern-history.js','cloud-session.js','held-edits.js','mixer-gestures.js','mixer-forecast.js'].map(from));
 kits.set(view,Object.assign({text:readFileSync(new URL(`../${encodeURIComponent(view)}/app.js`,import.meta.url),'utf8')},...parts));
}
const cut=(text,start,end)=>{const from=text.indexOf(start);assert.ok(from>=0,start);const to=text.indexOf(end,from);assert.ok(to>0,end);return text.slice(from,to);},wait=ms=>new Promise(done=>setTimeout(done,ms));
function rig(view,{saveMs=6}={}){
 const {text,CloudPatternHistory,normalizeCloudProject,HeldEdits,createMixerGestures,createMixerForecast}=kits.get(view);
 const raw={id:'p1',title:'T',bpm:120,lanes:[{id:'l',name:'l',kind:'audio',trackType:'vocal'}],clips:[],patterns:[],placements:[],counts:{lanes:1,clips:0,patterns:0,placements:0},timelineRevision:'1',_studioApi:{projectId:'p1',etag:'"1"'}};
 const engine={projectId:'p1',ready:true,loadVersion:1,update(){},flush:async()=>{},session:{projectId:'p1',trackId:'l',contextVersion:1,rawState:{studioApi:true},rawProject:raw}};engine.project=engine.session.project=normalizeCloudProject(structuredClone(raw),{studioApi:true},{projectId:'p1',trackId:'l'});
 const history=engine.patternHistory=new CloudPatternHistory({engine});history.observe(engine.project);engine.held=new HeldEdits({engine,blocked:()=>false,rebase:local=>local});engine.held.show(engine.project);
 const t={engine,history,saved:0,log:[],shown:[]},over=new Map(),key=()=>'gain',see=()=>{const now=over.get('gain')??t.saved;if(t.shown.at(-1)!==now)t.shown.push(now);};let writing=0;
 const put=changes=>{over.set('gain',changes[0].value);see();},clear=()=>{if(!names.mixerGestures.waiting('gain')&&!names.mixerForecast.covers('gain'))over.delete('gain');see();};
 // One write after another, as Freestyle takes them; a step that expects another value than the saved one is refused.
 const write=async(to,expected)=>{while(writing)await wait(1);writing++;try{await wait(saveMs);if(expected!==undefined&&expected!==t.saved)throw Object.assign(new Error('conflict'),{code:'studio_mixer_history_conflict'});t.saved=to;clear();return{};}finally{writing--;}};
 const names={engine,MIXER_HISTORY_CONTROLS:new Set(['gain']),STEREO_CONTROLS:[],sameMixerValue:(a,b)=>a===b,showMixerPending:changes=>put(changes),holdMixerValues(){},currentMixerModel:()=>({rows:[]}),sendLiveMixerFinal(){},mixerChangeKey:key,mixerChanged(){},scheduleMixerRefresh(){},isMixRevisionConflict:()=>false,noteMixConflict(){},
  rollbackMixerPending:clear,playMixerShown(){},mixerCascade:()=>null,mixerForecast:createMixerForecast({keyOf:key,show:changes=>{if(!names.mixerGestures.waiting('gain'))put(changes);},clear}),restMixer:{get busy(){return writing>0;},setControl:(target,control,to,{expected})=>write(to,expected)},mixerQueue:{busy:false},importEditQueue:{busy:false,pending:0,size:0},
  HISTORY_QUEUE_LIMIT:32,tempoTurn:{waiting:false,before:()=>false},tempoSaving:()=>false,rackEditsQueued:[],clientLog:(kind,data)=>t.log.push([kind,data]),paintHistoryFeedback(){},effectEdits:{hideLast:()=>false,busy:false,busyBefore:()=>false},knobTurns:{hideLast:()=>false,redoLast:()=>false,busy:false,busyBefore:()=>false},mixerSendsController:{busy:false,busyBefore:()=>false},rackEditBefore:()=>false,
  fileImportScope:()=>1,sameFileScope:()=>true,historyJournalRoute:()=>true,toast(){},historyLine:{get done(){return history.entries.slice(0,history.index).map(()=>'journal');},undone:[]},document:{},$:()=>({}),workspaceBusy:()=>false,historyRouteOwner:()=>'journal',historyRouteApplied(){},slowTakes:{press:()=>false,any:false},tempoAdaptBlocked:()=>false,historyFeedbackBusy:()=>true,
  sliceBusy:()=>false,laneMoveBusy:false,laneCreate:null,laneCreateDialog:null,fileDrop:null,audioImportBusy:false,playlistClonePending:null,historyEditInFlight:()=>false,writesRepeating:()=>false,historyStepWaitMs:3000,nextHistorySettle:()=>new Promise(()=>{}),historyEditSettled(){},
  undoStep:()=>step('undo'),redoStep:()=>step('redo')};
 const step=async direction=>{t.log.push([direction]);await history.apply(direction).catch(error=>{t.log.push(['failed',error.message]);});};
 names.mixerGestures=null;
 const code='let lastOperationError=null;'+cut(text,'let lastHistoryPress=null;','\n// FL performs every Undo/Redo press.')+cut(text,'let historyQueue=Promise.resolve()','\nconst slowTakes=')+cut(text,'function queueHistoryStep(direction){','\n// A Mixer gesture, pattern slice')+cut(text,'function historyStepWaits(){','\n')+'\n'+cut(text,'async function waitForMixerSaves(','\n')+'\n'+(text.includes('async function mixerStepMayEnter(')?cut(text,'async function mixerStepMayEnter(','\n')+'\n':'')+cut(text,'function retainMixerHistory(saved,{','\n}\n')+'\n}\nreturn{press:queueHistoryStep,retain:retainMixerHistory,count:()=>historyPressCount};';
 const list=Object.keys(names).filter(name=>name!=='mixerGestures'),app=new Function(...list,'names','with(names){return(function(){'+code+'})();}');
 const made=app(...list.map(name=>names[name]),{get mixerGestures(){return names.mixerGestures;}});
 names.mixerGestures=createMixerGestures({act:(run,options)=>engine.held.act(run,options),keyOf:key,show:put,clear,ahead:changes=>names.mixerForecast.add(changes),presses:()=>made.count()});
 const target={kind:'lane',id:'l'},at=value=>[{target,control:'gain',value}];
 t.move=(before,after)=>names.mixerGestures.save(at(after),at(before),({replaced,later,until})=>{
  const step=(saving,place=null)=>made.retain(saving,{target,place,until,rowKey:'l',control:'gain',before,after,label:'Volume'});if(replaced){step(later,history.mark());return null;}const saving=write(after);step(saving);return saving;});
 t.press=made.press;t.dropped=()=>t.log.filter(([kind])=>kind==='history-external-dropped');t.steps=()=>history.entries.map(entry=>{const{before,after}=history.externalEntries.get(entry.externalId).detail;return before+'>'+after;});
 return t;
}
for(const view of views){
 test(`${view}: three quick moves and three Undos at any moment end at the first value, Redo brings every move back`,async()=>{
  for(let ms=0;ms<=30;ms+=2){
   const t=rig(view),moves=[t.move(0,1)];await wait(1);moves.push(t.move(1,2),t.move(2,3));await wait(ms);const presses=['undo','undo','undo'].map(t.press);await Promise.all([...moves,...presses]);await wait(5);
   assert.deepEqual([t.steps(),t.history.index,t.saved],[['0>1','1>2','2>3'],0,0],`Undo after ${ms} ms`);
   await Promise.all(['redo','redo','redo'].map(t.press));assert.deepEqual([t.history.index,t.saved],[3,3],`Redo after ${ms} ms`);
  }
 });
 test(`${view}: one move saved, one on its way: Undo, Undo, Redo never shows the newest value again`,async()=>{
  const t=rig(view);await t.move(1,2);const move=t.move(2,3);await wait(1);t.shown.length=0;const presses=['undo','undo','redo'].map(t.press);await Promise.all([move,...presses]);assert.ok(!t.shown.includes(3),t.shown.join());assert.deepEqual([t.saved,t.history.index],[2,1]);
  await t.press('redo');assert.equal(t.saved,3);
 });
 test(`${view}: a move made after the Undo does not hold that Undo up`,async()=>{
  const t=rig(view),began=Date.now(),moves=[t.move(0,1)];await wait(1);moves.push(t.move(1,2));const undo=t.press('undo');moves.push(t.move(1,5),t.move(5,6));await Promise.all([...moves,undo]);await wait(60);
  assert.ok(Date.now()-began<1500,'nothing waited for the other');assert.equal(t.saved,6);assert.equal(t.history.index,t.history.entries.length);const last=t.steps();assert.deepEqual(last.slice(-2),['1>5','5>6']);
  for(let i=last.length;i>0;i--)await t.press('undo');assert.equal(t.saved,0);
 });
}
