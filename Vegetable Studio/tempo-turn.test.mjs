import test from 'node:test';import assert from 'node:assert/strict';
const VIEWS=['Trashlab','Illogic Amateur','Illogic Amateur Classic','Street Band'],kits=new Map();
for(const view of VIEWS)kits.set(view,{...await import(new URL(`../${view}/tempo-turn.js`,import.meta.url)),...await import(new URL(`../${view}/logic-tempo-adapt.js`,import.meta.url))});
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const gate=()=>{let open;const wait=new Promise(resolve=>{open=resolve;});return{wait,open};};
// The LCD with its tempo field, and Freestyle behind a gate.
function rig(view,{status=200}={}){
 const {installTempoAdapt,TempoAdaptController}=kits.get(view),sent=[],gates=[],element=()=>({dataset:{},disabled:false,title:'',value:'120',textContent:'',setAttribute(){},addEventListener(){},removeEventListener(){},classList:{names:new Set(),toggle(name,on){on?this.names.add(name):this.names.delete(name);}},closest:()=>null});
 const nodes={'#tempo':element(),'#lcd-tempo-mode':element(),'.logic-lcd-tempo':element()},project={bpm:120},said=[],stored=new Map();let bpm=120,revision=1;
 const client={async call(name,input){if(name==='getTimingMap')return{data:{projectId:'p',bpm_at_start:bpm,is_constant_tempo:true,revision},etag:`"${revision}"`};
  sent.push([name,input.body]);const at=gate();gates.push(at);await at.wait;if(status!==200)throw Object.assign(new Error('refused'),{status});bpm=input.body.bpm;revision++;return{status:200,data:{bpm}};}};
 const steps=[],history={beginExternalStep:null,recordExternalStep(step){steps.push(step);return true;}};let adapt;
 const controller=new TempoAdaptController({client:()=>client,scope:()=>({projectId:'p'}),history:()=>history,refresh:async()=>{project.bpm=bpm;},onChange:()=>adapt?.paint()});
 adapt=installTempoAdapt({document:{querySelector:key=>nodes[key]??null},storage:{getItem:key=>stored.get(key)??null,setItem:(key,value)=>stored.set(key,value)},projectId:()=>'p',studioClient:()=>client,getProject:()=>project,toast:text=>said.push(text),fail:error=>said.push(error.message),controller});
 return{adapt,controller,nodes,project,sent,gates,steps,said};
}
for(const view of VIEWS){
 const {createTempoTurn}=kits.get(view);
 test(`${view}: a tempo being saved locks neither the field nor the menu`,async()=>{
  const r=rig(view),running=r.adapt.commit(97);await tick();assert.equal(r.controller.busy,true);assert.equal(r.controller.saving,true);assert.equal(r.controller.state().toBpm,97);assert.equal(r.nodes['#tempo'].disabled,false);assert.equal(r.nodes['.logic-lcd-tempo'].classList.names.size,0);
  assert.equal(r.adapt.setMode('adapt'),'adapt');r.adapt.setMode('keep');assert.equal(r.said.some(text=>/Wait/.test(text)),false);
  r.gates[0].open();await running;assert.equal(r.controller.saving,false);assert.equal(r.project.bpm,97);assert.equal(r.steps.length,1);
 });
 test(`${view}: a stretch still locks the field`,async()=>{
  const r=rig(view);r.adapt.setMode('adapt');const running=r.adapt.commit(97);await tick();assert.equal(r.controller.busy,true);assert.equal(r.controller.saving,false);assert.equal(r.nodes['#tempo'].disabled,true);r.gates[0].open();await running;assert.equal(r.nodes['#tempo'].disabled,false);
 });
 test(`${view}: tempos typed in a row: the first is saved, then the newest`,async()=>{
  const r=rig(view),turn=createTempoTurn({busy:()=>r.controller.busy,settled:tick,commit:value=>r.adapt.commit(value),scope:()=>'p'}),first=r.adapt.commit(97);await tick();
  const second=turn.ask(110);assert.equal(turn.value,110);assert.equal(turn.waiting,true);assert.equal(turn.ask(140),second,'one turn');assert.equal(turn.value,140);await tick();assert.deepEqual(r.sent.map(([,body])=>body.bpm),[97]);
  r.gates[0].open();await first;while(r.gates.length<2)await tick();assert.equal(turn.waiting,false);assert.equal(r.controller.state().toBpm,140);r.gates[1].open();await second;
  assert.deepEqual(r.sent.map(([,body])=>[body.bpm,body.mode]),[[97,'keep_time'],[140,'keep_time']]);assert.equal(r.project.bpm,140);assert.equal(r.steps.length,2);assert.deepEqual(r.said.filter(text=>/Wait/.test(text)),[]);
 });
 test(`${view}: the first refused, the next still goes`,async()=>{
  let busy=true;const sent=[],turn=createTempoTurn({busy:()=>busy,settled:tick,commit:value=>{sent.push(value);}}),asked=turn.ask(140);await tick();assert.deepEqual(sent,[]);busy=false;await asked;assert.deepEqual(sent,[140]);assert.equal(turn.value,null);
  await turn.ask(150);assert.deepEqual(sent,[140,150]);
 });
 test(`${view}: another project opened meanwhile, and a save that never ends`,async()=>{
  let project='a',clock=0;const sent=[],turn=createTempoTurn({busy:()=>true,settled:async()=>{clock+=1000;await tick();},commit:value=>{sent.push(value);},scope:()=>project,now:()=>clock}),asked=turn.ask(140);await tick();project='b';await asked;assert.deepEqual(sent,[]);assert.equal(turn.waiting,false);
  clock=0;await turn.ask(150);assert.deepEqual(sent,[150]);assert.ok(clock>=20000&&clock<22000);
 });
 test(`${view}: Undo presses and tempos keep their order`,async()=>{
  let pressed=0,done=0,busy=true;const log=[],turn=createTempoTurn({busy:()=>busy,settled:tick,commit:async value=>{log.push(value);await tick();},presses:()=>pressed,pressesDone:()=>done}),undo=()=>{const press=++pressed;return(async()=>{while(done<press-1||busy||turn.before(press))await tick();log.push('undo '+press);await tick();done=press;})();};
  const all=[undo(),turn.ask(97),turn.ask(98),undo(),turn.ask(110),undo(),undo()];assert.equal(turn.before(1),false);assert.equal(turn.before(2),true);assert.equal(turn.value,110);await tick();assert.deepEqual(log,[]);busy=false;await Promise.all(all);
  assert.deepEqual(log,['undo 1',98,'undo 2',110,'undo 3','undo 4']);assert.equal(turn.waiting,false);assert.equal(turn.value,null);
 });
 test(`${view}: app.js gives the turn its place among the presses`,async()=>{
  const {readFileSync}=await import('node:fs'),text=readFileSync(new URL(`../${view}/app.js`,import.meta.url),'utf8');
  assert.match(text,/historyStepWaits\(\)\{return !!\(tempoTurn\.before\(historyPressNow\)\|\|tempoSaving\(\)/);assert.match(text,/presses:\(\)=>historyPressCount,pressesDone:\(\)=>historyPressesDone/);assert.doesNotMatch(text,/#tempo'\)\.value=project\.bpm/);
 });
}
