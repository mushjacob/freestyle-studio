/** The live room across socket gaps, refusals and relayed transport: daw-room-client.js (the standalone host's
 *  `host.dawRoom`), fl-room.js (`createFlRoom`, both hosts), room-transport.js and fl-score-follow.js. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {createDawRoom,roomTransport,JOIN_STEP_MS,PONG_TIMEOUT_MS} from './daw-room-client.js';
import {createFlRoom,flMergeStepRow,flRoomKeyLabel,flRoomKeysLabel,FL_ROOM_GAP_MS} from './fl-room.js';
import {RoomTransportFollower,ROOM_TRANSPORT_HOLD_MS} from './room-transport.js';
import {createFlScoreFollow} from './fl-score-follow.js';
import {roomNoticeText} from './session-notice.js';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
/** A fake server and clock for createDawRoom. `ticketHeld(n)`: what the n-th ticket waits for; `origin`: the bridge's answer. */
function clientRig({ticketStatus=()=>200,ticketHeld=()=>null,origin=()=>'https://example.invalid'}={}){
 const sockets=[],timers=[],intervals=[];let clock=1_000_000,posts=0,wake=null;
 class Socket{
  constructor(url){this.url=url;this.readyState=0;this.sent=[];sockets.push(this);}
  send(text){this.sent.push(JSON.parse(text));}
  close(code,reason){this.closed={code,reason};this.readyState=3;}
  open(){this.readyState=1;this.onopen?.();}
  frame(m){this.onmessage?.({data:JSON.stringify(m)});}
  drop(code=1006){this.readyState=3;this.onclose?.({code});}
 }
 const room=createDawRoom({
  apiFetch:async()=>{const n=++posts,status=ticketStatus(n);await ticketHeld(n);return{ok:status===200,status,text:async()=>JSON.stringify(status===200?{socket_ticket:`t${n}`,code:'ROOM'}:{error:{code:status===404?'no_live_session':'project_access_denied'}})};},
  getProjectId:()=>'p1',deviceId:()=>'dev',pageOrigin:()=>'http://localhost:1',freestyleOrigin:origin,WebSocket:Socket,
  setTimeout:(fn,ms)=>{const timer={fn,ms,live:true};timers.push(timer);return timer;},clearTimeout:timer=>{if(timer)timer.live=false;},
  setInterval:(fn,ms)=>{const timer={fn,ms,live:true};intervals.push(timer);return timer;},clearInterval:timer=>{if(timer)timer.live=false;},
  now:()=>clock,onWake:cb=>{wake=cb;return()=>{wake=null;};}});
 const live=()=>timers.filter(timer=>timer.live);
 return{room,sockets,timers,live,
  advance(ms){clock+=ms;},
  wake:why=>wake?.(why),
  pingTick(){for(const timer of intervals.filter(item=>item.live))timer.fn();},
  async fire(){const due=live();for(const timer of due){timer.live=false;timer.fn();}await tick();await tick();},
  async joined(welcome={}){const joining=room.join();await tick();const ws=sockets.at(-1);ws.open();ws.frame({type:'welcome',peerId:'web-dev',role:'editor',peers:[],state:{},...welcome});await joining;return ws;},
  get posts(){return posts;}};
}

test('the standalone room passes relayed transport frames and the remembered one, and never sends one',async()=>{
 const r=clientRig(),heard=[];
 const ws=await r.joined({transport:{from:'mac-1',kind:'play',play:1,pos:960,ppq:96,t:12.5}});
 r.room.onTransport((frame,meta)=>heard.push([frame.from,frame.kind,frame.play,frame.pos,meta.replay]));
 await tick();
 assert.deepEqual(heard,[['mac-1','play',1,960,true]],'a late subscriber gets the last known frame as a replay');
 ws.frame({type:'transport',from:'server:studio',kind:'stop',play:0,pos:1920,ppq:96,t:14});
 ws.frame({type:'transport',from:'mac-1',kind:'nonsense',play:1,pos:0,ppq:96,t:15});
 ws.frame({type:'transport',from:'mac-1',kind:'play'});
 assert.deepEqual(heard.slice(1),[['server:studio','stop',0,1920,false],['mac-1','beacon',1,0,false]],'a frame without a play state is dropped');
 assert.equal(r.room.transport().from,'mac-1');assert.equal(typeof r.room.transport().receivedAt,'number');
 assert.deepEqual(ws.sent.map(m=>m.type),['join'],'hearing transport sends nothing');
 assert.equal(roomTransport({play:2},0),null);
});

