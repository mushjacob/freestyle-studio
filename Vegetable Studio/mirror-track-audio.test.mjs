/** FL's mix as a WebRTC audio track: stereo Opus in the answer, the named track in a primed element, the playhead
 *  from the receiver's statistics, `FA` packets dropped while it plays (mirror-track-audio.js, mirror-controller.js). */
import test from 'node:test';
import assert from 'node:assert/strict';
import {stereoOpusSdp,TrackClock,MirrorTrackAudio} from './mirror-track-audio.js';
import {MirrorController,mirrorChipText,mirrorChipTitle} from './mirror-controller.js';
import {playheadTick} from './mirror-timeline.js';
import {SOURCE_MIX,CUE_MARKER} from './daw-mirror-wire.js';

const near=(a,b,eps=1e-6)=>assert.ok(Math.abs(a-b)<eps,`${a} is not ${b}`);

test('the answer gets stereo Opus on the Opus fmtp line of audio sections only',()=>{
 const sdp=['v=0','m=audio 9 UDP/TLS/RTP/SAVPF 111 63','a=mid:0','a=rtpmap:111 opus/48000/2','a=fmtp:111 minptime=10;useinbandfec=1','a=rtpmap:63 red/48000/2','a=fmtp:63 111/111',
  'm=video 9 UDP/TLS/RTP/SAVPF 96','a=mid:1','a=rtpmap:96 VP8/90000','a=fmtp:96 x=1',''].join('\r\n');
 const out=stereoOpusSdp(sdp).split('\r\n');
 assert.equal(out[4],'a=fmtp:111 minptime=10;useinbandfec=1;stereo=1;sprop-stereo=1;maxplaybackrate=48000;maxaveragebitrate=510000');
 assert.equal(out[6],'a=fmtp:63 111/111');assert.equal(out[10],'a=fmtp:96 x=1');assert.equal(out.length,sdp.split('\r\n').length);
 // Already stereo (or stereo=0): one `stereo=1`, one `sprop-stereo=1`.
 assert.equal(stereoOpusSdp(stereoOpusSdp(sdp)),stereoOpusSdp(sdp));
 assert.match(stereoOpusSdp('m=audio 9 X 111\na=rtpmap:111 opus/48000/2\na=fmtp:111 stereo=0;sprop-stereo=0;usedtx=1\n'),/a=fmtp:111 usedtx=1;stereo=1;sprop-stereo=1;maxplaybackrate=48000;maxaveragebitrate=510000\n/);
});
test('an Opus section without fmtp gets one; an SDP without Opus is untouched',()=>{
 assert.equal(stereoOpusSdp('m=audio 9 X 111\na=rtpmap:111 opus/48000/2\na=mid:0\n'),'m=audio 9 X 111\na=rtpmap:111 opus/48000/2\na=fmtp:111 stereo=1;sprop-stereo=1;maxplaybackrate=48000;maxaveragebitrate=510000\na=mid:0\n');
 const plain='v=0\r\nm=audio 9 X 0\r\na=rtpmap:0 PCMU/8000\r\nm=application 9 X webrtc-datachannel\r\n';
 assert.equal(stereoOpusSdp(plain),plain);assert.equal(stereoOpusSdp(''),'');assert.equal(stereoOpusSdp(null),null);
});
test('two audio sections are both set',()=>{
 const out=stereoOpusSdp('m=audio 9 X 111\na=rtpmap:111 opus/48000/2\na=fmtp:111 a=1\nm=audio 9 X 109\na=rtpmap:109 opus/48000/2\na=fmtp:109 b=2\n');
 assert.match(out,/a=fmtp:111 a=1;stereo=1;sprop-stereo=1;maxplaybackrate=48000;maxaveragebitrate=510000\n/);assert.match(out,/a=fmtp:109 b=2;stereo=1;sprop-stereo=1;maxplaybackrate=48000;maxaveragebitrate=510000\n/);
});

