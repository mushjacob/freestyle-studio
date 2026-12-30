import test from 'node:test';import assert from 'node:assert/strict';
// The embed reads its host from the parent window.
const listeners={};let hostProject={id:'p',tracks:[]};
const host={version:1,mode:'embedded',capabilities:{},on:(event,fn)=>{listeners[event]=fn;return()=>{};},getActiveView:()=>'vegetable-studio',getProjectId:()=>hostProject.id,getProject:()=>hostProject,apiFetch:async()=>new Response('{}',{status:404})};
globalThis.window=globalThis;globalThis.parent=globalThis;globalThis.__freestyleStudioHost=host;
const {startEmbeddedStudio}=await import('./freestyle-embed.js');
const settle=()=>new Promise(resolve=>setTimeout(resolve,20));
const make=saved=>{const engine={loads:0,ready:false,loading:false,projectId:'',project:null,monitor:{},session:{startTicking(){}},load:async id=>{engine.loads++;engine.projectId=id;engine.project={channels:[...saved.channels],clips:[]};engine.ready=true;}};return engine;};
const tracks=n=>Array.from({length:n},(_,i)=>({id:`t${i}`}));
test('a project opened before its first sounds were saved is loaded again when the host reports them',async()=>{
 hostProject={id:'p',tracks:[]};const saved={channels:[]},engine=make(saved);startEmbeddedStudio({engine,followMs:[]});await settle();
 assert.equal(engine.loads,1);assert.equal(engine.project.channels.length,0);
 listeners['project-updated']({id:'p',tracks:[]});await settle();assert.equal(engine.loads,1,'nothing saved yet');
 saved.channels=['LABS','Kick','Snare','Hi Hat','808'];hostProject={id:'p',tracks:tracks(2)};
 listeners['project-updated'](hostProject);await settle();assert.equal(engine.loads,2);assert.equal(engine.project.channels.length,5);
 listeners['project-updated'](hostProject);await settle();assert.equal(engine.loads,2,'a filled project is never loaded again');
});
test('sounds saved while the first load was still running are not missed',async()=>{
 hostProject={id:'p',tracks:[]};const saved={channels:[]},engine=make(saved),first=engine.load;
 engine.load=async id=>{await first(id);if(engine.loads===1){saved.channels=['Kick'];hostProject={id:'p',tracks:tracks(1)};}};
 startEmbeddedStudio({engine,followMs:[]});await settle();assert.equal(engine.loads,2);assert.equal(engine.project.channels.length,1);
});
test('no reload while playing, for another project, or again and again for the same tracks',async()=>{
 hostProject={id:'p',tracks:[]};const engine=make({channels:[]});startEmbeddedStudio({engine,followMs:[]});await settle();
 engine.playing=true;listeners['project-updated']({id:'p',tracks:tracks(1)});await settle();assert.equal(engine.loads,1);engine.playing=false;
 listeners['project-updated']({id:'other',tracks:tracks(1)});await settle();assert.equal(engine.loads,1);
 for(let i=0;i<3;i++){listeners['project-updated']({id:'p',tracks:tracks(1)});await settle();}assert.equal(engine.loads,2);
});
// Its sounds are there, its tracks and the pattern on the playlist are not: read again without loading again.
const follows=(saved,extra={})=>{const engine=make(saved);engine.session.trackId='';engine.reads=0;engine.refresh=async()=>{engine.reads++;engine.session.trackId=saved.trackId||'';engine.project={...engine.project,clips:[...saved.clips]};};return Object.assign(engine,extra);};
const later=ms=>new Promise(resolve=>setTimeout(resolve,ms)),sounds=['LABS','Kick','Snare','Hi Hat','808'];
test('a new project gets its tracks and its playlist pattern by itself, without a second load',async()=>{
 hostProject={id:'p',tracks:[]};const saved={channels:sounds,clips:[]},engine=follows(saved);startEmbeddedStudio({engine,followMs:[15,15,15,15,15,15]});await settle();
 assert.equal(engine.loads,1);saved.trackId='labs';await later(25);assert.equal(engine.session.trackId,'labs');saved.clips=['Pattern 1'];await later(60);
 assert.deepEqual(engine.project.clips,['Pattern 1']);assert.equal(engine.loads,1);const reads=engine.reads;await later(60);assert.equal(engine.reads,reads,'complete: no more reads');
});
test('it stops asking after its last try, and a report of the host is read at once',async()=>{
 hostProject={id:'p',tracks:[]};const quiet=follows({channels:sounds,clips:[]});startEmbeddedStudio({engine:quiet,followMs:[5,5,5]});await later(80);assert.equal(quiet.reads,3);
 const saved={channels:sounds,clips:[]},engine=follows(saved);startEmbeddedStudio({engine,followMs:[5000]});await settle();saved.trackId='labs';saved.clips=['Pattern 1'];listeners['project-updated']({id:'p',tracks:tracks(2)});await settle();
 assert.equal(engine.reads,1);assert.deepEqual(engine.project.clips,['Pattern 1']);
});
test('nothing is read while playing or hidden, nor in a project that is there already',async()=>{
 hostProject={id:'p',tracks:[]};const engine=follows({channels:sounds,clips:[]},{playing:true});startEmbeddedStudio({engine,followMs:[5,5]});await later(40);assert.equal(engine.reads,0);
 const full=make({channels:sounds});full.session.trackId='labs';full.reads=0;full.refresh=async()=>{full.reads++;};startEmbeddedStudio({engine:full,followMs:[5,5]});await later(40);assert.equal(full.reads,0);
 const hidden=follows({channels:sounds,clips:[]}),studio=startEmbeddedStudio({engine:hidden,followMs:[30,30]});await settle();studio.deactivate?.();const before=hidden.reads;await later(80);assert.equal(hidden.reads,before);
});