test('an established connection that drops is joined again at once; failed attempts back off',async()=>{
 const r=clientRig(),states=[];r.room.onState(s=>states.push(s.joined));
 const ws=await r.joined();
 r.advance(60_000);ws.drop();
 assert.deepEqual(r.live().map(timer=>timer.ms),[0],'no backoff second after a clean established connection');
 await r.fire();const second=r.sockets.at(-1);assert.notEqual(second,ws);assert.equal(r.posts,2,'a fresh ticket');
 second.drop();await tick();await tick();
 assert.deepEqual(r.live().map(timer=>timer.ms),[1000],'an attempt that fails before welcome waits');
 await r.fire();r.sockets.at(-1).drop();await tick();await tick();
 assert.deepEqual(r.live().map(timer=>timer.ms),[2000]);
 await r.fire();const fourth=r.sockets.at(-1);fourth.open();fourth.frame({type:'welcome',peerId:'web-dev',role:'editor',peers:[],state:{a:1}});
 assert.equal(r.room.state().a,1);assert.deepEqual(states.filter((joined,i)=>joined!==states[i-1]),[true,false,true]);
 // A connection that the server closes right after welcome is not spun on.
 r.advance(1000);fourth.drop();assert.deepEqual(r.live().map(timer=>timer.ms),[1000]);
});

test('a room that is not there (404) keeps being asked for; a refusal of the person (403) ends it',async()=>{
 let status=200;const r=clientRig({ticketStatus:()=>status}),states=[];r.room.onState(s=>states.push(s));
 const ws=await r.joined();
 status=404;r.advance(60_000);ws.drop();await r.fire();
 assert.equal(states.at(-1).unavailable,true);assert.equal(states.at(-1).retrying,true);assert.equal(states.at(-1).error,'no_live_session');
 assert.deepEqual(r.live().map(timer=>timer.ms),[1000],'asked for again');
 await r.fire();await r.fire();assert.deepEqual(r.live().map(timer=>timer.ms),[4000]);
 // Shown again / online: at once, without the backoff.
 r.wake('visible');assert.deepEqual(r.live().map(timer=>timer.ms),[0]);
 status=200;const before=r.sockets.length;await r.fire();assert.equal(r.sockets.length,before+1,'joined again once the room is back');
 r.sockets.at(-1).open();r.sockets.at(-1).frame({type:'welcome',peerId:'web-dev',role:'editor',peers:[],state:{}});
 assert.equal(states.at(-1).joined,true);
 status=403;r.advance(60_000);r.sockets.at(-1).drop();await r.fire();
 assert.equal(states.at(-1).error,'project_access_denied');assert.equal(states.at(-1).retrying,undefined);
 assert.deepEqual(r.live(),[],'a refused person is not retried');
});

test('a silent socket is dropped and rejoined, but only once the server has answered a ping',async()=>{
 const r=clientRig();const ws=await r.joined();
 for(let i=0;i<5;i++){r.advance(5000);r.pingTick();}
 assert.equal(r.sockets.length,1,'no pong ever seen: the watchdog stays off');
 ws.frame({type:'pong'});
 r.advance(5000);r.pingTick();ws.frame({type:'pong'});
 // A throttled hidden tab: one tick a minute, each answered.
 r.advance(60_000);r.pingTick();assert.equal(ws.closed,undefined);ws.frame({type:'pong'});
 r.advance(5000);r.pingTick();r.advance(5000);r.pingTick();assert.equal(ws.closed,undefined);
 r.advance(PONG_TIMEOUT_MS);r.pingTick();
 assert.equal(ws.closed?.reason,'pong_timeout');
 assert.deepEqual(r.live().map(timer=>timer.ms),[0]);
 // Shown again with an open socket: a ping goes out now.
 await r.fire();const next=r.sockets.at(-1);next.open();next.frame({type:'welcome',peerId:'web-dev',role:'editor',peers:[],state:{}});
 const pings=next.sent.filter(m=>m.type==='ping').length;r.wake('visible');assert.equal(next.sent.filter(m=>m.type==='ping').length,pings+1);
});

