/** A pattern picked in the page survives a room reconnect (fl-selection-intent.js): the welcome's older `pat/sel`
 *  must not move the page back unless the server had the pick and somebody changed it afterwards. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {FlSelectionIntent,flPatternInRoom} from './fl-selection-intent.js';
import {createFlRoom,flSelectedPattern,flSelectPatternOps} from './fl-room.js';
import {createDawRoom} from './daw-room-client.js';

const TAKE=5,PICK=1;

test('without a pick of its own the page follows the room, as before',()=>{
 const intent=new FlSelectionIntent();
 assert.deepEqual(intent.room({reset:true,selected:TAKE}),{follow:true,resend:null});
 assert.deepEqual(intent.room({ops:[['pat/sel',3]],own:false,selected:3}),{follow:true,resend:null});
 assert.deepEqual(intent.room({ops:[['mx/1/vol',.5]],own:false,selected:3}),{follow:false,resend:null});
});
test('a pick the server never echoed is sent again after a reconnect instead of being undone',()=>{
 const intent=new FlSelectionIntent();
 intent.choose(PICK,{sent:true});
 // The page's own optimistic write is not the server's word.
 assert.deepEqual(intent.room({ops:[['pat/sel',PICK]],own:true,local:true,selected:PICK}),{follow:false,resend:null});
 assert.equal(intent.pending,true);
 // The socket went away: nothing to compare with.
 assert.deepEqual(intent.room({reset:true,selected:null,canSend:false}),{follow:false,resend:null});
 // The welcome still names the take's pattern: the write was lost.
 assert.deepEqual(intent.room({reset:true,selected:TAKE}),{follow:false,resend:PICK});
 intent.resent(true);
 assert.deepEqual(intent.room({ops:[['pat/sel',PICK]],own:true,selected:PICK}),{follow:false,resend:null});
 assert.equal(intent.pending,false);
});
test('a pick made while the room could not send is published by the next welcome',()=>{
 const intent=new FlSelectionIntent();
 intent.choose(PICK,{sent:false});
 assert.deepEqual(intent.room({reset:true,selected:TAKE}),{follow:false,resend:PICK});
});
test('an echoed pick gives way to a later choice of somebody else, live or found after a reconnect',()=>{
 const live=new FlSelectionIntent();
 live.choose(PICK,{sent:true});live.room({ops:[['pat/sel',PICK]],own:true,selected:PICK});
 assert.deepEqual(live.room({ops:[['pat/sel',TAKE]],own:false,selected:TAKE}),{follow:true,resend:null});
 assert.equal(live.number,null);
 const away=new FlSelectionIntent();
 away.choose(PICK,{sent:true});away.room({ops:[['pat/sel',PICK]],own:true,selected:PICK});
 assert.deepEqual(away.room({reset:true,selected:TAKE}),{follow:true,resend:null});
 assert.equal(away.number,null);
 // Unconfirmed, a live choice of somebody else still wins: it is newer than the pick.
 const raced=new FlSelectionIntent();
 raced.choose(PICK,{sent:true});
 assert.deepEqual(raced.room({ops:[['pat/sel',TAKE]],own:false,selected:TAKE}),{follow:true,resend:null});
});
test('a welcome that already holds the pick confirms it',()=>{
 const intent=new FlSelectionIntent();
 intent.choose(PICK,{sent:true});
 assert.deepEqual(intent.room({reset:true,selected:PICK}),{follow:false,resend:null});
 assert.equal(intent.pending,false);
});

/** A server double for the standalone room client: every socket is recorded; `deliver` plays a server frame. */
function roomRig(){
 const sockets=[],timers=[];
 class Socket{constructor(url){this.url=url;this.readyState=0;this.sent=[];sockets.push(this);}
  send(text){this.sent.push(JSON.parse(text));}
  close(){this.readyState=3;}
  open(){this.readyState=1;this.onopen?.();}
  deliver(frame){this.onmessage?.({data:JSON.stringify(frame)});}
  drop(){this.readyState=3;this.onclose?.({code:1006});}}
 const host=createDawRoom({apiFetch:async()=>({ok:true,text:async()=>JSON.stringify({socket_ticket:'ticket-'+sockets.length,code:'ROOM01'})}),
  getProjectId:()=>'project-1',deviceId:()=>'device-1',pageOrigin:()=>'http://127.0.0.1',freestyleOrigin:()=>'https://example.invalid',WebSocket:Socket,
  setTimeout:(fn,ms)=>{timers.push(fn);return timers.length;},clearTimeout:()=>{},setInterval:()=>1,clearInterval:()=>{}});
 const settle=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
 return {host,sockets,timers,settle};
}
test('standalone room: a pattern picked into a dying socket is still selected after the reconnect',async()=>{
 const {host,sockets,timers,settle}=roomRig(),room=createFlRoom({getRoom:()=>host}),intent=new FlSelectionIntent();
 const followed=[];
 room.onChange(detail=>{
  if(!detail.reset&&!detail.ops?.some(op=>op[0]==='pat/sel'))return;
  const decision=intent.room({...detail,selected:room.canSend?flSelectedPattern(room.state()):null,canSend:room.canSend});
  if(decision.resend!=null){let ok=false;try{ok=room.send(flSelectPatternOps(decision.resend));}catch{}intent.resent(ok);}
  else if(decision.follow)followed.push(flSelectedPattern(room.state()));
 });
 const joining=room.start();await settle();
 sockets[0].open();sockets[0].deliver({type:'welcome',peerId:'web-device-1',role:'editor',peers:[],state:{'pat/sel':TAKE}});
 await joining;
 assert.deepEqual(followed.filter(n=>n!=null).at(-1),TAKE);
 // The person picks Pattern 1. The socket accepts the frame, but it never reaches the server.
 room.send(flSelectPatternOps(PICK));intent.choose(PICK,{sent:true});
 assert.equal(flSelectedPattern(room.state()),PICK);
 followed.length=0;
 sockets[0].drop();await settle();
 for(const fire of timers.splice(0))fire();await settle();
 assert.equal(sockets.length,2);
 sockets[1].open();sockets[1].deliver({type:'welcome',peerId:'web-device-1',role:'editor',peers:[],state:{'pat/sel':TAKE}});
 await settle();
 // Before: every reset meant "follow the room", which selected the take's pattern again.
 assert.deepEqual(followed.filter(n=>n!=null),[]);
 assert.deepEqual(sockets[1].sent.filter(frame=>frame.type==='ops').map(frame=>frame.ops),[[['pat/sel',PICK]]]);
 assert.equal(flSelectedPattern(room.state()),PICK);
 // The server's echo confirms it; a later pick of the FL member is followed again.
 sockets[1].deliver({type:'ops',from:'web-device-1',seq:7,ops:[['pat/sel',PICK]]});
 assert.equal(intent.pending,false);
 sockets[1].deliver({type:'ops',from:'desk-2',seq:8,ops:[['pat/sel',3]]});
 assert.deepEqual(followed,[3]);
});

