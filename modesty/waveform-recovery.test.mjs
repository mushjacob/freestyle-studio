/** A waveform that was read while Freestyle was still finishing the take is read again by itself. */
import test from 'node:test';import assert from 'node:assert/strict';
import {WaveformRecovery,PLACEMENT_DIFFERS,sameLength,waveformLater} from './cloud-waveform-recovery.js';
const differs=()=>Object.assign(new Error('other values'),{code:PLACEMENT_DIFFERS});
test('it is read again after a pause or with the next project, until it fits; the next take gets all pauses again',async()=>{
 const timers=[],reads=[];let answers=[];const clip={id:'c',cloudId:'c'},w={getProject:()=>({audioClips:[clip]}),waveformView:{scope:()=>'p',paint(){},retry:async clip=>{reads.push(clip.id);const answer=answers.shift();if(answer){recovery.wait(clip);throw answer;}}}};
 const recovery=new WaveformRecovery(w,{timerFactory:(fn,ms)=>{timers.push([ms,fn]);return timers.length;},timerCancel(){}});
 for(let take=0;take<7;take++){
  timers.length=0;reads.length=0;answers=[differs()];recovery.wait(clip);assert.equal(recovery.pending(clip,differs()),true,'shown as loading, not as an error');assert.equal(timers.length,1);assert.equal(timers[0][0],1000,'take '+take);
  timers[0][1]();await recovery.retrying;assert.equal(reads.length,1);assert.equal(recovery.pending(clip,differs()),true);await recovery.signal('native-state');assert.equal(reads.length,2);assert.equal(recovery.pending(clip,differs()),false);
  if(timers[1])timers[1][1]();await recovery.retrying;
 }
});
test('other errors stay on screen with Retry',()=>{assert.equal(waveformLater(new Error('no')),false);assert.equal(waveformLater(Object.assign(new Error('cold'),{code:'target_not_loaded'})),true);});
test('a length that was rounded to the millisecond is the same length, a trim is not',()=>{assert.equal(sameLength(1.6186041666,1.619),true);assert.equal(sameLength(1.6162291666,1.616),true);assert.equal(sameLength(1.6186,1.62),false);});
