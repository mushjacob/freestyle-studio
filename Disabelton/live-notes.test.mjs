// Live notes: every pressed key is played, once, in order, over whatever way is open.
import test from 'node:test';
import assert from 'node:assert/strict';
import {CloudInstrumentAudition,WAIT_MS,LATE_NOTE_MS,STALE_MS} from './cloud-instrument-audition.js';
import {TypingPianoAudition} from './typing-piano.js';

/** A studio with its own clock. `line`: 'open', 'away' (comes back after `opensIn` ms), 'dead' (never). */
function studio({line='open',opensIn=600,http=true,httpMs=400}={}){
 let now=1000,id=0;const timers=new Map(),sent=[],told=[],listeners={};
 const later=(fn,ms)=>{timers.set(++id,{fn,at:now+ms});return id;},cancel=key=>timers.delete(key),later_=ms=>new Promise(done=>later(done,ms));
 const open=()=>Object.assign(monitor,{projectId:'p',trackId:'t',peer:{connectionState:'connected'},control:{readyState:'open'},state:'connected',generation:monitor.generation+1});
 const away=()=>Object.assign(monitor,{control:{readyState:'closed'},state:'connecting'});
 const monitor={projectId:'p',trackId:'t',generation:1,state:'idle',peer:null,control:null,audio:{paused:false},starts:0,
  sendMidi(message){if(monitor.control?.readyState!=='open')throw new Error('closed');if(monitor.breaks){monitor.breaks=false;throw new Error('send failed');}sent.push({via:'channel',at:now,pitch:message.note,on:message.on,lane:message.laneId});return{event_id:String(++id),ack:message.ack};},
  allNotesOff:message=>sent.push({via:'channel',at:now,all:message.laneId}),sendControl(){},restoreAudibility(){monitor.audible=now;return true;},
  addEventListener:(type,run)=>(listeners[type]??=[]).push(run)};
 const engine={ready:true,loading:false,projectId:'p',loadVersion:1,selectedPattern:'one',heldNotes:new Map(),monitor,onStatus:message=>told.push(message),
  project:{channels:[{id:'keys',type:'instrument',laneId:'lane'}],cloud:{projectId:'p',rawProject:{lanes:[{id:'lane',pluginChain:[{position:0,pluginKey:'labs'}]}]}}},
  session:{projectId:'p',trackId:'t',contextVersion:1,rawState:{studioApi:http},async call(_name,{arguments:body}){const at=now;await later_(typeof httpMs==='function'?httpMs(body):httpMs);sent.push({via:'http',at,pitch:body.note,on:body.action==='note_on',lane:body.lane_id});return{response:{events:[{ok:true}]}};}},
  async ensureMonitorReady(){monitor.starts++;if(line==='dead')throw new Error('no route');await later_(opensIn);open();for(const run of listeners.state||[])run();return true;}};
 if(line==='open')open();else away();
 const keys=new CloudInstrumentAudition({engine,setTimeout:later,clearTimeout:cancel,now:()=>now}),channel=engine.project.channels[0];
 const settle=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
 const pass=async ms=>{const end=now+ms;await settle();for(;;){const next=[...timers].filter(([,timer])=>timer.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;timers.delete(next[0]);now=Math.max(now,next[1].at);next[1].fn();await settle();}now=end;await settle();};
 const chord=(...pitches)=>{const held=pitches.map(pitch=>keys.acquire(channel,pitch));return()=>held.forEach(voice=>voice.release());};
 return{engine,monitor,keys,channel,sent,told,pass,chord,open,away,setLine:value=>line=value,list:()=>sent.map(x=>x.all?`all ${x.all}`:`${x.pitch}${x.on?'+':'-'}`).join(' '),now:()=>now};
}

test('with the channel open a chord goes out inside the key event, without waiting for anything',()=>{
 const s=studio(),up=s.chord(48,52,55);assert.equal(s.list(),'48+ 52+ 55+');up();assert.equal(s.list(),'48+ 52+ 55+ 48- 52- 55-');assert.ok(s.sent.every(x=>x.at===1000&&x.lane==='lane'));
});
test('a chord pressed and let go while the connection is replaced is played when it is back',async()=>{
 const s=studio({line:'away'}),up=s.chord(48,52,55);await s.pass(240);up();assert.equal(s.sent.length,0);await s.pass(1000);
 assert.equal(s.list(),'48+ 52+ 55+ 48- 52- 55-');assert.equal(s.monitor.starts,1,'one connection for all of them');
 const on=s.sent[0].at,off=s.sent[3].at;assert.ok(on<=1000+640,`played as soon as the channel is open: ${on}`);assert.ok(off-on>=LATE_NOTE_MS-1&&off-on<=LATE_NOTE_MS+30,`held long enough to be heard: ${off-on}`);
});
test('several chords in the gap keep their order, and the next key is on time again',async()=>{
 const s=studio({line:'away'});for(const pitches of [[48,52],[50,53]]){const up=s.chord(...pitches);await s.pass(150);up();await s.pass(120);}
 await s.pass(1200);assert.equal(s.list(),'48+ 52+ 48- 52- 50+ 53+ 50- 53-');const at=s.now(),up=s.chord(60);assert.equal(s.sent.at(-1).at,at);up();
});
test('the same key twice in the gap: off comes before the second on',async()=>{
 const s=studio({line:'away'});for(let i=0;i<2;i++){const up=s.chord(48);await s.pass(100);up();await s.pass(60);}await s.pass(1500);assert.equal(s.list(),'48+ 48- 48+ 48-');
});
test('no connection at all: over HTTP, chords together, in order; nothing is left hanging',async()=>{
 const s=studio({line:'dead'}),up=s.chord(48,52,55);await s.pass(100);up();const next=s.chord(50);await s.pass(3000);next();await s.pass(3000);
 assert.equal(s.list(),'48+ 52+ 55+ 48- 52- 55- 50+ 50-');assert.ok(s.sent.every(x=>x.via==='http'));assert.equal(new Set(s.sent.slice(0,3).map(x=>x.at)).size,1,'the chord is sent at once');
});
test('a connection that takes too long does not hold the notes back',async()=>{
 const s=studio({line:'away',opensIn:4000});const up=s.chord(48);await s.pass(WAIT_MS+500);assert.equal(s.list(),'48+');assert.equal(s.sent[0].via,'http');up();await s.pass(500);assert.equal(s.list(),'48+ 48-');
 const late=s.chord(50);await s.pass(450);assert.equal(s.list(),'48+ 48- 50+','the next note goes over HTTP at once');late();await s.pass(5000);s.chord(52);assert.equal(s.sent.at(-1).via,'channel','back on the channel once it is open');
});
test('a note that fails on the open channel goes over HTTP; one the page may not send, too',async()=>{
 const s=studio();s.monitor.breaks=true;s.chord(48);await s.pass(1000);assert.deepEqual(s.sent.map(x=>[x.pitch,x.on]),[[48,true]]);
 const listen=studio();listen.monitor.controlGrant=()=>'read';listen.chord(48);await listen.pass(500);assert.equal(listen.sent[0].via,'http');assert.equal(listen.monitor.starts,0);
});
test('the answer to an HTTP note gets lost, or its note-off does: the note-off goes again, so nothing keeps sounding',async()=>{
 const s=studio({line:'dead'}),call=s.engine.session.call,fails=[];s.engine.session.call=async(name,args)=>{const result=await call(name,args);if(fails.shift())throw new Error('network');return result;};
 fails.push(true);s.chord(48);await s.pass(500);assert.equal(s.list(),'48+');await s.pass(1000);assert.equal(s.list(),'48+ 48-','it may sound: ended');await s.pass(9000);assert.equal(s.list(),'48+ 48-');
 const up=s.chord(50);await s.pass(600);fails.push(true,true);up();await s.pass(9000);assert.equal(s.list(),'48+ 48- 50+ 50- 50- 50-','sent again until it arrives, then no more');
 const again=s.chord(52);await s.pass(600);fails.push(true);again();await s.pass(450);const held=s.chord(52);await s.pass(8000);assert.equal(s.list().split(' ').slice(6).join(' '),'52+ 52- 52+','the key is down again: its voice is not ended');held();
});
test('a key struck while the note-off goes again is played after it, over the channel and over HTTP',async()=>{
 const slow=body=>body.action==='note_off'?700:100,lose=s=>{const call=s.engine.session.call;let lost=false;s.engine.session.call=async(name,args)=>{const result=await call(name,args);if(!lost&&args.arguments.action==='note_off'){lost=true;throw new Error('network');}return result;};};
 for(const back of [true,false]){
  const s=studio({line:'dead',httpMs:slow});lose(s);const up=s.chord(48);await s.pass(1000);assert.equal(s.list(),'48+');up();await s.pass(700);assert.equal(s.list(),'48+ 48-','its answer got lost');
  await s.pass(450);if(back){s.setLine('open');s.open();}const held=s.chord(48);await s.pass(1500);assert.equal(s.list(),'48+ 48- 48- 48+',back?'the channel is back':'HTTP only');assert.equal(s.sent.at(-1).via,back?'channel':'http');
  await s.pass(9000);assert.equal(s.list(),'48+ 48- 48- 48+','the key is held, so its note is');held();await s.pass(1000);assert.equal(s.list(),'48+ 48- 48- 48+ 48-');
 }
});
test('saves, reloads of the project, another pattern and a Stop on its way hold no note back',async()=>{
 for(const change of [s=>s.engine.loading=true,s=>s.engine.loadVersion++,s=>s.engine.session.contextVersion++,s=>s.engine.selectedPattern='two',s=>s.engine.audioPauseBarrier={done:false,promise:new Promise(()=>{})}]){
  const s=studio(),up=s.chord(48);change(s);const next=s.chord(50);up();next();assert.equal(s.list(),'48+ 50+ 48- 50-',String(change));}
});
test('after a Stop the sound opens when the engine has stopped, at the latest after 250 ms',async()=>{
 const s=studio();let stopped;s.engine.audioPauseBarrier={done:false,promise:new Promise(done=>stopped=done)};s.chord(48);assert.equal(s.monitor.audible,undefined);await s.pass(40);stopped();await s.pass(1);assert.ok(s.monitor.audible<=1041);
 const slow=studio();slow.engine.audioPauseBarrier={done:false,promise:new Promise(()=>{})};slow.chord(48);await slow.pass(300);assert.equal(slow.monitor.audible,1250);
});
test('another project: what waited is not played there',async()=>{
 const s=studio({line:'away'}),up=s.chord(48,52);s.engine.projectId='other';s.engine.session.projectId='other';up();await s.pass(3000);assert.equal(s.sent.length,0);assert.equal(s.engine.heldNotes.size,0);
});
test('Stop lets every key go and forgets what still waited',async()=>{
 const s=studio();s.chord(48,52);s.keys.releaseNotes();assert.equal(s.list(),'48+ 52+ all lane');assert.equal(s.engine.heldNotes.size,0);
 const waiting=studio({line:'away'});waiting.chord(48);waiting.keys.releaseNotes();await waiting.pass(3000);assert.equal(waiting.sent.length,0);
});
test('a voice held while the connection is replaced is let go over the new one',async()=>{
 const s=studio(),up=s.chord(48);s.away();up();await s.pass(1000);assert.equal(s.list(),'48+ 48-');
});
test('a chord that could not be played for seconds is left out',async()=>{
 const s=studio({line:'away',opensIn:STALE_MS+800,http:false}),up=s.chord(48);await s.pass(100);up();await s.pass(STALE_MS+3000);assert.equal(s.sent.length,0);
});
test('no way to the instrument: the key says so at once',async()=>{
 const s=studio({line:'dead',http:false}),voice=s.keys.acquire(s.channel,48);let error;voice.ready.catch(caught=>error=caught);await s.pass(100);assert.equal(error?.message,'no route');assert.equal(s.engine.heldNotes.size,0);
});
test('the connection that breaks while somebody plays is opened again without another key',async()=>{
 const s=studio(),up=s.chord(48);up();await s.pass(1000);s.monitor.peer={connectionState:'failed'};s.monitor.state='error';s.monitor.control={readyState:'closed'};s.keys.keepOpen();await s.pass(700);assert.equal(s.monitor.starts,1);
 const idle=studio();idle.monitor.peer={connectionState:'failed'};idle.keys.keepOpen();await idle.pass(700);assert.equal(idle.monitor.starts,0,'nobody plays');
});
test('two holders of one key: it ends with the last one',()=>{
 const s=studio(),a=s.keys.acquire(s.channel,60),b=s.keys.acquire(s.channel,60);assert.equal(s.list(),'60+');a.release();a.release();assert.equal(s.list(),'60+');b.release();assert.equal(s.list(),'60+ 60-');
});
test('a preview pulse ends by itself; taken over by a key it does not',async()=>{
 const s=studio();s.keys.noteOn(s.channel,60,.8,{preview:true});await s.pass(260);assert.equal(s.list(),'60+ 60-');
 const held=studio();held.keys.noteOn(held.channel,60,.8,{preview:true});held.keys.noteOn(held.channel,60);await held.pass(1000);assert.equal(held.list(),'60+');held.keys.noteOff(held.channel,60);assert.equal(held.list(),'60+ 60-');
});
test('a computer key whose key-up was lost plays again with the next press',()=>{
 const log=[],typing=new TypingPianoAudition({getChannel:()=>({}),startVoice:(_channel,pitch)=>{log.push(pitch+'+');return{ready:Promise.resolve(true),release:()=>log.push(pitch+'-')};},pitchFor:()=>48,keyFor:event=>event.code}),key={code:'KeyZ',key:'z'};
 typing.keyDown(key);typing.keyDown({...key,repeat:true});typing.keyDown(key);typing.keyUp(key);assert.deepEqual(log,['48+','48-','48+','48-']);
});
