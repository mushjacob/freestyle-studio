import assert from 'node:assert/strict';
import {CollabSync,RECONNECT_MAX_MS,POLL_MS} from './collab-sync.js';
import {VIEW_ID} from './freestyle-host-transport.js';
import {readFileSync} from 'node:fs';
import {basename} from 'node:path';
import {fileURLToPath} from 'node:url';

let checks=0;async function test(name,run){await run();checks++;console.log('✓ '+name);}
const drain=async()=>{for(let n=0;n<20;n++)await Promise.resolve();};
function fixture({active=true}={}){
 const f={active,timers:new Map(),id:0,refreshes:0,connects:0,logs:[],listeners:{},result:()=>Promise.resolve()};
 f.engine={ready:true,loading:false,interactive:{ready:false,state:{status:'disconnected'}},scheduleInteractiveRefresh:changed=>{assert.equal(changed,true);f.refreshes++;},connectInteractive:()=>{f.connects++;return f.result();}};
 const node={addEventListener:(type,fn)=>{f.listeners[type]=fn;},removeEventListener:type=>{delete f.listeners[type];}};
 f.sync=new CollabSync({engine:f.engine,isActive:()=>f.active,setTimer:(run,ms)=>{f.timers.set(++f.id,{run,ms});return f.id;},clearTimer:id=>f.timers.delete(id),target:{...node,document:node},log:(name,data)=>f.logs.push(name)});
 f.fire=async ms=>{const hit=[...f.timers].find(([,timer])=>timer.ms===ms);assert.ok(hit,`a ${ms} ms timer is waiting (have ${[...f.timers.values()].map(t=>t.ms)})`);f.timers.delete(hit[0]);hit[1].run();await drain();};
 f.online=()=>{f.engine.interactive={ready:true,state:{status:'ready'}};f.sync.status({status:'ready'});};
 return f;
}

await test('this view names itself, so the host’s "shown" matches (a wrong id left it hidden: no remote edit was ever drawn)',()=>{
 const folder=basename(fileURLToPath(new URL('.',import.meta.url))).toLowerCase().replace(/\s+/g,'-');
 assert.equal(folder,'trashlab');assert.equal(VIEW_ID,folder);
 assert.match(readFileSync(new URL('./freestyle-standalone-host.js',import.meta.url),'utf8'),/const VIEW_ID = 'trashlab';/);
});
await test('a dropped session reopens with growing pauses and reads the edits it missed',async()=>{
 const f=fixture();f.result=()=>Promise.reject(new Error('refused'));
 f.sync.status({status:'disconnected',errorCode:'interactive_disconnected'});assert.equal(f.connects,0);
 for(const ms of [500,1000,2000,4000,8000,RECONNECT_MAX_MS,RECONNECT_MAX_MS])await f.fire(ms);
 assert.equal(f.connects,7);assert.equal(f.refreshes,0,'only the poll reads while the session is down');
 f.online();assert.equal(f.refreshes,1,'edits made while it was down were never announced: read them now');assert.equal(f.timers.size,0,'nothing keeps polling once live');
 assert.deepEqual(f.logs,['collab-session-lost','collab-session-restored']);
});
await test('without a session the shown view reads every 2.5 s; a hidden one does not',async()=>{
 const f=fixture();f.sync.status({status:'error',errorCode:'interactive_connect_timeout'});
 await f.fire(POLL_MS);await f.fire(POLL_MS);assert.equal(f.refreshes,2);
 f.active=false;await f.fire(POLL_MS);assert.equal(f.refreshes,2);f.active=true;await f.fire(POLL_MS);assert.equal(f.refreshes,3);
});
await test('with a way to ask for the revision, the project is read again only when it changed, and now and then in any case',async()=>{
 const f=fixture();let mark='a',clock=0,asked=0;f.sync.mark=async()=>{asked++;return mark;};f.sync.now=()=>clock;f.engine.projectId='p';
 f.sync.status({status:'error',errorCode:'too_many_sessions'});const tick=async()=>{clock+=POLL_MS;await f.fire(POLL_MS);};
 await tick();assert.equal(f.refreshes,1,'edits from before the drop');await tick();await tick();assert.equal(f.refreshes,1);assert.equal(asked,3);
 mark='b';await tick();assert.equal(f.refreshes,2);await tick();assert.equal(f.refreshes,2);
 for(let n=0;n<5;n++)await tick();assert.equal(f.refreshes,3,'a full read about every 15 s');
});
await test('a changed context track loses the session too; closing on purpose does not',async()=>{
 const f=fixture();f.sync.status({status:'closed',errorCode:'interactive_closed'});f.sync.status({status:'closed',errorCode:'interactive_superseded'});assert.equal(f.timers.size,0);
 f.sync.status({status:'closed',errorCode:'interactive_scope_changed'});await f.fire(500);assert.equal(f.connects,1);
});
await test('no reconnect while a project loads; back online tries at once; destroy stops everything',async()=>{
 const f=fixture();f.engine.loading=true;f.sync.status({status:'disconnected'});await f.fire(500);assert.equal(f.connects,0);f.engine.loading=false;
 f.listeners.online();await drain();assert.equal(f.connects,1);
 f.sync.destroy();assert.equal(f.timers.size,0);assert.deepEqual(Object.keys(f.listeners),[]);f.sync.status({status:'disconnected'});assert.equal(f.timers.size,0);
});
console.log(`${checks} collab sync checks passed`);
