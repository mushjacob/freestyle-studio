/** Cursor dots shared through an FL Studio session's room (fl-cursors.js). */
import test from 'node:test';
import assert from 'node:assert/strict';
import {cursorSignal,cursorFromSignal,cursorPlace,cursorHue,cursorFraction,playlistCursor,pianoCursor,panelCursor,CursorSender,RemoteCursors,fractionInRect,installFlCursors,CURSOR_EXPIRE_MS} from './fl-cursors.js';

test('positions are the desktop’s: the FL window, the place in it and the musical position',()=>{
 assert.deepEqual(playlistCursor({x:.41237,y:.3,track:3,tick:7680.4}),{d:'fl',w:'playlist',x:.4124,y:.3,tr:3,t:7680});
 assert.deepEqual(playlistCursor({x:.1,y:.05}),{d:'fl',w:'playlist',x:.1,y:.05}); // over the title bar: the place only
 assert.deepEqual(pianoCursor({x:.5,y:.2,channel:4,pattern:1,pitch:60,tick:96}),{d:'fl',w:'piano',x:.5,y:.2,ch:4,p:1,k:60,t:96});
 assert.deepEqual(pianoCursor({x:.5,y:.2,channel:4,pattern:1}),{d:'fl',w:'piano',x:.5,y:.2,ch:4,p:1});
 assert.deepEqual(panelCursor('rack',{x:.3,y:.6}),{d:'fl',w:'rack',x:.3,y:.6});assert.deepEqual(panelCursor('mixer',{x:1.4,y:-1}),{d:'fl',w:'mixer',x:1,y:0});
 assert.equal(panelCursor('browser',{x:.1,y:.1}),null);assert.equal(playlistCursor({}),null);
 assert.equal(cursorFraction(.123456),.1235);
});

test('the room signal carries the position, null when the pointer is gone',()=>{
 const c={d:'fl',w:'playlist',tr:3,t:7680};
 assert.deepEqual(cursorSignal(c),{cursor:{v:1,c}});assert.deepEqual(cursorSignal(null),{cursor:{v:1,c:null}});
 assert.equal(cursorFromSignal(cursorSignal(c)),c);assert.equal(cursorFromSignal(cursorSignal(null)),null);
 // Not a cursor signal, another version, another DAW's position, an unknown window, nothing to place, too big.
 for(const data of [{mirror:{}},{cursor:{v:2,c}},{cursor:{v:1}},{cursor:{v:1,c:{d:'logic',w:'tracks',tk:'a',t:1}}},{cursor:{v:1,c:{d:'fl',w:'browser',x:.1,y:.1}}},{cursor:{v:1,c:{d:'fl',w:'playlist'}}},{cursor:{v:1,c:{d:'fl',w:'rack',x:.1,y:.1,pad:'x'.repeat(600)}}},null,'cursor'])assert.equal(cursorFromSignal(data),undefined);
});

test('a reader places by the musical fields when complete, by the window otherwise',()=>{
 assert.deepEqual(cursorPlace({d:'fl',w:'playlist',x:.4,y:.3,tr:3,t:7680}),{by:'grid',w:'playlist',track:3,tick:7680});
 assert.deepEqual(cursorPlace({d:'fl',w:'playlist',x:.4,y:.3,tr:3}),{by:'window',w:'playlist',x:.4,y:.3});
 assert.deepEqual(cursorPlace({d:'fl',w:'piano',ch:4,k:60,t:96}),{by:'grid',w:'piano',channel:4,pattern:null,pitch:60,tick:96});
 assert.deepEqual(cursorPlace({d:'fl',w:'mixer',x:.2,y:.9}),{by:'window',w:'mixer',x:.2,y:.9});
 assert.equal(cursorPlace({d:'fl',w:'mixer',x:1.2,y:.9}),null);
});

test('a member’s hue is the desktop’s hash of the peer id',()=>{
 // FNV-1a 32-bit: "a" -> 0xe40c292c, "foobar" -> 0xbf9cf968.
 assert.equal(cursorHue('a'),0xe40c292c%360);assert.equal(cursorHue('foobar'),0xbf9cf968%360);assert.equal(cursorHue(''),2166136261%360);
});

test('the sender sends a moving pointer at most ten times a second, a still one every second, and "gone" once',()=>{
 const sender=new CursorSender(),a={d:'fl',w:'rack',x:.1,y:.1},b={d:'fl',w:'rack',x:.2,y:.1};
 assert.equal(sender.due(0),null); // never pointed
 sender.point(a);assert.deepEqual(sender.due(1000),{position:a});assert.equal(sender.due(1050),null);
 sender.point(b);assert.equal(sender.due(1060),null);assert.deepEqual(sender.due(1100),{position:b});
 assert.equal(sender.due(1900),null);assert.deepEqual(sender.due(2100),{position:b}); // still: repeated
 sender.point(null);assert.deepEqual(sender.due(2300),{position:null});assert.equal(sender.due(5000),null);
 sender.point(a);assert.deepEqual(sender.due(5000),{position:a});sender.reset();assert.deepEqual(sender.due(5001),{position:a});
});