// ---- a pattern made in the page: `pat/sel` after FL has the pattern (QA run 2026-12-20, B6) ----
test('a pattern made in the page is published once it has an FL number and the room names it, not before',()=>{
 const intent=new FlSelectionIntent();
 intent.wait();
 assert.equal(intent.awaiting,true);assert.equal(intent.pending,false);
 // Saved: Freestyle answered with number 8, but its `pat/8/name` has not reached the room, so FL has no pattern 8.
 assert.equal(intent.numbered({number:null,inRoom:false}),null);
 assert.equal(intent.numbered({number:8,inRoom:flPatternInRoom({'pat/7/name':'Seven'},8)}),null);
 // The room socket is down: nothing can be sent.
 assert.equal(intent.numbered({number:8,inRoom:true,canSend:false}),null);
 // The server's op arrived: now the pick goes out, and from here on it is an ordinary unconfirmed pick.
 const state={'pat/7/name':'Seven','pat/8/name':'Pattern 8'};
 assert.equal(intent.numbered({number:8,inRoom:flPatternInRoom(state,8)}),8);
 intent.choose(8,{sent:true});
 assert.equal(intent.awaiting,false);assert.equal(intent.pending,true);
 assert.equal(intent.numbered({number:8,inRoom:true}),null,'published once');
});
test('while its number is awaited the page stays on the new pattern: a welcome does not pull it back',()=>{
 const intent=new FlSelectionIntent();
 intent.wait();
 assert.deepEqual(intent.room({reset:true,selected:1,canSend:true}),{follow:false,resend:null});
 assert.equal(intent.awaiting,true);
 // Somebody else picks a pattern meanwhile: theirs is the room's, and nothing is owed any more.
 assert.deepEqual(intent.room({ops:[['pat/sel',3]],own:false}),{follow:true,resend:null});
 assert.equal(intent.awaiting,false);
 intent.wait();intent.clear();assert.equal(intent.awaiting,false);
});
test('the room names a pattern by its name or notes, unless it is marked deleted',()=>{
 assert.equal(flPatternInRoom({'pat/8/name':'Pattern 8'},8),true);
 assert.equal(flPatternInRoom({'pn/8/2/s-1':{}},8),true);
 assert.equal(flPatternInRoom({'pat/8/name':'Pattern 8','pat/8/del':1},8),false);
 assert.equal(flPatternInRoom({'pat/80/name':'x','pn/81/0/a':{}},8),false);
 assert.equal(flPatternInRoom(null,8),false);assert.equal(flPatternInRoom({},null),false);
});