test('a refused frame is put back in the picture and reported; editor_required makes the member a viewer',async()=>{
 const r=clientRig(),errors=[],ops=[];
 const ws=await r.joined({state:{'ch/0/g/1':'1','mx/1/vol':.5}});
 r.room.onError(e=>errors.push(e));r.room.onOps((list,meta)=>ops.push([list,meta.refused===true,meta.own===true]));
 assert.equal(r.room.sendOps([['ch/0/g/1','11'],['ch/1/g/1','1']]),true);
 assert.equal(r.room.state()['ch/0/g/1'],'11');
 ws.frame({type:'error',code:'invalid_op',message:'bad op',key:'ch/1/g/1'});
 assert.deepEqual(r.room.state(),{'ch/0/g/1':'1','mx/1/vol':.5},'the whole frame is rolled back');
 assert.deepEqual(ops.at(-1),[[['ch/0/g/1','1'],['ch/1/g/1',null]],true,false]);
 assert.deepEqual(errors,[{code:'invalid_op',message:'bad op',key:'ch/1/g/1',id:null,reverted:true}]);
 // An echoed write is taken: a later error does not touch it.
 r.room.sendOps([['mx/1/vol',.7]]);ws.frame({type:'ops',from:'web-dev',seq:3,ops:[['mx/1/vol',.7]]});
 ws.frame({type:'error',code:'editor_required',message:'view only'});
 assert.equal(r.room.state()['mx/1/vol'],.7);assert.equal(errors.at(-1).reverted,false);
 assert.equal(r.room.sendOps([['mx/1/vol',.9]]),false,'a viewer may not send');
});

/** A fake `host.dawRoom` for createFlRoom. */
function hostRig({role='editor',withState=true,withError=true}={}){
 const sent=[],timers=[];let picture={},opsCb=null,stateCb=null,errorCb=null,accept=true,joined=false;
 const host={available:true,join:async()=>{joined=true;return{peerId:'web-me',role};},leave(){},selfId:()=>'web-me',peers:()=>[{id:'web-me',role}],
  state:()=>picture,onOps:cb=>{opsCb=cb;return()=>{};},
  sendOps:ops=>{if(!joined||!accept)return false;sent.push(ops);picture={...picture};for(const [k,v]of ops){if(v===null)delete picture[k];else picture[k]=v;}opsCb?.(ops,{own:true,local:true,from:'web-me'});return true;}};
 if(withState)host.onState=cb=>{stateCb=cb;return()=>{};};
 if(withError)host.onError=cb=>{errorCb=cb;return()=>{};};
 const notices=[],changes=[];
 const room=createFlRoom({getRoom:()=>host,later:(fn,ms)=>{const timer={fn,ms,live:true};timers.push(timer);return timer;},cancel:timer=>{if(timer)timer.live=false;}});
 room.onNotice(n=>notices.push(n));room.onChange(c=>changes.push(c));
 return{room,host,sent,notices,changes,
  set(next){picture=next;},
  drop(){joined=false;stateCb?.({joined:false});},
  back(next=picture,snapshot={}){picture=next;joined=true;stateCb?.({joined:true,...snapshot});opsCb?.([],{reset:true});},
  remote(ops,meta={}){picture={...picture};for(const [k,v]of ops)picture[k]=v;opsCb?.(ops,{from:'mac-1',...meta});},
  error:e=>errorCb?.(e),accepts(value){accept=value;},
  fire(ms){for(const timer of timers.filter(item=>item.live&&item.ms===ms)){timer.live=false;timer.fn();}},
  kinds:()=>notices.map(n=>n.kind).filter(kind=>kind!=='status')};
}

