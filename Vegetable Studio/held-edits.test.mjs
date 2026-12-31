import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {HeldEdits,editKind} from './held-edits.js';
import {rebaseLocalEdits} from './cloud-edit-rebase.js';
import {CloudEngine} from './cloud-engine.js';

const clone=value=>JSON.parse(JSON.stringify(value));
const project=(clips=[{id:'a',start:0,length:4,track:0}],more={})=>({id:'p',bpm:120,cloud:{projectId:'p'},patterns:[{id:'one',name:'One',steps:{},notes:{}}],channels:[],clips:clone(clips),...more});
function rig(saved=project()){
 const state={blocked:false,now:0,sent:[],dropped:[],timers:[],shown:null};
 const engine={ready:true,projectId:'p',editSeq:0,settleSaveWaiters(){},update(value){state.sent.push(clone(value));held.sent(clone(value));}};
 const held=new HeldEdits({engine,blocked:()=>state.blocked,rebase:(local,base,next)=>rebaseLocalEdits(local,base,next,{}),dropped:error=>state.dropped.push(error.message),now:()=>state.now,later:run=>state.timers.push(run)});
 const show=next=>{state.shown=clone(held.show(clone(next)));return state.shown;};show(saved);
 const edit=change=>{const next=clone(state.shown);change(next);state.shown=next;if(!held.take(next))engine.update(next);};
 const tick=()=>{for(const run of state.timers.splice(0))run();};
 return{state,engine,held,show,edit,tick};
}

test('an edit goes to the engine at once when nothing else is being saved',()=>{
 const r=rig();r.edit(p=>{p.clips[0].start=8;});assert.equal(r.held.any,false);assert.equal(r.state.sent.length,1);
});

test('while something else is saved an edit waits, counts as made, and follows by itself',async()=>{
 const r=rig();r.state.blocked=true;r.edit(p=>{p.clips[0].start=8;});r.edit(p=>{p.clips[0].length=2;});
 assert.equal(r.engine.editSeq,2);assert.equal(r.state.sent.length,0);r.tick();assert.equal(r.state.sent.length,0);
 let idle=false;const done=r.held.idle().then(()=>{idle=true;});r.state.blocked=false;r.tick();await done;
 assert.equal(idle,true);assert.equal(r.held.any,false);assert.deepEqual(r.state.sent,[r.state.shown]);assert.deepEqual([r.state.sent[0].clips[0].start,r.state.sent[0].clips[0].length],[8,2]);
});

test('a saved project that arrives meanwhile is shown with the waiting edits on top',()=>{
 const r=rig();r.state.blocked=true;r.edit(p=>{p.clips[0].start=8;});
 const shown=r.show(project([{id:'a',start:0,length:4,track:0},{id:'b',start:4,length:4,track:1}],{bpm:90}));
 assert.deepEqual(shown.clips.map(c=>[c.id,c.start]),[['a',8],['b',4]]);assert.equal(shown.bpm,90);
 r.edit(p=>{p.clips[1].start=6;});r.state.blocked=false;r.tick();
 assert.deepEqual(r.state.sent.at(-1).clips.map(c=>[c.id,c.start]),[['a',8],['b',6]]);assert.deepEqual(r.state.dropped,[]);
});

test('an edit whose clip was deleted elsewhere is given up with one message, never sent',()=>{
 const r=rig();r.state.blocked=true;r.edit(p=>{p.clips[0].start=8;});
 r.show(project([]));assert.equal(r.held.any,false);r.state.blocked=false;r.tick();
 assert.ok(r.state.dropped.length<=1);if(r.state.sent.length)assert.fail('sent');assert.equal(r.engine.failedSeq??r.engine.editSeq,r.engine.editSeq);
});

test('another project ends the wait',()=>{
 const r=rig();r.state.blocked=true;r.edit(p=>{p.clips[0].start=8;});r.show({...project(),id:'other',cloud:{projectId:'other'}});
 assert.equal(r.held.any,false);assert.equal(r.state.dropped.length,1);
});

test('a state that never ends does not keep edits from being saved',()=>{
 const r=rig();r.state.blocked=true;r.edit(p=>{p.clips[0].start=8;});r.state.now=21000;r.tick();assert.equal(r.state.sent.length,1);
});

