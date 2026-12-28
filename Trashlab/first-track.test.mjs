import test from 'node:test';
import assert from 'node:assert/strict';
import {FirstTrackWait,NO_TRACK,RETRY_MS} from './first-track.js';

const noTrack=()=>Object.assign(new Error('no track'),{code:NO_TRACK});
function clock(){const timers=[];return{timers,setTimer:(run,ms)=>{const timer={run,ms,on:true};timers.push(timer);return timer;},clearTimer:timer=>{if(timer)timer.on=false;},get due(){return timers.filter(timer=>timer.on);}};}

test('other errors are not taken for a project without a track',()=>{
 const time=clock(),wait=new FirstTrackWait({load(){},...time});
 assert.equal(wait.handles('p1',new Error('offline')),false);assert.equal(wait.handles('',noTrack()),false);assert.equal(time.due.length,0);
});
test('asks again less and less often while shown, and not at all while hidden',()=>{
 let active=true;const time=clock(),loads=[],wait=new FirstTrackWait({load:id=>loads.push(id),isActive:()=>active,...time});
 for(let i=0;i<7;i++)assert.equal(wait.handles('p1',noTrack()),true);
 assert.deepEqual(time.timers.map(timer=>timer.ms),[...RETRY_MS,RETRY_MS.at(-1),RETRY_MS.at(-1)]);assert.equal(time.due.length,1,'one timer at a time');
 time.due[0].run();assert.deepEqual(loads,['p1']);
 active=false;wait.handles('p1',noTrack());assert.equal(time.due.length,0);
});
test('a change of the project loads it at once, also while hidden; a change of another project does not',()=>{
 const loads=[],wait=new FirstTrackWait({load:id=>loads.push(id),isActive:()=>false,...clock()});
 assert.equal(wait.changed('p1'),false,'nothing is waited for');wait.handles('p1',noTrack());
 assert.equal(wait.changed('p2'),false);assert.equal(wait.changed('p1'),true);assert.equal(wait.changed(''),true);assert.deepEqual(loads,['p1','p1']);
 wait.stop();assert.equal(wait.changed('p1'),false);
});

/** The real embed code with a host and an engine that only answer what it asks. */
async function openEmbedded(){
 const listeners={},shown=[],errors=[],loads=[];let tracks=0,loaded=0;
 globalThis.__freestyleStudioHost={version:1,on:(name,run)=>{listeners[name]=run;return()=>{};},getActiveView:()=>'trashlab',getProjectId:()=>'p1',apiBaseUrl:()=>'/api',apiFetch:async()=>new Response('{}',{status:404})};
 const engine={projectId:'',ready:false,loading:false,project:null,monitor:{},session:{startTicking(){},rawProject:null},scheduleInteractiveRefresh(){},async load(id){loads.push(id);if(!tracks)throw noTrack();Object.assign(this,{projectId:id,ready:true,project:{id}});}};
 const {startEmbeddedStudio}=await import('./freestyle-embed.js');
 startEmbeddedStudio({engine,onLoaded:()=>loaded++,onStatus:status=>shown.push(status.hint),onError:error=>errors.push(error)});
 const settled=async()=>{for(let i=0;i<20;i++)await new Promise(resolve=>setImmediate(resolve));};await settled();
 return{engine,listeners,shown,errors,loads,settled,addTrack(){tracks++;},get loaded(){return loaded;}};
}
test('a brand-new project opens by itself once Freestyle has added its first track',async()=>{
 const view=await openEmbedded();
 assert.equal(view.engine.ready,false);assert.deepEqual(view.errors,[],'not shown as a failure');assert.match(view.shown.at(-1),/first track/);
 view.addTrack();view.listeners['project-updated']({id:'p1'});await view.settled();
 assert.equal(view.engine.ready,true);assert.equal(view.loaded,1);
 const loads=view.loads.length;view.listeners['project-updated']({id:'p1'});await view.settled();assert.equal(view.loads.length,loads,'an open project is not loaded again');
});
