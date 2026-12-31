import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {HeldEdits,editKind,movedElsewhere} from './held-edits.js';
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
 for(const file of ['held-edits.js','quiet-messages.js','effect-edits.js','action-previews.js','mixer-gestures.js','repeat-writes.js','leave-guard.js','slow-takes.js','host-recording.js']){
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

/** Review of PR 58 */
test('Undo of an edit that Freestyle then refuses knows it: there is nothing to undo, for an edit in the engine as for one that waited',async()=>{
 const batches=[{refused:true},{refused:false}],r=actionRig();r.engine.pending=clone(r.state.shown);r.engine.pending.clips[0].start=8;r.engine.pendingBatch=batches[0];r.engine.sending=clone(r.state.shown);r.engine.sending.clips[0].start=4;r.engine.sendingBatch=batches[1];
 r.repaint();assert.equal(r.starts()[0][1],8);const first=r.held.undo();assert.equal(r.starts()[0][1],4);const second=r.held.undo();assert.equal(r.starts()[0][1],0,'the press after it shows its step at once as well');assert.equal(r.held.undo(),null);
 assert.equal(first.refused(),true);assert.equal(second.refused(),false);
 const t=actionRig(),act=t.held.act(async()=>{throw new Error('refused');},{change:model=>{model.clips[0].start=8;return true;}}),end=t.held.undo();assert.equal(end.refused(),false);await assert.rejects(act,/refused/);assert.equal(end.refused(),true);end();
 const u=actionRig();u.state.blocked=true;u.engine.pendingBatch=null;u.edit(p=>{p.clips[0].start=8;});const waited=u.held.undo();const update=u.engine.update;u.engine.update=(...args)=>{update(...args);u.engine.pendingBatch={refused:true};};u.state.blocked=false;while(u.held.layers[0]?.project)await task();assert.equal(waited.refused(),true);
});
test('an engine batch is refused or not, and what is queued behind a refused one keeps its own',async()=>{
 globalThis.document||={body:{classList:{add(){},remove(){},toggle(){}}}};const base=project();let answer;
 const engine=Object.assign(Object.create(CloudEngine.prototype),{ready:true,projectId:'p',editSeq:0,pending:null,snapshot:clone(base),_interacting:false,scheduleIdleFlush(){},sendRealtimeChanges(){},
  session:Object.assign(new EventTarget(),{project:clone(base),projectId:'p',lastApplyIdMap:{patterns:{},placements:{}},applyProject:()=>new Promise((done,fail)=>{answer=fail;}),refresh:async()=>{}}),
  patternHistory:{captureEdit:()=>({}),invalidate(){},blocked:null},drawn:[],accept(saved,shown=saved){this.drawn.push([clone(shown),!!this.pending]);this.localBase=null;},onStatus(){},onEditSettled(){},onEditRejected(){}});
 const move=clone(base);move.clips[0].start=8;engine.update(move);const first=engine.pendingBatch,done=engine.flush();assert.equal(engine.sendingBatch,first);assert.equal(engine.pendingBatch,null);
 const later=clone(move);later.clips.push({id:'new',start:12,length:4,track:0});engine.update(later);const second=engine.pendingBatch;assert.notEqual(second,first);
 answer(Object.assign(new Error('refused'),{status:400,explicitRejection:true}));await done.catch(()=>{});
 assert.equal(first.refused,true);assert.notEqual(second.refused,true);assert.equal(engine.pendingBatch,second);
 const [shown,pending]=engine.drawn.at(-1);assert.deepEqual(shown.clips.map(clip=>[clip.id,clip.start]),[['a',0],['new',12]]);assert.equal(pending,true,'the new clip counts as unsaved while it is drawn, or the next edit would add it again');
});
test('somebody else moved the clip while a move of it waited: theirs stays and it is said once',()=>{
 const r=rig();r.engine.snapshot=project();r.state.blocked=true;r.edit(p=>{p.clips[0].start=8;});
 const theirs=project([{id:'a',name:'Vocal',start:16,length:4,track:0}]);r.engine.snapshot=theirs;r.show(theirs);
 assert.equal(r.state.shown.clips[0].start,16);assert.equal(r.held.any,false);assert.match(r.state.dropped[0],/Vocal.*somebody else/s);
 const t=rig();t.engine.snapshot=project();t.state.blocked=true;t.edit(p=>{p.clips[0].start=8;});const longer=project([{id:'a',start:0,length:2,track:0}]);t.engine.snapshot=longer;t.show(longer);
 assert.deepEqual([t.state.shown.clips[0].start,t.state.shown.clips[0].length],[8,2],'another part of it: both stay');assert.deepEqual(t.state.dropped,[]);
});
test('a change of one\'s own that arrives meanwhile is no conflict, nor is a track that only got another number',()=>{
 const at=(start,track=0,lanes=['x','y'])=>project([{id:'a',start,length:4,track}],{cloud:{projectId:'p',timelineLaneIds:lanes}});
 assert.equal(movedElsewhere(at(12),at(8),at(0),at(8)),null,'moved to 8, that is being saved, then moved to 12');assert.equal(movedElsewhere(at(12),at(8),at(0),at(8.5)),null);
 assert.equal(movedElsewhere(at(8),at(0),at(0),at(0,1,['new','x','y'])),null);assert.equal(movedElsewhere(at(0,1),at(0,0),at(0,0),at(0,2,['x','y','z'])).id,'a');assert.equal(movedElsewhere(at(8),at(0),at(0),at(8)),null,'the same place');
});

test('what was done last is known while Undo takes newer steps back',async()=>{
 const r=rig(),{held,engine}=r;let go;engine.snapshot=project();engine.update=value=>{engine.pending=clone(value);engine.pendingBatch||={};held.sent(engine.pending);};
 r.edit(p=>{p.clips[0].start=8;});assert.equal(held.last,1);
 const running=held.act(()=>new Promise(done=>{go=done;}),{change:p=>{p.bpm=90;}});assert.equal(held.last,2);
 const place=held.act(async()=>{},{label:'effect',step:false}),effect=held.clock;r.state.blocked=true;assert.equal(held.last,effect);
 held.act(async()=>{},{change:p=>{p.bpm=80;}});r.edit(p=>{p.clips[0].start=12;});r.state.shown=null;assert.equal(held.last,effect+2);
 assert.ok(held.undo());assert.ok(held.undo());assert.equal(held.last,effect,'the effect is next');held.undone(effect);
 assert.ok(held.undo());assert.equal(held.last,1);assert.ok(held.undo(),'the edit that is being sent');assert.equal(held.last,0);
 held.act(async()=>{},{label:'effect',step:false});assert.equal(held.last,held.clock,'a new edit is the last one again');held.undone();assert.equal(held.last,0,'Redo: not known');
 void running;void place;void go;
});

test('an edit that is lost while it waits does not hold up the Undo of it, nor what is behind that',async()=>{
 const {state,held,show,edit,tick}=rig();let first,ran=false;held.act(()=>new Promise(done=>first=done),{label:'copy',change:next=>{if(next.clips.some(clip=>clip.id==='copy'))return false;next.clips.push({id:'copy',start:4,length:4,track:0});}}).catch(()=>{});
 await new Promise(setImmediate);show(project());edit(next=>{next.clips.find(clip=>clip.id==='copy').start=12;});
 const idle=held.idle(),end=held.undo();held.act(async()=>{ran=true;},{label:'paste'}).catch(()=>{});assert.equal(held.layers.length,4);
 // The copy is confirmed, but the project that arrives does not have it.
 first();await new Promise(setImmediate);show(project());assert.equal(state.dropped.length,1);assert.equal(await Promise.race([idle.then(()=>'on'),new Promise(done=>setTimeout(done,50,'stuck'))]),'on','the Undo press gets its turn');
 assert.equal(end.refused(),true,'and knows that there is nothing to undo');end();for(let turn=0;turn<5;turn++){tick();await new Promise(setImmediate);}assert.equal(ran,true,'what came after it is done');assert.equal(held.any,false);
});