test('a refused save keeps the edits made after it',async()=>{
 globalThis.document||={body:{classList:{add(){},remove(){},toggle(){}}}};
 const base=project(),sent=project([{id:'a',start:8,length:4,track:0}]),later=project([{id:'a',start:8,length:4,track:0}],{bpm:100}),accepted=[],refused=[];
 const engine=Object.assign(Object.create(CloudEngine.prototype),{ready:true,projectId:'p',editSeq:2,pending:clone(sent),snapshot:clone(base),_interacting:false,
  session:Object.assign(new EventTarget(),{project:clone(base),projectId:'p',lastApplyIdMap:{patterns:{},placements:{}},applyProject:async()=>{engine.pending=clone(later);throw Object.assign(new Error('refused'),{status:400});},refresh:async()=>{}}),
  patternHistory:{captureEdit:()=>({}),invalidate(){},blocked:null},accept(saved,shown=saved){accepted.push(clone(shown));this.localBase=null;},onStatus(){},onEditSettled(){},onEditRejected:error=>refused.push(error.message),settleSaveWaiters(){},retryAfterTimelineConflict:async()=>null});
 engine.editSeq=1;const run=engine.flushBatch();engine.editSeq=2;await assert.rejects(run,/refused/);
 assert.equal(refused.length,1);assert.doesNotMatch(refused[0],/Later queued/);assert.equal(accepted.at(-1).clips[0].start,0,'the refused move goes back');assert.equal(accepted.at(-1).bpm,100,'the later edit stays');
 assert.equal(engine.pending.bpm,100);assert.equal(engine.failedSeq,1);
});

test('all mixer views share the same modules',()=>{
 for(const file of ['held-edits.js','quiet-messages.js','effect-edits.js','action-previews.js']){
  const own=readFileSync(new URL('./'+file,import.meta.url),'utf8');
  for(const view of ['Trashlab','Illogic Amateur','Illogic Amateur Classic','Street Band','Disabelton'])assert.equal(readFileSync(new URL(`../${encodeURIComponent(view)}/${file}`,import.meta.url),'utf8'),own,view+' '+file);
 }
});

/** Like the app: edits have a kind, the engine keeps one unsent edit, actions repaint. */
function actionRig(saved=project()){
 const state={blocked:false,sent:[],shown:null,saved:clone(saved)},engine={ready:true,projectId:'p',pending:null,sending:null,snapshot:clone(saved),editSeq:0,settleSaveWaiters(){},update(value){engine.pending=clone(value);held.sent(clone(value));},
  async flush(){while(engine.pending){const next=engine.pending;engine.pending=null;state.sent.push(clone(next));await null;engine.snapshot=clone(next);}}};
 const repaint=()=>{state.shown=clone(held.show(clone(engine.pending||engine.snapshot)));},held=new HeldEdits({engine,kind:editKind,repaint,blocked:()=>state.blocked,rebase:(local,base,next)=>rebaseLocalEdits(local,base,next,{}),later:run=>setTimeout(run,0)});repaint();
 const edit=change=>{const next=clone(state.shown);change(next);state.shown=next;if(!held.take(next))engine.update(next);},starts=()=>state.shown.clips.map(clip=>[clip.id,clip.start]);
 return{state,engine,held,edit,repaint,starts,settled:async()=>{await held.idle();await engine.flush();repaint();}};
}
const task=()=>new Promise(resolve=>setTimeout(resolve,0));

test('an action shows its result at once, runs after what is already waiting, and later edits build on it',async()=>{
 const r=actionRig(),order=[];let finish;
 const first=r.held.act(()=>new Promise(resolve=>{order.push('first');finish=()=>{r.engine.snapshot.clips.push({id:'b',start:4,length:4,track:0});resolve('done');};}),{change:model=>!model.clips.some(clip=>clip.id==='b')&&!!model.clips.push({id:'b',start:4,length:4,track:0})});
 const second=r.held.act(async()=>{order.push('second');},{});
 assert.deepEqual(r.starts(),[['a',0],['b',4]]);await task();assert.deepEqual(order,['first']);
 r.edit(p=>{p.clips[1].start=9;});assert.deepEqual(r.starts(),[['a',0],['b',9]]);assert.equal(r.state.sent.length,0);
 finish();assert.equal(await first,'done');await second;assert.deepEqual(order,['first','second']);await r.settled();
 assert.deepEqual(r.starts(),[['a',0],['b',9]]);assert.equal(r.state.sent.length,1);
});

