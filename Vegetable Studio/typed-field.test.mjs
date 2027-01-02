import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const VIEWS=['Vegetable Studio','Trashlab','Disabelton','Illogic Amateur','Illogic Amateur Classic','Street Band','modesty'],ENGINES=VIEWS.filter(view=>view!=='modesty');
const at=(view,file)=>new URL(`../${view}/${file}`,import.meta.url),kits=new Map();for(const view of VIEWS)kits.set(view,await import(at(view,'typed-field.js')));
// A number field as the browser runs it: the window hears an event first, a change comes before the blur and only when the value is not the one
// it was entered with, and a value set by the page counts as entered.
function field(saved){
 const doc={activeElement:null},listeners=new Map(),order=[],node=name=>({addEventListener:(type,run,capture=false)=>{const key=`${name}:${type}`;listeners.set(key,[...listeners.get(key)||[],{run,capture:!!capture}]);}});
 const view=node('window'),input=Object.assign(node('field'),{ownerDocument:doc});doc.defaultView=view;let value=String(saved.bpm),entered=value;
 Object.defineProperty(input,'value',{get:()=>value,set:next=>{value=String(next);entered=value;}});
 const send=(type,more={})=>{const event={type,target:input,stopped:false,prevented:false,stopPropagation(){this.stopped=true;},stopImmediatePropagation(){this.stopped=this.now=true;},preventDefault(){this.prevented=true;},...more};const all=[...(listeners.get(`window:${type}`)||[]),...[...(listeners.get(`field:${type}`)||[])].sort((a,b)=>b.capture-a.capture)];for(const {run}of all){if(event.now)break;run(event);}return event;};
 const change=()=>{if(value!==entered){entered=value;send('change');}};
 input.focus=()=>{doc.activeElement=input;entered=value;};input.blur=()=>{if(doc.activeElement!==input)return;change();doc.activeElement=null;send('blur');};
 return{input,order,send,type(text,{clear=false}={}){value=clear?text:value+text;send('input');},enter(){change();},key:key=>send('keydown',{key}),on:(type,run)=>input.addEventListener(type,run)};
}
for(const view of VIEWS){
 const {typedField}=kits.get(view),rig=()=>{const project={bpm:97},f=field(project),took=[],tempo=typedField(f.input,{saved:()=>project.bpm});f.on('change',()=>{took.push(f.input.value);project.bpm=Number(f.input.value);});return{project,f,took,tempo,render:()=>tempo.show(project.bpm)};};
 test(`${view}: a read does not write over a tempo on its way`,()=>{
  const r=rig();r.f.input.focus();assert.equal(r.render(),true);r.f.type('14',{clear:true});assert.equal(r.tempo.typing,true);assert.equal(r.render(),false);assert.equal(r.f.input.value,'14');r.f.type('0');r.render();r.f.enter();
  assert.deepEqual(r.took,['140']);assert.equal(r.tempo.typing,false);r.project.bpm=150;assert.equal(r.render(),true,'committed, still in the field');assert.equal(r.f.input.value,'150');
 });
 test(`${view}: leaving the field commits, Escape and an empty field do not`,()=>{
  const r=rig();r.f.input.focus();r.f.type('14',{clear:true});r.f.input.blur();assert.deepEqual(r.took,['14']);
  const e=rig();e.f.input.focus();e.f.type('14',{clear:true});e.project.bpm=98;const event=e.f.key('Escape');assert.equal(e.f.input.value,'98');assert.deepEqual(e.took,[]);assert.equal(event.stopped,true);assert.equal(e.f.input.ownerDocument.activeElement,null);assert.equal(e.render(),true);
  const n=rig();n.f.input.focus();n.f.type('',{clear:true});n.f.input.blur();assert.deepEqual(n.took,[]);assert.equal(n.f.input.value,'97');
 });
 test(`${view}: another window in front for a moment`,()=>{
  const r=rig();r.f.input.focus();r.f.type('14',{clear:true});r.f.send('blur');assert.equal(r.render(),false);assert.equal(r.f.input.value,'14');r.f.type('0');r.f.enter();assert.deepEqual(r.took,['140']);
 });
 test(`${view}: left as it was, and keys that are not about typing`,()=>{
  const r=rig();r.f.input.focus();r.f.type('9',{clear:true});r.project.bpm=110;r.render();r.f.type('7');r.f.input.blur();assert.deepEqual(r.took,[]);assert.equal(r.f.input.value,'110','what came meanwhile');
  r.f.input.focus();assert.equal(r.f.key('Escape').stopped,false,'nothing typed: Escape is for others');r.f.type('12',{clear:true});r.tempo.done();assert.equal(r.render(),true,'taken by a step of the field');
 });
 test(`${view}: app.js shows the tempo through it and nowhere past it`,()=>{
  if(view==='modesty'){const text=readFileSync(at(view,'audacity-ui.js'),'utf8');assert.match(text,/tempoField=typedField\(document\.querySelector\('#au-tempo'\)/);assert.match(text,/this\.tempoField\.show\(p\.bpm\)/);assert.doesNotMatch(text,/#au-tempo'\)\.value=/);return;}
  const text=readFileSync(at(view,'app.js'),'utf8');assert.match(text,/tempoField=typedField\(\$\('#tempo'\)/);const body=text.slice(text.indexOf('function renderSummary(){')).split('\n')[0];assert.match(body,/tempoField\.show\(/);assert.doesNotMatch(body,/#tempo'\)\.value=/);
 });
}
for(const view of ENGINES)test(`${view}: a typed tempo leaves the reads after a take alone`,async()=>{
 const {CloudEngine}=await import(at(view,'cloud-engine.js')),engine=new CloudEngine({session:Object.assign(new EventTarget(),{call:async()=>({})})});
 engine.readTakeAgain([60000,60001]);const take=[...engine.takeTimers];engine.readTempoAgain();const first=[...engine.tempoTimers];engine.readTempoAgain();
 assert.deepEqual(engine.takeTimers,take);assert.equal(take.some(timer=>timer._destroyed),false,'not cancelled');assert.equal(first.every(timer=>timer._destroyed),true,'only the newest tempo');assert.equal(engine.tempoTimers.length,2);
 for(const timer of[...engine.takeTimers,...engine.tempoTimers])clearTimeout(timer);
});