// One poll: the sender report said `remoteWall` (streamer wall clock, ms) and arrived `age` ms before this poll.
const report=({statsNow,remoteWall,age,delay,emitted,out,samples,mid='2'})=>new Map([
 ['in',{id:'in',type:'inbound-rtp',kind:'audio',mid,remoteId:'ro',playoutId:'po',timestamp:statsNow,jitterBufferDelay:delay,jitterBufferEmittedCount:emitted}],
 ['ro',{id:'ro',type:'remote-outbound-rtp',kind:'audio',timestamp:statsNow-age,remoteTimestamp:remoteWall}],
 ['po',{id:'po',type:'media-playout',kind:'audio',timestamp:statsNow,totalPlayoutDelay:out,totalSamplesCount:samples}],
 ['v',{id:'v',type:'inbound-rtp',kind:'video',mid:'1',timestamp:statsNow,jitterBufferDelay:9,jitterBufferEmittedCount:1}],
]);
test('the playhead formula: remoteTimestamp + (now - timestamp) - jitter - playout, sessionMinusWall in seconds',()=>{
 const clock=new TrackClock();
 assert.equal(clock.sessionAt(0,0),null);
 // 48000 samples emitted with 4800 s of summed delay = 100 ms jitter buffer; playout 20 ms.
 assert.equal(clock.update(report({statsNow:1_700_000_500_000,remoteWall:1_700_000_000_000,age:300,delay:4800,emitted:48000,out:960,samples:48000}),{mid:'2',at:5000}),true);
 // At the poll: streamer wall = remote + 300 ms, minus 100 ms, minus 20 ms.
 near(clock.wallAt(5000),1_700_000_000_000+300-100-20);
 // 250 ms later on the page's clock.
 near(clock.wallAt(5250),1_700_000_000_000+300+250-120);
 // sessionMinusWall is seconds; the result is seconds on the clock of `pos.time`.
 near(clock.sessionAt(5250,1.5),1_700_000_000.43+1.5);
 // The playhead: `pos` at session time T says tick 960 at 120 bpm, 96 ppq; .5 s later the tick is 96 further.
 const audible=clock.sessionAt(5250,1.5);
 near(playheadTick({tick:960,ppq:96,bpm:120,playing:true,time:audible-.5},audible),960+96,1e-3);
});
test('jitter and playout follow each poll\'s new samples, smoothed (EWMA 0.15); another mid is not read',()=>{
 const clock=new TrackClock();
 clock.update(report({statsNow:1000,remoteWall:500_000,age:0,delay:4800,emitted:48000,out:960,samples:48000}),{mid:'2',at:0});
 near(clock.jitter,.1);near(clock.playout,.02);
 // 4800 new samples at 200 ms each: the estimate moves 15% of the way.
 clock.update(report({statsNow:1100,remoteWall:500_000,age:100,delay:4800+960,emitted:52800,out:960+96,samples:52800}),{mid:'2',at:100});
 near(clock.jitter,.1+(.2-.1)*.15);near(clock.playout,.02);
 // The same sender report 100 ms later gives the same streamer time for the same moment.
 near(clock.wallAt(100)+(clock.jitter+clock.playout)*1000,500_000+100);
 // No new samples: nothing moves.
 const before=clock.jitter;clock.update(report({statsNow:1200,remoteWall:500_000,age:200,delay:4800+960,emitted:52800,out:960+96,samples:52800}),{mid:'2',at:200});assert.equal(clock.jitter,before);
 assert.equal(new TrackClock().update(report({statsNow:1,remoteWall:5,age:0,delay:1,emitted:1,out:0,samples:1}),{mid:'7',at:0}),false);
});
test('before a sender report there is no time; without playout statistics the playout term is zero',()=>{
 const clock=new TrackClock();
 clock.update([{type:'inbound-rtp',kind:'audio',mid:'2',timestamp:10,jitterBufferDelay:5,jitterBufferEmittedCount:100}],{mid:'2',at:0});
 assert.equal(clock.known,false);assert.equal(clock.sessionAt(10,0),null);
 clock.update([{type:'inbound-rtp',kind:'audio',mid:'2',ssrc:9,timestamp:20,jitterBufferDelay:5,jitterBufferEmittedCount:100},{type:'remote-outbound-rtp',kind:'audio',ssrc:9,timestamp:20,remoteTimestamp:9000}],{mid:'2',at:10});
 near(clock.wallAt(10),9000-50);
});