test('a refused action leaves the screen and the edits behind it still go out',async()=>{
 const r=actionRig();const action=r.held.act(async()=>{throw new Error('refused');},{change:model=>!!model.clips.push({id:'b',start:4,length:4,track:0})});
 r.edit(p=>{p.clips[0].start=2;});assert.equal(r.state.shown.clips.length,2);await assert.rejects(action,/refused/);await r.settled();assert.deepEqual(r.starts(),[['a',2]]);
});

test('different edits are saved one by one, clicks in one pattern together, one gesture together',async()=>{
 const r=actionRig();r.edit(p=>{p.patterns[0].steps.kick=[1];});await task();r.edit(p=>{p.patterns[0].steps.kick=[1,1];});await task();r.edit(p=>{p.clips[0].start=4;});await task();
 r.engine.interacting=true;r.engine.gestures=1;r.edit(p=>{p.clips[0].start=5;});await task();r.edit(p=>{p.clips[0].start=6;});await task();r.engine.interacting=false;
 r.edit(p=>{p.bpm=90;p.clips[0].length=1;});await r.settled();
 assert.deepEqual(r.state.sent.map(p=>[p.patterns[0].steps.kick.length,p.clips[0].start,p.bpm]),[[2,0,120],[2,4,120],[2,6,120],[2,6,90]]);
});

test('two edits of one action stay one step',async()=>{const r=actionRig();r.edit(p=>{p.clips[0].start=4;});r.edit(p=>{p.bpm=90;});await r.settled();assert.equal(r.state.sent.length,1);});

test('Undo of something unsaved shows the step before it at once, step by step, until the save has caught up',async()=>{
 const r=actionRig();r.edit(p=>{p.patterns[0].steps.kick=[1];});await task();r.state.blocked=true;r.edit(p=>{p.clips[0].start=4;});
 const one=r.held.undo();assert.deepEqual([r.starts()[0][1],r.state.shown.patterns[0].steps.kick.length],[0,1]);r.edit(p=>{p.bpm=90;});assert.deepEqual([r.starts()[0][1],r.state.shown.bpm],[0,90]);
 r.state.blocked=false;while(r.held.layers[0]?.project)await task();await r.engine.flush();assert.equal(r.engine.snapshot.clips[0].start,4);assert.equal(r.starts()[0][1],0);r.engine.snapshot.clips[0].start=0;/* the history has undone it */one();await r.settled();assert.deepEqual([r.starts()[0][1],r.state.shown.bpm],[0,90]);
});

test('the kind of an edit: one pattern by its id, everything else alone',()=>{
 const a=project(),b=clone(a);b.patterns[0].notes.kick=[1];b.selectedPattern='one';assert.equal(editKind(a,b),'pattern:one');b.bpm=90;assert.equal(editKind(a,b),null);
 const c=clone(a);c.patterns.push({id:'two'});assert.equal(editKind(a,c),null);const d=clone(a);d.clips[0].start=3;assert.equal(editKind(a,d),null);
});

test('edits put onto a newer project keep its order, a new row keeps its place, an own reorder counts',()=>{
 const rows=(...ids)=>ids.map(id=>({id,volume:1})),ids=p=>p.channels.map(c=>c.id).join(''),base=project([],{channels:rows('a','b','c')}),saved=project([],{channels:rows('c','a','b','d')});
 const local=clone(base);local.channels[0].volume=.5;local.channels.splice(1,0,{id:'n',volume:1});const merged=rebaseLocalEdits(local,base,saved,{});assert.equal(ids(merged),'canbd');assert.equal(merged.channels[1].volume,.5);
 const moved=clone(base);moved.channels.reverse();assert.equal(ids(rebaseLocalEdits(moved,base,saved,{})),'cbad');
});
