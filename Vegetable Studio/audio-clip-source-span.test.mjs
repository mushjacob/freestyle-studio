/** An audio clip's saved span and the end of its source (playlist-edits.js, playlist-trim.js, cloud-session.js,
 * cloud-audio-history.js). Clip rows are stored at 6-decimal seconds: a 6.9149375 s source restored to full length
 * was stored as 6.914938 s, half a microsecond past the source, and the left trim then refused the clip. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {audioDurationWithinSource,audioSourceSeconds,AUDIO_SOURCE_TOLERANCE_SEC,computePlaylistGesture} from './playlist-edits.js';
import {trimPlaylistClipStart} from './playlist-trim.js';
import {normalizeCloudAudioClip,planAudioTimingBatch,storedClipSeconds} from './cloud-session.js';
import {captureAudioHistory} from './cloud-audio-history.js';

// The rig's clip: 80 BPM, source 6.9149375 s (304947.74 samples at 44.1 kHz), placed at bar 13.
const bpm=80,spb=60/bpm,SOURCE=6.9149375;
const row=(overrides={})=>({id:'clip-a',laneId:'lane-a',name:'Take Two',startMs:36000,durationSec:SOURCE,audioOffsetSec:0,sourceDurationSec:SOURCE,volume:1,muted:false,clipMuted:false,...overrides});
const clipOf=raw=>normalizeCloudAudioClip(raw,{},bpm,0);
const close=(a,b,eps=1e-9)=>assert.ok(Math.abs(a-b)<=eps,`${a} != ${b}`);

test('the tolerance is one sample at 44.1 kHz',()=>{assert.equal(AUDIO_SOURCE_TOLERANCE_SEC,1/44100);});

test('a full-length duration that rounds up past the source is saved as the largest 6-decimal value inside it',()=>{
 assert.equal(storedClipSeconds(SOURCE),6.914938,'the plain rounding is over the source');
 assert.equal(audioDurationWithinSource(SOURCE,0,SOURCE),6.914937);
 assert.ok(0+audioDurationWithinSource(SOURCE,0,SOURCE)<=SOURCE);
 // With a source offset: offset and duration are both stored at 6 decimals.
 const offset=1.2345675,duration=audioDurationWithinSource(SOURCE-offset,offset,SOURCE);
 assert.ok(storedClipSeconds(offset)+duration<=SOURCE,`${storedClipSeconds(offset)} + ${duration}`);close(duration,SOURCE-offset,1.5e-6);
 assert.equal(storedClipSeconds(duration),duration,'already a stored value');
});

test('every other duration is returned as given',()=>{
 assert.equal(audioDurationWithinSource(3,0,SOURCE),3);
 assert.equal(audioDurationWithinSource(6.5,.5,7),6.5,'exactly the whole source');
 assert.equal(audioDurationWithinSource(7,0,7),7);
 assert.equal(audioDurationWithinSource(3.1234567,0,SOURCE),3.1234567,'not rounded here');
 assert.equal(audioDurationWithinSource(SOURCE,0,null),SOURCE,'unknown source');
 assert.equal(audioDurationWithinSource(SOURCE,0,undefined),SOURCE);
 assert.equal(audioDurationWithinSource(8,0,SOURCE),8,'over by more than the tolerance: not a rounding artefact');
 assert.equal(audioDurationWithinSource(SOURCE+.001,0,SOURCE),SOURCE+.001);
 assert.equal(audioDurationWithinSource(NaN,0,SOURCE),NaN);
});

test('the source length is read from the clip row',()=>{
 assert.equal(audioSourceSeconds(row()),SOURCE);assert.equal(audioSourceSeconds({audioFullDurationSec:4}),4);assert.equal(audioSourceSeconds({effects:{timing:{audioFullDurationSec:5}}}),5);
 assert.equal(audioSourceSeconds({sourceDurationSec:null}),null);assert.equal(audioSourceSeconds({}),null);assert.equal(audioSourceSeconds(null),null);
});

test('left trim accepts a saved span half a microsecond over the source and trims from the source\'s end',()=>{
 const saved=clipOf(row({durationSec:6.914938}));
 assert.ok(saved.offset+saved.length>saved.sourceLength+1e-8,'the span the strict check refused');
 const next=trimPlaylistClipStart(saved,{deltaBeats:1,snapBeats:0,bpm});
 close(next.start,saved.start+1);close(next.offset,1);close(next.length,saved.sourceLength-1,1e-12);
 assert.ok(next.offset+next.length<=saved.sourceLength+1e-12,'the trimmed span ends at the source\'s end');
 // Nothing to do: the same object, as before.
 assert.equal(trimPlaylistClipStart(saved,{deltaBeats:0,snapBeats:0,bpm}),saved);
 assert.equal(trimPlaylistClipStart(saved,{deltaBeats:-1,snapBeats:0,bpm}),saved,'no source before offset 0');
});

test('a span over by more than one sample is still refused, and one inside the source trims exactly as before',()=>{
 const over=clipOf(row({durationSec:SOURCE+2/44100}));
 assert.throws(()=>trimPlaylistClipStart(over,{deltaBeats:1,snapBeats:0,bpm}),/exceeds its known source bounds/);
 assert.throws(()=>trimPlaylistClipStart(clipOf(row({durationSec:8})),{deltaBeats:1,snapBeats:0,bpm}),/exceeds its known source bounds/);
 const inside=clipOf(row({durationSec:6.914937})),next=trimPlaylistClipStart(inside,{deltaBeats:1,snapBeats:0,bpm});
 assert.equal(next.length,inside.length-1);assert.equal(next.offset,1);
 const exact={id:'a',start:2,length:4,offset:0,offsetKnown:true,sourceLength:4},trimmed=trimPlaylistClipStart(exact,{deltaBeats:1,snapBeats:0});
 assert.equal(trimmed.length,3);assert.equal(trimmed.offset,1);
 const noBounds={id:'a',start:2,length:4,offset:1,offsetKnown:true};assert.equal(trimPlaylistClipStart(noBounds,{deltaBeats:1,snapBeats:0}).length,3);
});

test('the round trip: right-trim in, back out to full length, then left trim',()=>{
 const full=clipOf(row({durationSec:6.914937}));
 const shorter=computePlaylistGesture(full,{deltaBeats:-4,snapBeats:0,resize:true,bpm});
 const savedShort=clipOf(row({durationSec:storedClipSeconds(shorter.length*spb)}));
 const restored=computePlaylistGesture(savedShort,{deltaBeats:40,snapBeats:0,resize:true,bpm});
 close(restored.length*spb,SOURCE,1e-12);
 // What the page sends for it, and what the server then holds.
 const duration=Math.max(.001,storedClipSeconds(audioDurationWithinSource(restored.length*spb,0,audioSourceSeconds(savedShort.cloudRaw))));
 assert.equal(duration,6.914937);assert.ok(duration<=SOURCE);
 const next=trimPlaylistClipStart(clipOf(row({durationSec:duration})),{deltaBeats:2,snapBeats:0,bpm});
 close(next.offset,2);close(next.length*spb,duration-2*spb,1e-9);
});

test('the history entry records the duration the session sends',()=>{
 const project=clips=>({bpm,audioClips:clips});
 const short=clipOf(row({durationSec:3.914937})),before=project([short]),next=project([{...short,length:short.sourceLength}]);
 const plan=captureAudioHistory(before,next);
 assert.equal(plan.kind,'audio');assert.equal(plan.wanted.duration_sec,6.914937);assert.equal(plan.wanted.audio_offset_sec,0);assert.equal(plan.wanted.start_ms,36000);
 const inner=captureAudioHistory(before,project([{...short,length:4}]));assert.equal(inner.wanted.duration_sec,3);
});

test('a batch of audio windows keeps each duration inside its source',()=>{
 const a=clipOf(row({durationSec:3.914937})),b=clipOf(row({id:'clip-b',startMs:48000,durationSec:3,sourceDurationSec:9}));
 const previous={bpm,cloud:{projectId:'p'},audioClips:[a,b]},next={bpm,cloud:{projectId:'p'},audioClips:[{...a,length:a.sourceLength},{...b,length:8}]};
 const plan=planAudioTimingBatch(previous,next);
 assert.ok(plan,'two changed windows are a batch');
 assert.equal(plan.ops[0].duration_sec,6.914937);assert.equal(plan.ops[1].duration_sec,6,'inside its source: as computed');
});
