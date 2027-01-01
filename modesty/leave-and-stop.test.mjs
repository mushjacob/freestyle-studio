/** Edits that wait when another project is opened, and a Play that waits when Stop is pressed. */
import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';import {EditQueue,editsSaved} from './audacity-edit-queue.js';import {CloudEngine} from './cloud-engine.js';import {AudacityWorkspace} from './audacity-ui.js';
const tick=()=>new Promise(done=>setTimeout(done,0));
test('another project is opened after the edits that were made in this one are saved',async()=>{
 const w={editQueue:new EditQueue()},order=[],free=[];for(const name of ['a','b','c'])w.editQueue.enqueue(name,()=>new Promise(done=>free.push(()=>{order.push(name);done();})));
 const engine=Object.assign(Object.create(CloudEngine.prototype),{ready:true,loadVersion:4,cancelInitialMonitorWarmup(){},cancelPendingPlay(){},flush:async()=>{},session:{queue:null},startRealtime(){},warmMonitor(){},beforeLeaving:()=>editsSaved(w)});
 const first=engine.transitionProject(async()=>{order.push('never');}),open=engine.transitionProject(async()=>{order.push('opened');return 'p2';});
 for(let i=0;i<3;i++){await tick();assert.equal(engine.loadVersion,4,'the edits still find their project');free[i]();}
 assert.equal(await first,null,'only the last wish counts');assert.equal(await open,'p2');assert.deepEqual(order,['a','b','c','opened']);assert.equal(engine.loadVersion,5);assert.equal(editsSaved(w),null);
});
test('it does not wait for ever, and says how many are left',async()=>{
 const w={editQueue:new EditQueue()};w.editQueue.enqueue('a',()=>new Promise(()=>{}));w.editQueue.enqueue('b',async()=>{});assert.equal(await editsSaved(w,5),2);
});
test('Stop takes back a Play that waits for an edit; so does another project',async()=>{
 const setup=()=>{let free,project='p';const played=[],w=Object.assign(Object.create(AudacityWorkspace.prototype),{engine:{onStatus(){},play:async()=>{played.push(project);},stop:async()=>{}},editQueue:new EditQueue(),selection:{start:0,end:0},currentPauseIntent:()=>null,cancelPauseIntent(){},cloudContext:()=>project,historyScope:()=>project,assertOwnedEditsSettled(){},getProject:()=>({}),tick(){}});w.editQueue.enqueue('edit',()=>new Promise(done=>{free=done;}));return{w,played,free:()=>free(),open:()=>{project='q';}};};
 const stopped=setup(),play=stopped.w.play();await tick();await stopped.w.stop();stopped.free();await play;assert.deepEqual(stopped.played,[]);
 const again=setup(),one=again.w.play();await tick();await again.w.play();again.free();await one;assert.deepEqual(again.played,[],'Space pressed again');
 const third=setup(),x=third.w.play();await tick();await third.w.play();const y=third.w.play();third.free();await Promise.all([x,y]);assert.deepEqual(third.played,['p'],'and once more');
 const other=setup(),wait=other.w.play();await tick();other.open();other.free();await wait;assert.deepEqual(other.played,[]);
 const plain=setup(),runs=plain.w.play();await tick();plain.free();await runs;assert.deepEqual(plain.played,['p']);
});
test('another view is shown: neither a Play that waits, nor one that follows a pause, nor a take starts in the hidden one',async()=>{
 let free;const played=[],ended=[],pause={phase:'pausing',resume:true},w=Object.assign(Object.create(AudacityWorkspace.prototype),{engine:{onStatus(){},play:async()=>{played.push(1);}},editQueue:new EditQueue(),selection:{start:0,end:0},recordingView:{toggle:async options=>{ended.push(options);}},currentPauseIntent:()=>null,historyScope:()=>'p',assertOwnedEditsSettled(){},getProject:()=>({}),tick(){}});
 w.editQueue.enqueue('edit',()=>new Promise(done=>{free=done;}));const play=w.play();await tick();w.currentPauseIntent=()=>pause;await w.suspend();w.currentPauseIntent=()=>null;free();await play;
 assert.deepEqual(played,[]);assert.equal(pause.resume,false);assert.deepEqual(ended,[{end:true}]);
 const app=readFileSync(new URL('./app.js',import.meta.url),'utf8'),from=app.indexOf('function suspendView(){');assert.match(app.slice(from,app.indexOf('function resumeView(){',from)),/audacityUi\?\.suspend\(\)/);
});