test('a position not repeated for three seconds is gone',()=>{
 const remotes=new RemoteCursors(),c={d:'fl',w:'rack',x:.1,y:.1};
 remotes.receive('mac-b',c,0);remotes.receive('mac-a',{d:'fl',w:'playlist',tr:1,t:0},1000);remotes.receive('mac-c',{d:'fl',w:'playlist'},1000);
 assert.deepEqual(remotes.list(1500).map(item=>item.id),['mac-a','mac-b']);
 assert.deepEqual(remotes.list(CURSOR_EXPIRE_MS).map(item=>item.id),['mac-a']);
 remotes.receive('mac-a',null,3100);assert.deepEqual(remotes.list(3100),[]);
});

test('fractionInRect',()=>{
 assert.deepEqual(fractionInRect(150,60,{left:100,top:50,width:200,height:100}),{x:.25,y:.1});
 assert.equal(fractionInRect(99,60,{left:100,top:50,width:200,height:100}),null);assert.equal(fractionInRect(1,1,null),null);
});

// A page with a Playlist (two tracks, 30 px per bar, beat 0 at x=200) and a Piano roll, and a room with one desktop member.
function page(){
 const rect=(left,top,width,height)=>({left,top,width,height,right:left+width,bottom:top+height});
 const node=(box,extra={})=>({classList:{contains:()=>false},isConnected:true,getBoundingClientRect:()=>box,contains(other){return other===this||other?.within?.includes(this)===true;},...extra});
 const playlist=node(rect(100,100,800,300)),scroll=node(rect(100,130,800,270)),grids=[0,1].map(track=>node(rect(200,140+track*80,700,80),{dataset:{track:String(track)}}));
 const piano=node(rect(100,450,800,300)),pianoGrid=node(rect(180,480,720,270)),rack=node(rect(950,100,300,200)),mixer=node(rect(950,400,300,200),{classList:{contains:name=>name==='hidden'}});
 const over=(panel,grid)=>({within:[panel,...(grid?[grid]:[])],closest:selector=>selector==='.lane-grid'&&grids.includes(grid)?grid:null});
 const listeners=new Map(),appended=[],made=()=>({style:{},dataset:{},children:[],append(...kids){this.children.push(...kids);for(const kid of kids)kid.parent=this;},remove(){this.removed=true;if(this.parent)this.parent.children=this.parent.children.filter(kid=>kid!==this);},setAttribute(){},get lastChild(){return this.children[this.children.length-1];},textContent:''});
 const doc={createElement:made,body:{append:el=>appended.push(el)},addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name),defaultView:null};
 const sent=[],signalListeners=new Set();let held=0;
 const room={join:async()=>{held++;return{peerId:'web-me'};},leave:()=>{held--;},peers:()=>[{id:'web-me',name:'Me'},{id:'mac-a',name:'Ada'}],sendSignal:(to,data)=>{sent.push([to,data]);return true;},onSignal:cb=>{signalListeners.add(cb);return()=>signalListeners.delete(cb);}};
 let time=10_000,active=true,tick=null;
 const cursors=installFlCursors({getRoom:()=>room,isActive:()=>active,getPpq:()=>96,document:doc,now:()=>time,setInterval:fn=>{tick=fn;return 1;},clearInterval:()=>{tick=null;},
  panels:{playlist:()=>playlist,piano:()=>piano,rack:()=>rack,mixer:()=>mixer},
  playlist:{grids:()=>grids,origin:grid=>grid.getBoundingClientRect().left,barWidth:()=>30,viewport:()=>scroll},
  piano:{grid:()=>pianoGrid,viewport:()=>piano,barWidth:()=>120,rowHeight:()=>10,pitches:128,channel:()=>4,pattern:()=>2}});
 return{cursors,room,sent,listeners,appended,over,playlist,grids,piano,pianoGrid,rack,mixer,signal:(from,data)=>{for(const cb of signalListeners)cb(from,data);},advance:ms=>{time+=ms;},run:()=>tick?.(),setActive:value=>{active=value;},held:()=>held,ticking:()=>!!tick};
}