// A page: one element, tracks, a manual interval.
function page({allowed=true}={}){
 const elements=[],timers=new Map();let nextTimer=1,now=0;
 const doc={body:{append:el=>{el.inDocument=true;}},createElement:tag=>{
  const listeners=new Map(),el={tag,paused:true,muted:false,volume:1,attrs:{},style:{},srcObject:null,plays:0,inDocument:false,
   setAttribute(k,v){this.attrs[k]=v;},addEventListener(type,fn){listeners.set(type,fn);},
   play(){this.plays++;if(!page.allowed(this))return Promise.reject(Object.assign(new Error('no gesture'),{name:'NotAllowedError'}));this.paused=false;return Promise.resolve();},
   pause(){this.paused=true;},remove(){this.inDocument=false;}};
  elements.push(el);return el;}};
 page.allowed=()=>allowed;
 const track=(kind='audio')=>{const listeners=new Map();return {kind,readyState:'live',muted:false,addEventListener(type,fn){listeners.set(type,fn);},removeEventListener(type){listeners.delete(type);},fire(type){listeners.get(type)?.();}};};
 return {doc,elements,track,timers,allow(value){allowed=value;},
  options:{document:doc,createStream:tracks=>({tracks}),now:()=>now,setInterval:(fn,ms)=>{const id=nextTimer++;timers.set(id,{fn,ms});return id;},clearInterval:id=>timers.delete(id),audioSession:{type:'auto'}},
  advance(ms){now+=ms;for(const t of [...timers.values()])t.fn();},get now(){return now;}};
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));

test('only the track the audio message names plays, in a hidden playsinline element',async()=>{
 const p=page(),playing=[],audio=new MirrorTrackAudio({...p.options,onPlaying:on=>playing.push(on)});
 const other=p.track(),named=p.track();
 audio.offer({mid:'1',track:other});
 assert.equal(audio.active,false);assert.equal(p.elements.length,0);
 audio.announce({mid:'3',sessionMinusWall:.25});
 assert.equal(audio.active,false);
 audio.offer({mid:'3',track:named});
 assert.equal(audio.active,true);
 const el=p.elements[0];
 assert.equal(el.tag,'video');assert.equal(el.playsInline,true);assert.equal(el.attrs.playsinline,'');assert.equal(el.inDocument,true);
 assert.deepEqual(el.srcObject.tracks,[named]);
 await settle();
 assert.equal(audio.playing,true);assert.deepEqual(playing,[true]);
 // The same message again (after every renegotiation) does not restart the element.
 const stream=el.srcObject;audio.announce({mid:'3',sessionMinusWall:.3});assert.equal(el.srcObject,stream);assert.equal(audio.sessionMinusWall,.3);
 // The track stops carrying sound (paused for a take's cue): not playing, still the named track.
 named.muted=true;named.fire('mute');assert.equal(audio.playing,false);assert.equal(audio.active,true);
 named.muted=false;named.fire('unmute');assert.equal(audio.playing,true);
 // No track any more: back to packets.
 audio.announce({mid:null});assert.equal(audio.active,false);assert.equal(audio.playing,false);assert.equal(p.timers.size,0);
});
test('without a gesture the element is blocked; the next gesture starts it',async()=>{
 const events=[],p=page({allowed:false}),audio=new MirrorTrackAudio({...p.options,onBlocked:value=>events.push(value)});
 audio.announce({mid:'0',sessionMinusWall:0});audio.offer({mid:'0',track:p.track()});
 await settle();
 assert.equal(audio.active,true);assert.equal(audio.playing,false);assert.equal(audio.blocked,true);
 assert.equal(events.at(-1),true);
 const status={state:'connected',hearing:false,blocked:true};
 assert.equal(mirrorChipText(status),'Click to hear FL Studio');
 assert.match(mirrorChipTitle(status),/Click here/);
 p.allow(true);audio.prime();await settle();
 assert.equal(events.at(-1),false);
 assert.equal(mirrorChipText({...status,blocked:false}),'Connected to FL Studio');
 assert.equal(audio.playing,true);assert.equal(p.options.audioSession.type,'playback');
});
test('a gesture before any track primes the element; the track then plays in the same element',async()=>{
 const p=page(),audio=new MirrorTrackAudio(p.options);
 audio.prime();await settle();
 assert.equal(p.elements.length,1);assert.deepEqual(p.elements[0].srcObject.tracks,[]);assert.equal(audio.active,false);assert.equal(audio.playing,false);
 const track=p.track();audio.offer({mid:'2',track});audio.announce({mid:'2',sessionMinusWall:0});await settle();
 assert.equal(p.elements.length,1);assert.deepEqual(p.elements[0].srcObject.tracks,[track]);assert.equal(audio.playing,true);
 // Hidden view: silent; volume follows the monitor's.
 audio.setOutputMuted(true);assert.equal(p.elements[0].muted,true);audio.setVolume(.4);assert.equal(p.elements[0].volume,.4);
 // The mirror dropped: the tracks are forgotten, the primed element stays.
 audio.reset();assert.equal(audio.active,false);assert.equal(p.elements[0].inDocument,true);
 audio.close();assert.equal(p.elements[0].inDocument,false);
 audio.offer({mid:'2',track});audio.announce({mid:'2'});assert.equal(audio.active,false);
});
test('the statistics are polled every 100 ms while the track is attached and give the session time',async()=>{
 const p=page();let polls=0;
 const audio=new MirrorTrackAudio({...p.options,getStats:()=>{polls++;return Promise.resolve(report({statsNow:10_000+p.now,remoteWall:2_000_000+p.now,age:0,delay:4800,emitted:48000,out:0,samples:48000,mid:'4'}));}});
 assert.equal(audio.audibleSourceTime(),null);
 audio.offer({mid:'4',track:p.track()});audio.announce({mid:'4',sessionMinusWall:-2});await settle();
 assert.equal(polls,1);assert.deepEqual([...p.timers.values()].map(t=>t.ms),[100]);
 near(audio.audibleSourceTime(),(2_000_000-100)/1000-2);
 p.advance(100);await settle();assert.equal(polls,2);
 near(audio.audibleSourceTime(),(2_000_100-100)/1000-2);
 p.advance(40);near(audio.audibleSourceTime(),(2_000_140-100)/1000-2,1e-3);
});