test('edits made during a socket gap are kept in order and sent on the rejoin',async()=>{
 const r=hostRig();r.set({'ch/0/g/1':'1','mx/1/vol':.5});await r.room.start();
 r.drop();
 assert.equal(r.room.joined,true,'callers keep working through the gap');assert.equal(r.room.connected,false);
 assert.equal(r.room.reconnecting,true);assert.equal(r.room.canSend,true);
 assert.equal(r.room.state()['ch/0/g/1'],'1','the last picture stays');
 r.room.send([['ch/0/g/1','101']]);r.room.send([['mx/1/vol',.6],['pat/2/name','B']]);r.room.send([['mx/1/vol',.8]]);
 assert.equal(r.room.queued,3,'one value a key');assert.deepEqual(r.sent,[]);
 assert.equal(r.room.state()['ch/0/g/1'],'101');assert.equal(r.room.state()['mx/1/vol'],.8);
 // FL changed step 2 of the row meanwhile: only this page's own step (3) is put onto it.
 r.back({'ch/0/g/1':'11','mx/1/vol':.5});
 assert.deepEqual(r.sent,[[['ch/0/g/1','111']],[['pat/2/name','B']],[['mx/1/vol',.8]]]);
 assert.equal(r.room.reconnecting,false);assert.equal(r.room.queued,0);
 assert.deepEqual(r.kinds(),['reconnecting','restored']);assert.equal(r.notices.find(n=>n.kind==='restored').sent,3);
 assert.equal(r.changes.at(-1).reset,true);
});

test('a room that does not come back in time drops the kept edits with a notice that names them',async()=>{
 const r=hostRig();await r.room.start();r.drop();
 r.room.send([['ch/2/g/1','1']]);r.fire(FL_ROOM_GAP_MS);
 const dropped=r.notices.find(n=>n.kind==='dropped');
 assert.deepEqual([dropped.keys,dropped.reason],[['ch/2/g/1'],'timeout']);
 assert.equal(r.room.joined,false);assert.equal(r.room.waiting,'lost');assert.deepEqual(r.room.state(),{});
 assert.throws(()=>r.room.send([['ch/2/g/1','1']]),{code:'fl_room_not_joined'});
 r.back();assert.equal(r.room.joined,true);assert.equal(r.room.waiting,null);assert.deepEqual(r.sent,[],'nothing stale is sent later');
});

test('a viewer cannot send, a rejoin as viewer drops the queue visibly, and editor_required is reported',async()=>{
 const viewer=hostRig({role:'viewer'});await viewer.room.start();
 assert.equal(viewer.room.canSend,false);assert.equal(viewer.room.viewer,true);
 assert.throws(()=>viewer.room.send([['mx/1/vol',1]]),{code:'fl_room_viewer',message:/view this project but not edit/});
 const r=hostRig();await r.room.start();r.drop();r.room.send([['mx/1/vol',1]]);
 r.back({}, {role:'viewer'});
 assert.deepEqual(r.notices.find(n=>n.kind==='dropped')?.reason,'viewer');assert.deepEqual(r.sent,[]);
 const e=hostRig();await e.room.start();
 e.error({code:'invalid_value',message:'bad',key:'ch/0/g/1',id:null,reverted:true});
 assert.deepEqual(e.notices.find(n=>n.kind==='refused'),{kind:'refused',code:'invalid_value',message:'bad',keys:['ch/0/g/1'],reverted:true});
 e.error({code:'editor_required',message:'no',key:null,reverted:false});assert.equal(e.room.viewer,true);
});