test('the page sends where it points to every other member and withdraws it when it stops',async()=>{
 const p=page();p.cursors.sync();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(p.held(),1);
 // Track 2 (row 1), x = 200 + 45 px = 1.5 bars = 6 beats = tick 576.
 p.listeners.get('pointermove')({clientX:245,clientY:250,target:p.over(p.playlist,p.grids[1])});p.run();
 assert.deepEqual(p.sent,[['mac-a',{cursor:{v:1,c:{d:'fl',w:'playlist',x:.1813,y:.5,tr:2,t:576}}}]]);
 // Piano roll: 60 px = half a bar = 2 beats = tick 192; 55 px down = row 5 = pitch 122.
 p.advance(100);p.listeners.get('pointermove')({clientX:240,clientY:535,target:{within:[p.piano,p.pianoGrid],closest:()=>null}});p.run();
 assert.deepEqual(p.sent[1],['mac-a',{cursor:{v:1,c:{d:'fl',w:'piano',x:.175,y:.2833,ch:4,p:2,k:122,t:192}}}]);
 p.advance(100);p.listeners.get('pointermove')({clientX:1000,clientY:150,target:{within:[p.rack],closest:()=>null}});p.run();
 assert.deepEqual(p.sent[2][1].cursor.c,{d:'fl',w:'rack',x:.1667,y:.25});
 // Over nothing shared: gone, once.
 p.advance(100);p.listeners.get('pointermove')({clientX:5,clientY:5,target:{within:[],closest:()=>null}});p.run();p.advance(2000);p.run();
 assert.deepEqual(p.sent.slice(3),[['mac-a',{cursor:{v:1,c:null}}]]);
 // Leaving the session leaves the room hold and stops the timer.
 p.setActive(false);p.cursors.sync();assert.equal(p.held(),0);assert.equal(p.ticking(),false);
});

test('the others’ positions are drawn where this page shows that track, note or window',async()=>{
 const p=page();p.cursors.sync();await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(p.cursors.pointOf(cursorPlace({d:'fl',w:'playlist',tr:2,t:576})),{x:245,y:260});
 assert.equal(p.cursors.pointOf(cursorPlace({d:'fl',w:'playlist',tr:9,t:0})),null); // a track this page does not show
 assert.equal(p.cursors.pointOf(cursorPlace({d:'fl',w:'playlist',tr:1,t:96*4*40})),null); // scrolled out of sight
 assert.deepEqual(p.cursors.pointOf(cursorPlace({d:'fl',w:'piano',ch:4,p:2,k:122,t:192})),{x:240,y:535});
 assert.equal(p.cursors.pointOf(cursorPlace({d:'fl',w:'piano',ch:5,p:2,k:122,t:192})),null); // another channel's piano roll
 assert.equal(p.cursors.pointOf(cursorPlace({d:'fl',w:'piano',ch:4,p:3,k:122,t:192})),null); // another pattern
 assert.deepEqual(p.cursors.pointOf(cursorPlace({d:'fl',w:'rack',x:.5,y:.5})),{x:1100,y:200});
 assert.equal(p.cursors.pointOf(cursorPlace({d:'fl',w:'mixer',x:.5,y:.5})),null); // the Mixer is closed here
 p.signal('mac-a',{cursor:{v:1,c:{d:'fl',w:'rack',x:.5,y:.5}}});p.signal('web-me',{cursor:{v:1,c:{d:'fl',w:'rack',x:.1,y:.1}}});p.signal('mac-a',{mirror:{}});p.run();
 const layer=p.appended[0];assert.equal(layer.children.length,1);
 assert.equal(layer.children[0].dataset.peer,'mac-a');assert.equal(layer.children[0].style.transform,'translate(1100px,200px)');assert.equal(layer.children[0].lastChild.textContent,'Ada');
 p.advance(CURSOR_EXPIRE_MS);p.run();assert.equal(layer.children.length,0);
});

test('the page knows itself from host.dawRoom.selfId(): before join answers, and when join names another id',async()=>{
 const p=page();
 // The host shares one membership: join() never resolves here, and its answer would not be trusted over selfId().
 p.room.join=()=>new Promise(()=>{});p.room.selfId=()=>'web-host-id';
 p.room.peers=()=>[{id:'web-host-id',name:'Me'},{id:'web-me',name:'Other tab'},{id:'mac-a',name:'Ada'}];
 p.cursors.sync();await new Promise(resolve=>setImmediate(resolve));
 p.listeners.get('pointermove')({clientX:1000,clientY:150,target:{within:[p.rack],closest:()=>null}});p.run();
 assert.deepEqual(p.sent.map(([to])=>to),['web-me','mac-a']);
 // Its own echo is not drawn; another tab's position is.
 p.signal('web-host-id',{cursor:{v:1,c:{d:'fl',w:'rack',x:.5,y:.5}}});p.signal('web-me',{cursor:{v:1,c:{d:'fl',w:'rack',x:.5,y:.5}}});p.run();
 assert.deepEqual(p.appended[0].children.map(dot=>dot.dataset.peer),['web-me']);
 // A selfId() that is not a string yet falls back to what join() answered (nothing here): nobody is skipped.
 p.room.selfId=()=>null;p.sent.length=0;p.advance(100);p.listeners.get('pointermove')({clientX:1010,clientY:150,target:{within:[p.rack],closest:()=>null}});p.run();
 assert.deepEqual(p.sent.map(([to])=>to),['web-host-id','web-me','mac-a']);
});
