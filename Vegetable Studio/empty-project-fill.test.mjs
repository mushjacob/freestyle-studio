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
 hostProject={id:'p',tracks:[]};const saved={channels:[]},engine=make(saved);startEmbeddedStudio({engine});await settle();
 assert.equal(engine.loads,1);assert.equal(engine.project.channels.length,0);
 listeners['project-updated']({id:'p',tracks:[]});await settle();assert.equal(engine.loads,1,'nothing saved yet');
 saved.channels=['LABS','Kick','Snare','Hi Hat','808'];hostProject={id:'p',tracks:tracks(2)};
 listeners['project-updated'](hostProject);await settle();assert.equal(engine.loads,2);assert.equal(engine.project.channels.length,5);
 listeners['project-updated'](hostProject);await settle();assert.equal(engine.loads,2,'a filled project is never loaded again');
});
test('sounds saved while the first load was still running are not missed',async()=>{
 hostProject={id:'p',tracks:[]};const saved={channels:[]},engine=make(saved),first=engine.load;
 engine.load=async id=>{await first(id);if(engine.loads===1){saved.channels=['Kick'];hostProject={id:'p',tracks:tracks(1)};}};
 startEmbeddedStudio({engine});await settle();assert.equal(engine.loads,2);assert.equal(engine.project.channels.length,1);
});
test('no reload while playing, for another project, or again and again for the same tracks',async()=>{
 hostProject={id:'p',tracks:[]};const engine=make({channels:[]});startEmbeddedStudio({engine});await settle();
 engine.playing=true;listeners['project-updated']({id:'p',tracks:tracks(1)});await settle();assert.equal(engine.loads,1);engine.playing=false;
 listeners['project-updated']({id:'other',tracks:tracks(1)});await settle();assert.equal(engine.loads,1);
 for(let i=0;i<3;i++){listeners['project-updated']({id:'p',tracks:tracks(1)});await settle();}assert.equal(engine.loads,2);
});