test('a report names its edits by key, by keys or by both; anything that is not a key is left out',async()=>{
 const e=hostRig();await e.room.start();
 const of=report=>{const before=e.notices.length;e.error(report);const [notice,...more]=e.notices.slice(before);assert.equal(more.length,0);return notice;};
 const lost={code:'connection_lost',message:'lost',id:null,reverted:false};
 for(const [names,keys]of [
  [{key:'tempo'},['tempo']],[{keys:['tempo','mx/1/vol','cg/2']},['tempo','mx/1/vol','cg/2']],[{key:null,keys:['tempo']},['tempo']],
  [{key:'tempo',keys:['tempo','mx/1/vol']},['tempo','mx/1/vol']],[{key:'mx/1/vol',keys:['tempo']},['mx/1/vol','tempo']],
  [{},[]],[{key:7,keys:[null,5,{a:1},['tempo'],'',undefined]},[]],[{keys:[{a:1},'tempo']},['tempo']],[{keys:'tempo'},[]],[{keys:{length:1,0:'tempo'}},[]],
 ]){const notice=of({...lost,...names});assert.deepEqual(notice.keys,keys,JSON.stringify(names));assert.equal(notice.code,'connection_lost');}
 assert.equal(roomNoticeText(of({...lost,key:{a:1},keys:[{a:1},5]})),'Not applied: your last edit, because the connection dropped before the live session had it. Edits sent together with it were not applied either.');
 // "Put back" only on the host's own word for it.
 assert.match(roomNoticeText(of({...lost,keys:['tempo','cg/2'],reverted:true})),/the tempo and the instrument on channel 3, .* They were put back here\.$/);
 for(const reverted of [false,undefined,'yes',1])assert.doesNotMatch(roomNoticeText(of({...lost,keys:['tempo','cg/2'],reverted})),/put back/);
 assert.doesNotThrow(()=>{e.error(undefined);e.error(null);e.error('gone');});
});

test('a host that refuses a write while it says it is joined: the edit is kept and sent a moment later',async()=>{
 const r=hostRig({withState:false});await r.room.start();
 r.accepts(false);r.room.send([['mx/1/vol',.3]]);
 assert.equal(r.room.queued,1);assert.deepEqual(r.kinds(),['reconnecting']);
 r.room.send([['mx/2/vol',.4]]);assert.equal(r.room.queued,2,'later edits wait behind it');
 r.accepts(true);r.fire(1000);
 assert.deepEqual(r.sent,[[['mx/1/vol',.3]],[['mx/2/vol',.4]]]);assert.deepEqual(r.kinds(),['reconnecting','restored']);
 // A host without onError still reports a refused write that onOps marks.
 const bare=hostRig({withError:false});await bare.room.start();
 bare.remote([['mx/1/vol',.5]],{refused:true,code:'invalid_op',from:null});
 assert.deepEqual(bare.notices.find(n=>n.kind==='refused')?.keys,['mx/1/vol']);assert.equal(bare.changes.at(-1).refused,true);
});

test('a room that cannot be joined yet keeps being asked for; a refused person is not',async()=>{
 let calls=0,error={status:404};
 const timers=[],host={available:true,join:async()=>{calls++;throw error;},leave(){},state:()=>({}),onOps:()=>()=>{},sendOps:()=>false};
 const room=createFlRoom({getRoom:()=>host,later:(fn,ms)=>{timers.push({fn,ms});return timers.length;},cancel(){},random:()=>0});
 await room.start();assert.equal(room.waiting,'unavailable');
 for(let i=0;i<7;i++){const timer=timers.shift();timer.fn();await tick();}
 assert.equal(calls,8,'not given up after five attempts');assert.equal(timers[0].ms,15_000);
 error={status:403};timers.shift().fn();await tick();
 assert.equal(room.waiting,'refused');assert.equal(timers.length,0);
});