// The controller with a fake mirror, packet player and track player.
function rig(shown=true){
 const listeners=new Map(),pushed=[],calls=[];
 const mirror={connected:true,viewer:false,on(event,fn){listeners.set(event,fn);return()=>listeners.delete(event);},status:()=>({state:'connected',reason:null,streamer:{id:'mac',name:'Ana',daw:'FL Studio'}}),start:async()=>{},stop(){},sendRec:()=>false,sendNotesSignal:()=>false,sendMessage:()=>true,stats:()=>null};
 const player={ready:true,playing:false,push:bytes=>{pushed.push(bytes[0]);return true;},audibleSourceTime:()=>111,reset(){calls.push('player.reset');},setVolume(){},setOutputMuted(on){calls.push(`player.muted ${on}`);},resume:()=>Promise.resolve(),close(){},open:()=>Promise.resolve()};
 const track={active:false,playing:false,time:null,offered:[],announced:[],offer(t){this.offered.push(t);},announce(a){this.announced.push(a);},audibleSourceTime(){return this.time;},reset(){calls.push('track.reset');},setVolume(v){calls.push(`track.volume ${v}`);},setOutputMuted(on){calls.push(`track.muted ${on}`);},prime(){calls.push('track.prime');},close(){calls.push('track.close');}};
 const recorder={state:'idle',active:false,abort(){},receive(){},receiveState(){},stop(){}},notes={reset(){},releaseAll(){},dispose(){},voice:()=>null};
 const monitor={muted:null,setMirrorMuted(on){this.muted=on;}},windows=[];
 let clock=0;
 const controller=new MirrorController({room:{},shown,monitor,now:()=>clock,createMirror:()=>mirror,createPlayer:options=>{player.options=options;return player;},createTrackAudio:options=>{track.options=options;return track;},createRecorder:()=>recorder,createNotes:()=>notes,
  openWindow:()=>({setTrack(t){windows.push(t);},setTitle(){},close(){}})});
 return {controller,mirror,player,track,pushed,calls,monitor,windows,emit:(event,payload)=>listeners.get(event)?.(payload),tick(ms){clock+=ms;}};
}
test('controller: FA mix packets are dropped while the track plays, the cue still plays, and FA is the fallback',()=>{
 const r=rig(),mix=Uint8Array.of(SOURCE_MIX,1,2),cue=Uint8Array.of(CUE_MARKER,1,2);
 r.emit('audio',mix);assert.deepEqual(r.pushed,[SOURCE_MIX]);
 r.track.active=true;
 r.emit('audio',mix);r.emit('audio',cue);assert.deepEqual(r.pushed,[SOURCE_MIX,CUE_MARKER]);
 r.track.active=false;
 r.emit('audio',mix);assert.deepEqual(r.pushed,[SOURCE_MIX,CUE_MARKER,SOURCE_MIX]);
});
test('controller: audio tracks go to the track player, video tracks to the windows, the audio message names the mid',()=>{
 const r=rig(),audio={kind:'audio'},video={kind:'video'};
 r.emit('track',{mid:'3',kind:'audio',track:audio});r.emit('track',{mid:'1',kind:'video',track:video});
 assert.deepEqual(r.track.offered.map(t=>t.mid),['3']);
 r.emit('message',{t:'audio',mid:'3',codec:'opus',sampleRate:48000,channels:2,bitrate:192000,sessionMinusWall:.125});
 assert.deepEqual(r.track.announced,[{mid:'3',sessionMinusWall:.125}]);
 assert.equal(r.controller.status().audio,'packets');r.track.active=true;assert.equal(r.controller.status().audio,'track');
});
test('controller: the engine monitor is muted while the track is heard, and the playhead reads the track',()=>{
 const r=rig();
 r.emit('state');assert.equal(r.monitor.muted,null);
 r.track.active=true;r.track.playing=true;r.track.options.onPlaying(true);
 assert.equal(r.monitor.muted,true);assert.equal(r.controller.status().hearing,true);
 r.emit('message',{t:'pos',tick:960,ppq:96,playing:true,bpm:120,time:50});
 // The track says session time 50.5 s is at the speakers: half a second (one beat) past `pos`.
 r.track.time=50.5;
 near(r.controller.positionAt(0).beat,11,1e-6);
 // Before the first sender report the playhead runs from when `pos` arrived (never from the packet player's clock).
 r.track.time=null;r.controller.smoother.reset();r.tick(250);
 near(r.controller.positionAt(250).beat,10.5,1e-6);
 // Without a track the packets' anchors drive it.
 r.track.active=false;r.controller.smoother.reset();
 near(r.controller.positionAt(250).beat,10+(111-50)*2,1e-6);
 r.track.playing=false;r.track.options.onPlaying(false);assert.equal(r.monitor.muted,false);
});
test('controller: a gesture primes the element; hiding, volume, drop and stop reach the track player',()=>{
 const r=rig();
 r.controller.resume();r.controller.setShown(false);r.controller.setVolume(.5);r.emit('closed',{wasConnected:true});r.controller.stop();
 assert.deepEqual(r.calls.filter(c=>c.startsWith('track.')),['track.prime','track.muted true','track.volume 0.5','track.reset','track.close']);
});
test('a mirror created in a background view starts silent for both audio paths',()=>{
 const r=rig(false);
 assert.deepEqual(r.calls,['player.muted true','track.muted true']);
 r.controller.setShown(true);
 assert.deepEqual(r.calls.slice(-2),['player.muted false','track.muted false']);
});
test('mirror audio requests low latency with either supported receiver hint',()=>{
 const p=page(),audio=new MirrorTrackAudio(p.options);
 const receiver={jitterBufferTarget:null,playoutDelayHint:null};
 audio.offer({mid:'0',track:p.track(),receiver});
 assert.equal(receiver.jitterBufferTarget,5);assert.equal(receiver.playoutDelayHint,.005);
 const fallback={set jitterBufferTarget(value){throw new Error('unsupported');},playoutDelayHint:null};
 audio.offer({mid:'0',track:p.track(),receiver:fallback});
 assert.equal(fallback.playoutDelayHint,.005);
});
test('recording cue replaces the WebRTC mix and ending the cue restores it unless hidden',()=>{
 const r=rig();r.track.active=true;
 const cue=on=>{r.player.playing=on;r.player.cuePlaying=on;r.player.options.onPlaying(on);};
 cue(true);assert.equal(r.calls.at(-1),'track.muted true');
 cue(false);assert.equal(r.calls.at(-1),'track.muted false');
 cue(true);r.controller.setShown(false);cue(false);
 assert.equal(r.calls.at(-1),'track.muted true');
});

test('Default Studio receive limits replace every case and spacing variant, keeping unrelated parameters',()=>{
 const sdp='m=audio 9 X 111\na=rtpmap:111 opus/48000/2\na=fmtp:111 maxplaybackrate=16000;maxaveragebitrate=64000;MAXPLAYBACKRATE = 8000;maxAverageBitRate = 128000;STEREO=0;sprop-STEREO = 0;sprop-maxcapturerate=44100;minptime=10\n';
 const out=stereoOpusSdp(sdp);
 assert.equal(out,'m=audio 9 X 111\na=rtpmap:111 opus/48000/2\na=fmtp:111 sprop-maxcapturerate=44100;minptime=10;stereo=1;sprop-stereo=1;maxplaybackrate=48000;maxaveragebitrate=510000\n');
 assert.equal(stereoOpusSdp(out),out);
});
