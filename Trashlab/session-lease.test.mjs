import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {CloudInteractiveSession,releaseSessionOnLeave} from './cloud-interactive-session.js';

const VIEWS=['Trashlab','Vegetable Studio','Disabelton','Illogic Amateur','Illogic Amateur Classic','Street Band'],scope={projectId:'p',trackId:'t'};
const settle=async()=>{for(let n=0;n<30;n++)await Promise.resolve();};
function fixture(stored={}){
 const f={calls:[],sockets:[],heard:{},timers:[],resumed:0,states:[]};let opened=0;
 class Socket{constructor(){this.sent=[];f.sockets.push(this);}send(text){this.sent.push(JSON.parse(text));}close(){}}
 f.session=new CloudInteractiveSession({origin:'https://freestyle.audio',WebSocket:Socket,getScope:()=>scope,onStatus:state=>f.states.push(state.errorCode),
  call:async(name,args)=>{f.calls.push([name,args.session_id??null]);return name==='open_interactive_session'?{session_id:`s${++opened}`,ticket:'x',url:'wss://freestyle.audio/ws',websocket_url:'wss://freestyle.audio/ws'}:{ok:true};}});
 f.session.state.sessionId='s0';
 f.store={getItem:key=>stored[key]??null,setItem:(key,value)=>{stored[key]=value;},removeItem:key=>{delete stored[key];}};f.stored=stored;
 f.lease=releaseSessionOnLeave(f.session,{resume:()=>{f.resumed++;},target:{addEventListener:(type,run)=>{f.heard[type]=run;}},storage:f.store,setTimer:run=>f.timers.push(run),clearTimer:id=>{f.timers[id-1]=null;}});
 f.closed=()=>f.calls.filter(([name])=>name==='close_interactive_session').map(([,id])=>id);
 return f;
}
test('leaving the page closes its live session, and the next page closes it again in case that was lost',async()=>{
 const f=fixture();f.heard.pagehide();await settle();
 assert.deepEqual(f.closed(),['s0']);assert.equal(Object.values(f.stored)[0],'s0');
 const next=fixture(f.stored);assert.deepEqual(Object.keys(next.stored),[]);assert.equal(next.session.leftSession,'s0');next.session.state.sessionId=null;
 next.session.connect(scope).catch(()=>{});await settle();assert.ok(next.closed().includes('s0'));
 assert.ok(next.calls.findIndex(([name,id])=>name==='close_interactive_session'&&id==='s0')<=1);
});
test('a page without a session has nothing to give back; a page the browser restores connects again',()=>{
 const f=fixture();f.session.state.sessionId=null;f.heard.pagehide();assert.deepEqual(Object.keys(f.stored),[]);f.heard.pageshow({persisted:true});assert.equal(f.resumed,0);
 f.session.state.sessionId='s0';f.heard.pagehide();f.heard.pageshow({persisted:true});assert.equal(f.resumed,1);
});
test('a view out of sight keeps its session for a moment, then gives it back until it is shown',async()=>{
 const f=fixture();f.lease.hidden();f.lease.shown();assert.equal(f.timers[0],null);assert.equal(f.resumed,0);
 f.lease.hidden();f.timers[1]();await settle();assert.deepEqual(f.closed(),['s0']);f.lease.shown();assert.equal(f.resumed,1);f.lease.shown();assert.equal(f.resumed,1);
});
test('a session opened while the view is still out of sight is given back too',async()=>{
 const f=fixture();f.session.state.sessionId=null;f.lease.hidden();f.timers[0]();await settle();assert.deepEqual(f.closed(),[]);
 f.session.state.sessionId='s9';f.timers[1]();await settle();assert.deepEqual(f.closed(),['s9']);
 f.lease.shown();assert.equal(f.resumed,1);assert.equal(f.timers.filter(Boolean).length,2,'nothing keeps running once it is shown');
});
test('every view gives its session back, and asks the browser to finish that request after the page is gone',async()=>{
 const own=await readFile(new URL('./cloud-interactive-session.js',import.meta.url),'utf8');
 for(const view of VIEWS){
  const read=name=>readFile(new URL(`../${view}/${name}`,import.meta.url),'utf8');
  assert.equal(await read('cloud-interactive-session.js'),own,view);assert.match(await read('cloud-engine.js'),/releaseSessionOnLeave\(this\.interactive,/,view);
  assert.match(await read('freestyle-host-transport.js'),/closeInteractiveSession'\?\{keepalive:true\}/,view);const embed=await read('freestyle-embed.js');assert.match(embed,/interactiveLease\?\.hidden\(\)/,view);assert.match(embed,/interactiveLease\?\.shown\(\)/,view);
 }
});