test('step rows merge onto the room\'s row, and keys read as words',()=>{
 assert.equal(flMergeStepRow('1','101','11'),'111');
 assert.equal(flMergeStepRow('11','1','111'),'101','a step this page turned off stays off');
 assert.equal(flMergeStepRow(undefined,'1',null),'1');assert.equal(flMergeStepRow('1',null,'1'),null);
 assert.deepEqual(flMergeStepRow('1',{a:1},'1'),{a:1},'not a row: ours');
 assert.equal(flRoomKeyLabel('ch/3/g/2'),'the steps of channel 4 in pattern 2');
 assert.equal(flRoomKeyLabel('pn/2/0/abc'),'a note of channel 1 in pattern 2');
 assert.equal(flRoomKeyLabel('mx/0/vol'),'the volume of the Master track');
 assert.equal(flRoomKeyLabel('zz/1'),'"zz/1"');
 assert.equal(flRoomKeysLabel(['ch/0/g/1','mx/1/pan','tempo','pat/sel']),'the steps of channel 1 in pattern 1 and the pan of mixer track 1 and 2 more');
});

test('the Play button follows a relayed Play or Stop at once and gives way to the engine clock',()=>{
 let clock=0;const f=new RoomTransportFollower({now:()=>clock,selfId:()=>'web-me'});
 assert.equal(f.lit(false),false);
 assert.deepEqual(f.frame({from:'mac-1',kind:'play',play:1,pos:0,ppq:96}),{changed:true,playing:true,refresh:true});
 assert.equal(f.lit(false),true,'lit before the engine clock says so');assert.equal(f.settling,true);
 assert.equal(f.lit(true),true);assert.equal(f.settling,false,'the engine confirmed: the clock decides again');
 assert.equal(f.lit(false),false);
 // Beacons repeat the state: no news. A beacon that shows a change is news.
 assert.equal(f.frame({from:'mac-1',kind:'beacon',play:1}).changed,false);
 assert.equal(f.frame({from:'server:studio',kind:'beacon',play:0}).changed,true);assert.equal(f.lit(true),false);
 // An unconfirmed hint does not latch.
 clock+=ROOM_TRANSPORT_HOLD_MS;assert.equal(f.lit(true),true);
 // The remembered frame may be old: a clock read, never the button. Own frames and the mirror are left alone.
 assert.deepEqual(f.frame({from:'mac-1',kind:'play',play:1},{replay:true}),{changed:false,playing:true,refresh:true});assert.equal(f.lit(false),false);
 assert.equal(f.frame({from:'web-me',kind:'stop',play:0}).changed,false);
 assert.equal(f.frame({from:'mac-1',kind:'stop',play:0},{mirrorDrives:true}).changed,false);assert.equal(f.lit(true),true);
 // The person's own press wins.
 f.frame({from:'mac-1',kind:'play',play:1});f.local();assert.equal(f.lit(false),false);
 assert.equal(f.frame({kind:'play'}).changed,false);assert.equal(f.frame(null).changed,false);
});

test('steps and notes of another member ask for a project read; own and unrelated ops do not',()=>{
 const reads=[],timers=[];let active=true;
 const follow=createFlScoreFollow({refresh:why=>reads.push(why),isActive:()=>active,later:(fn,ms)=>{const timer={fn,ms,live:true};timers.push(timer);return timer;},cancel:timer=>{timer.live=false;}});
 const run=()=>{for(const timer of timers.splice(0))if(timer.live)timer.fn();};
 assert.equal(follow.room({reset:true}),false,'the first picture comes with the project load');
 assert.equal(follow.room({ops:[['ch/3/g/2','0101']],own:false}),true);
 assert.equal(follow.room({ops:[['pn/2/3/s-1',{t:0,k:60,l:24,v:.8}]],own:false}),true,'a second burst replaces the first timers');
 assert.deepEqual(timers.filter(timer=>timer.live).map(timer=>timer.ms),[500,2500]);
 run();assert.deepEqual(reads,['room-ops','room-ops']);
 assert.equal(follow.room({ops:[['ch/3/g/2','1']],own:true}),false);
 assert.equal(follow.room({ops:[['ch/3/g/2','1']],own:true,local:true}),false);
 assert.equal(follow.room({ops:[['ch/3/g/2','1']],refused:true}),false);
 assert.equal(follow.room({ops:[['mx/1/vol',.5],['ch/3/name','Kick']]}),false);
 assert.equal(follow.room({reset:true}),true,'after a gap, ops were missed');run();assert.equal(reads.at(-1),'room-rejoined');
 assert.equal(follow.hostUpdated(),true);run();assert.equal(reads.at(-1),'project-updated');
 active=false;assert.equal(follow.room({ops:[['ch/3/g/2','1']]}),false);assert.equal(follow.hostUpdated(),false);
});

