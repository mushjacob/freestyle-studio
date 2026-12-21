/** The room as the transport authority while a desktop DAW member is in it (room-transport.js), and the standalone
 *  host's `sendTransport` (daw-room-client.js). */
import test from 'node:test';
import assert from 'node:assert/strict';
import {transportAuthorityRoom,roomTransportFrame,RoomTransportFollower,ROOM_TRANSPORT_PPQ} from './room-transport.js';
import {createDawRoom} from './daw-room-client.js';

const room=(peers,{self='web-1',sendTransport=()=>true,caps=['studio_transport']}={})=>({selfId:()=>self,peers:()=>peers,sendTransport,capabilities:()=>caps});

test('a synced desktop DAW member makes the room the transport authority',()=>{
 const fl={id:'mac-1',daw:'FL Studio',dawConnected:true};
 const r=room([{id:'web-1',daw:'Freestyle Studio',dawConnected:false},fl]);
 assert.equal(transportAuthorityRoom(r),r);
 assert.equal(transportAuthorityRoom(room([{id:'web-1',daw:'Freestyle Studio'},{id:'web-2',daw:'Freestyle Studio',dawConnected:true}])),null);
 assert.equal(transportAuthorityRoom(room([{...fl,dawConnected:false}])),null,'the DAW is not connected');
 assert.equal(transportAuthorityRoom(room([{...fl,unsynced:true}])),null,'an unsynced DAW does not follow');
 assert.equal(transportAuthorityRoom(room([fl],{self:null})),null,'not joined');
 assert.equal(transportAuthorityRoom({selfId:()=>'web-1',peers:()=>[fl]}),null,'a host without sendTransport');
 assert.equal(transportAuthorityRoom(null),null);
 assert.equal(transportAuthorityRoom(room([fl],{caps:[]})),null,'the server does not drive the engine from the room');
 assert.equal(transportAuthorityRoom({selfId:()=>'web-1',peers:()=>[fl],sendTransport:()=>true}),null,'a host without capabilities');
 assert.equal(transportAuthorityRoom(room([{id:'mac-2',daw:'Ableton Live',dawConnected:true}])),null,'Ableton keeps the page driving');
 assert.equal(transportAuthorityRoom(room([{id:'mac-3',daw:'Logic Pro',dawConnected:true}])),null,'Logic keeps the page driving');
});

test('frames: song plays from the beat in room ppq, a pattern from its start, mode names FL\'s loop mode',()=>{
 assert.deepEqual(roomTransportFrame('play',{mode:'song',beat:8.5}),{kind:'play',play:1,pos:8.5*ROOM_TRANSPORT_PPQ,ppq:96,mode:'song'});
 assert.deepEqual(roomTransportFrame('play',{mode:'pattern',beat:12}),{kind:'play',play:1,pos:0,ppq:96,mode:'pattern'});
 assert.deepEqual(roomTransportFrame('stop',{mode:'song',beat:-3}),{kind:'stop',play:0,pos:0,ppq:96,mode:'song'});
 assert.throws(()=>roomTransportFrame('beacon'));
});

test('own(): the button follows this page\'s own room Play / Stop at once, and roomPlaying remembers it',()=>{
 let now=0;const f=new RoomTransportFollower({now:()=>now});
 assert.equal(f.roomPlaying,null);
 f.own(true);assert.equal(f.lit(false),true);assert.equal(f.roomPlaying,true);
 now=100;assert.equal(f.lit(true),true);
 f.own(false);assert.equal(f.lit(true),false);assert.equal(f.roomPlaying,false);
 f.frame({from:'mac-1',kind:'play',play:1,pos:0,ppq:96});assert.equal(f.roomPlaying,true);
});

test('the standalone room sends this page\'s transport frames when joined, never as a viewer',async()=>{
 const sockets=[];
 class Socket{constructor(){this.readyState=0;this.sent=[];sockets.push(this);}send(text){this.sent.push(JSON.parse(text));}close(){this.readyState=3;}}
 const make=()=>createDawRoom({apiFetch:async()=>({ok:true,status:200,text:async()=>JSON.stringify({socket_ticket:'t',code:'ROOM'})}),
  getProjectId:()=>'p1',deviceId:()=>'dev',pageOrigin:()=>'http://localhost:1',freestyleOrigin:()=>'https://example.invalid',WebSocket:Socket,
  setTimeout:()=>({}),clearTimeout:()=>{},setInterval:()=>({}),clearInterval:()=>{},now:()=>1,onWake:()=>()=>{}});
 const join=async(r,role)=>{const joining=r.join();await new Promise(res=>setImmediate(res));const ws=sockets.at(-1);ws.readyState=1;ws.onopen?.();ws.onmessage?.({data:JSON.stringify({type:'welcome',peerId:'web-dev',role,peers:[],state:{}})});await joining;return ws;};
 const r=make();
 assert.equal(r.sendTransport({kind:'play'}),false);
 const ws=await join(r,'editor');
 assert.equal(r.sendTransport(roomTransportFrame('play',{mode:'pattern'})),true);
 assert.equal(r.sendTransport({kind:'stop',play:1}),false);
 assert.deepEqual(ws.sent.filter(f=>f.type==='transport'),[{type:'transport',kind:'play',play:1,pos:0,ppq:96,loop:0}]);
 const v=make();const vws=await join(v,'viewer');
 assert.equal(v.sendTransport({kind:'play'}),false);
 assert.equal(vws.sent.some(f=>f.type==='transport'),false);
});

test('a seek frame keeps the DAW rolling only when it rolls',()=>{
 assert.deepEqual(roomTransportFrame('seek',{beat:4,playing:true}),{kind:'seek',play:1,pos:384,ppq:96,mode:'song'});
 assert.equal(roomTransportFrame('seek',{beat:4}).play,0);
 assert.equal(roomTransportFrame('stop',{playing:true}).play,0);
});

test('FL Pattern mode on a relayed frame only counts with an FL member in the room',async()=>{
 const {roomHasFlMember}=await import('./room-transport.js');
 assert.equal(roomHasFlMember(room([{id:'mac-1',daw:'FL Studio',dawConnected:true}])),true);
 assert.equal(roomHasFlMember(room([{id:'mac-2',daw:'Ableton Live',dawConnected:true}])),false);
 assert.equal(roomHasFlMember(room([{id:'mac-1',daw:'FL Studio',dawConnected:true,unsynced:true}])),false);
 assert.equal(roomHasFlMember(null),false);
});
