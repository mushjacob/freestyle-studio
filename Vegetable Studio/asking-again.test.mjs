import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {createFlRoom} from './fl-room.js';

// How often a page asks Freestyle again when it is refused: never in a tight loop, not from a hidden tab, and again as
// soon as somebody looks at it. The mix loop is the same file in six views.
const VIEWS=['Disabelton','Illogic Amateur','Illogic Amateur Classic','Street Band','Trashlab','Vegetable Studio'].filter(view=>existsSync(new URL(`../${view}/mix-revision.js`,import.meta.url)));
const settle=async()=>{for(let i=0;i<30;i++)await Promise.resolve();};
function clock(){const queue=[];let now=0;return{queue,now:()=>now,set:(fn,ms)=>{const item={fn,at:now+ms,ms};queue.push(item);return item;},clear:item=>{const at=queue.indexOf(item);if(at>=0)queue.splice(at,1);},
 async run(ms){const end=now+ms;for(;;){const next=queue.filter(item=>item.at<=end).sort((a,b)=>a.at-b.at)[0];if(!next)break;queue.splice(queue.indexOf(next),1);now=next.at;next.fn();await settle();}now=end;await settle();}};}
function tab(){const page=new EventTarget();page.hidden=false;page.show=async shown=>{page.hidden=!shown;page.dispatchEvent(new Event('visibilitychange'));await settle();};return page;}
const mix=(revision,project_id='p')=>({mixRevision:revision,project_id,tracks:[],buses:[],master:{gain:1},masterGain:1});
async function follow(view,answer){
 const {MixRevisionTracker}=await import(new URL(`../${view}/mix-revision.js`,import.meta.url)),time=clock(),page=tab(),asked=[];
 const client={call:async op=>{asked.push([op,time.now()]);return answer(op,asked.filter(([name])=>name===op).length);}};
 const tracker=new MixRevisionTracker({client,setTimer:time.set,clearTimer:time.clear,now:time.now,random:()=>0,page});tracker.start('p');await settle();return{tracker,time,page,waits:()=>asked.filter(([name])=>name==='waitEngineMix').map(([,at])=>at)};
}
const refuse=(status,more={})=>{throw Object.assign(new Error('refused'),{status,...more});};
const seeded=run=>(op,n)=>op==='getEngineMix'?{status:200,data:mix(5),etag:'"mix-5"'}:run(n);
for(const view of VIEWS){
 test(`${view}: a refused mix wait is asked again after 1 s, doubling to a minute; Retry-After counts in full`,async()=>{
  const down=await follow(view,seeded(()=>refuse(502,{code:'session_not_found'})));await down.time.run(300_000);assert.deepEqual(down.waits(),[0,1,3,7,15,31,63,123,183,243].map(s=>s*1000));
  const busy=await follow(view,seeded(n=>refuse(429,n===1?{retryAfter:'90'}:{})));await busy.time.run(60_000);await busy.page.show(true);assert.equal(busy.waits().length,1,'looking at the tab does not shorten it');await busy.time.run(31_000);assert.equal(busy.waits()[1],90_000);
  for(const run of[down,busy])run.tracker.stop();
 });
 test(`${view}: without a sign-in the mix is asked for once a minute, and at once when the tab is shown`,async()=>{
  let signedIn=false;const run=await follow(view,seeded(()=>signedIn?new Promise(()=>{}):refuse(401)));await run.time.run(185_000);assert.deepEqual(run.waits(),[0,60_000,120_000,180_000]);
  await run.page.show(false);await run.time.run(600_000);assert.equal(run.waits().length,4,'not from a hidden tab');await run.page.show(true);assert.equal(run.waits().length,5);
  signedIn=true;await run.time.run(61_000);assert.equal(run.waits().length,6,'noticed in a tab that stays open');assert.equal(run.tracker.running,true);assert.equal(run.tracker.revision,5,'the mix it knew stays');run.tracker.stop();
 });
 test(`${view}: a hidden tab does not wait for the mix; shown again it goes on at once`,async()=>{
  let go;const run=await follow(view,seeded(()=>new Promise(resolve=>{go=()=>resolve({status:304,etag:'"mix-5"'});})));assert.equal(run.waits().length,1);
  await run.page.show(false);go();await run.time.run(600_000);assert.equal(run.waits().length,1);await run.page.show(true);assert.equal(run.waits().length,2);run.tracker.stop();
 });
}
test('a live room that is not there is asked for every 15 s while the page is shown, and not while it is hidden',async()=>{
 const time=clock(),page=tab(),asked=[],target={join:async()=>{asked.push(time.now()/1000);throw Object.assign(new Error('gone'),{status:404});},state:()=>({}),onOps:()=>()=>{},sendOps:()=>false};
 const room=createFlRoom({getRoom:()=>target,later:time.set,cancel:time.clear,random:()=>0,page});await room.start();await time.run(65_000);assert.deepEqual(asked,[0,1,3,7,15,31,46,61]);
 await page.show(false);await time.run(600_000);assert.equal(asked.length,8);await page.show(true);assert.equal(asked.length,9);await time.run(15_000);assert.equal(asked.length,10);room.reset?.();
});