test('the engine\'s interactive socket is opened again after it drops, and the project is read once it is back',async()=>{
 const {CloudEngine}=await import('./cloud-engine.js');
 const timers=[],calls=[];
 const engine={ready:true,loading:false,projectId:'p1',session:{closed:false,trackId:'t1'},interactive:{ready:false},interactiveLater:(fn,ms)=>{timers.push({fn,ms});return timers.length;},
  connectInteractive(){calls.push('connect');return Promise.resolve();},scheduleInteractiveRefresh(changed){calls.push(`refresh:${changed}`);}};
 const status=state=>CloudEngine.prototype.interactiveStatus.call(engine,state);
 status({status:'ready'});assert.deepEqual(calls,[],'the first connection needs no extra read');
 status({status:'closed',errorCode:'interactive_closed'});status({status:'closed',errorCode:'interactive_scope_changed'});
 assert.equal(timers.length,0,'this page\'s own close and a project change are not undone');
 status({status:'disconnected',errorCode:'interactive_disconnected'});status({status:'disconnected',errorCode:'interactive_disconnected'});
 assert.deepEqual(timers.map(timer=>timer.ms),[1000],'one reconnect at a time');
 timers.shift().fn();assert.deepEqual(calls,['connect']);
 status({status:'error',errorCode:'interactive_connect_failed'});assert.deepEqual(timers.map(timer=>timer.ms),[2000],'a failed attempt backs off');
 timers.shift().fn();status({status:'ready'});
 assert.deepEqual(calls,['connect','connect','refresh:true'],'patches were missed while it was down');
 engine.ready=false;status({status:'disconnected'});assert.equal(timers.length,0);
});

const never=new Promise(()=>{});
const WELCOME={type:'welcome',peerId:'web-dev',role:'editor',peers:[],state:{}};
/** `() => 'pending' | 'joined' | the error's code` of a join, heard from the start. */
const followed=promise=>{let value='pending';promise.then(()=>{value='joined';},error=>{value=error.code;});return async()=>{await tick();await tick();return value;};};

test('a silent handshake times out and a late welcome cannot revive it',async()=>{
 const r=clientRig(),joining=r.room.join();await tick();
 const stalled=r.sockets.at(-1);stalled.open();
 assert.deepEqual(r.live().map(timer=>timer.ms),[JOIN_STEP_MS]);
 await r.fire();
 assert.equal(stalled.closed.reason,'welcome_timeout');
 await r.fire();const current=r.sockets.at(-1);
 assert.notEqual(current,stalled);
 current.open();current.frame({...WELCOME,state:{tempo:110}});
 await joining;stalled.frame({...WELCOME,state:{tempo:120}});
 assert.equal(r.room.state().tempo,110);assert.deepEqual(r.live(),[],'a welcome ends the limit');r.room.leave();
});
test('leaving during a handshake settles the caller and prevents retry',async()=>{
 const r=clientRig(),joining=followed(r.room.join());await tick();
 r.room.leave();assert.equal(await joining(),'superseded');
 assert.equal(r.sockets[0].closed.reason,'leave');
 await r.fire();assert.equal(r.sockets.length,1);
});
test('a ticket, or the address of the room, that never comes fails the join; a late one opens nothing',async()=>{
 for(const part of ['ticketHeld','origin']){
  let release;const late=new Promise(resolve=>{release=resolve;}),r=clientRig({[part]:()=>late}),joining=r.room.join(),outcome=followed(joining);
  assert.equal(await outcome(),'pending');assert.deepEqual(r.live().map(timer=>timer.ms),[JOIN_STEP_MS],part);
  await r.fire();await assert.rejects(joining,error=>error.code==='ticket_timeout'&&!error.fatal);
  release('https://example.invalid');await tick();await tick();
  assert.equal(r.sockets.length,0,part);assert.equal(r.room.selfId(),null);assert.deepEqual(r.live(),[]);
 }
});
test('leaving before the ticket is there, or between two attempts, is told and joins nothing',async()=>{
 let release;const late=new Promise(resolve=>{release=resolve;}),early=clientRig({ticketHeld:()=>late}),first=followed(early.room.join());await tick();
 early.room.leave();assert.equal(await first(),'superseded','at once, not when the ticket comes');
 release();await tick();await tick();assert.equal(early.sockets.length,0);
 const r=clientRig(),joining=followed(r.room.join());await tick();r.sockets[0].drop();await tick();await tick();
 assert.deepEqual(r.live().map(timer=>timer.ms),[1000]);r.room.leave();
 await r.fire();assert.equal(await joining(),'superseded');assert.equal(r.posts,1);assert.equal(r.sockets.length,1);
});
test('a join after leaving a stalled one is its own: the old one takes neither its room nor its reconnect',async()=>{
 const r=clientRig({ticketHeld:n=>n===1?never:null}),old=followed(r.room.join());await tick();
 r.room.leave();const joining=r.room.join();assert.equal(await old(),'superseded');
 const ws=r.sockets.at(-1);ws.open();ws.frame(WELCOME);await joining;
 r.advance(60_000);ws.drop();assert.deepEqual(r.live().map(timer=>timer.ms),[0],'still held');
 await r.fire();assert.equal(r.sockets.length,2);
});
test('two callers of one join that timed out: when one leaves, the room the other has joined since stays',async()=>{
 const r=clientRig({ticketHeld:n=>n===1?never:null}),one=followed(r.room.join()),two=followed(r.room.join());await tick();
 assert.equal(r.posts,1);await r.fire();
 assert.deepEqual([await one(),await two()],['ticket_timeout','ticket_timeout']);
 const ws=await r.joined();r.room.leave();
 assert.equal(ws.closed,undefined);assert.equal(r.room.sendOps([['tempo',120]]),true);
});
test('a reconnect that gets no answer is tried again, and the caller hears why',async()=>{
 let silent=false;const r=clientRig({ticketHeld:()=>silent?never:null}),states=[];r.room.onState(s=>states.push(s));
 const ws=await r.joined();r.advance(60_000);ws.drop();await r.fire();
 r.sockets.at(-1).open();await r.fire();
 assert.deepEqual([states.at(-1).joined,states.at(-1).retrying,states.at(-1).error],[false,true,'welcome_timeout']);assert.deepEqual(r.live().map(timer=>timer.ms),[1000]);
 silent=true;await r.fire();await r.fire();
 assert.deepEqual([states.at(-1).retrying,states.at(-1).error],[true,'ticket_timeout']);assert.deepEqual(r.live().map(timer=>timer.ms),[2000]);
 silent=false;await r.fire();const last=r.sockets.at(-1);last.open();last.frame(WELCOME);
 assert.equal(states.at(-1).joined,true);
});
test('a join while the room is being reconnected takes over from it, and hands back when it fails',async()=>{
 let silent=false;const r=clientRig({ticketHeld:()=>silent?never:null});
 // A reconnect that is due does not replace the join under way.
 const ws=await r.joined();r.advance(60_000);ws.drop();silent=true;
 const second=followed(r.room.join());await tick();assert.deepEqual(r.live().map(timer=>timer.ms),[JOIN_STEP_MS]);
 await r.fire();assert.equal(await second(),'ticket_timeout');
 assert.deepEqual(r.live().map(timer=>timer.ms),[1000],'the first caller still holds the room');
 // A reconnect in its handshake is closed, so this page is in the room once.
 silent=false;await r.fire();const stalled=r.sockets.at(-1);stalled.open();
 const third=r.room.join();await tick();const current=r.sockets.at(-1);
 assert.notEqual(current,stalled);assert.equal(stalled.closed.reason,'leave');
 current.open();current.frame(WELCOME);await third;assert.equal(r.sockets.filter(item=>!item.closed&&item.readyState===1).length,1);
});
