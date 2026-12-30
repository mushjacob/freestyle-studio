import test from 'node:test';
import assert from 'node:assert/strict';
import {InstrumentPlayer,TRACK_DEFAULTS,TrackSettings} from './tl-instrument-player.js';

/** A player on a hand-turned clock; `log` is what was heard: [ms, 'on'|'off', pitch]. */
function setup(patch={},clock=null){
 let time=0,id=0;const timers=new Map(),log=[],on=new Map(),settings={...TRACK_DEFAULTS,...patch,chords:{...TRACK_DEFAULTS.chords,...patch.chords},arp:{...TRACK_DEFAULTS.arp,...patch.arp}};
 const player=new InstrumentPlayer({settings:()=>settings,now:()=>time,later:(run,ms)=>{timers.set(++id,{at:time+ms,run});return id;},cancel:key=>timers.delete(key),clock:()=>clock?clock(time):{playing:false,beat:0,bpm:120},onError:error=>{throw error;},
  startVoice:pitch=>{assert.ok(!on.get(pitch),`${pitch} started twice`);on.set(pitch,true);log.push([Math.round(time),'on',pitch]);let done=false;return{ready:Promise.resolve(true),release(){assert.ok(!done);done=true;on.delete(pitch);log.push([Math.round(time),'off',pitch]);}};}});
 const run=ms=>{const end=time+ms;for(;;){const next=[...timers].filter(([,timer])=>timer.at<=end).sort((a,b)=>a[1].at-b[1].at||a[0]-b[0])[0];if(!next)break;timers.delete(next[0]);time=Math.max(time,next[1].at);next[1].run();}time=end;};
 return{player,log,on,run,settings,timers,starts:()=>log.filter(row=>row[1]==='on').map(([at,,pitch])=>[at,pitch])};
}

test('a key sounds while it is held, once',()=>{
 const {player,log,run,on}=setup();assert.equal(player.press('KeyA',60),true);assert.equal(player.press('KeyA',60),false);run(100);assert.deepEqual([...player.lit()],[[60,'root']]);player.release('KeyA');
 assert.deepEqual(log,[[0,'on',60],[100,'off',60]]);assert.equal(on.size,0);assert.equal(player.release('KeyA'),false);
});
test('sustain keeps released notes until the pedal is up, and a new hit restarts a ringing note',()=>{
 const {player,on,log}=setup();player.sustain(true);player.press('a',60);player.release('a');player.press('b',64);assert.equal(on.size,2);
 player.press('c',60);assert.deepEqual(log.slice(-2).map(row=>row.slice(1)),[['off',60],['on',60]]);player.release('b');player.sustain(false);assert.deepEqual([...on.keys()],[60]);player.release('c');assert.equal(on.size,0);
});
test('Smart Chords play the chord of the key; only its own key ends it, and a new key replaces it',()=>{
 const {player,on}=setup({scale:'major',chords:{on:true}});player.press('a',60);assert.deepEqual([...on.keys()],[60,64,67,72]);assert.equal(player.chord,'Cmaj');assert.equal(player.lit().get(60),'root');assert.equal(player.lit().get(64),'chord');
 player.press('b',62);assert.deepEqual([...on.keys()],[62,65,69,74]);assert.equal(player.chord,'Dm');player.release('a');assert.equal(on.size,4);player.release('b');assert.equal(on.size,0);assert.equal(player.chord,'');
});
test('strum plays the notes one after another; letting go early drops the rest',()=>{
 const {player,starts,run,on,timers}=setup({scale:'major',chords:{on:true,strum:1}});player.press('a',60);run(600);const all=starts();assert.deepEqual(all.map(row=>row[1]),[60,64,67,72]);assert.ok(all[3][0]>450&&all[3][0]<520);
 player.release('a');player.press('a',60);run(50);player.release('a');run(1000);assert.equal(on.size,0);assert.equal(timers.size,0);assert.equal(starts().length,5);
});
test('the arpeggiator runs at its rate, for its note length, and stops with the last key',()=>{
 const {player,log,starts,run,on,timers}=setup({arp:{on:true}});player.press('a',60);player.press('b',64);player.press('c',67);run(499);
 assert.deepEqual(starts(),[[0,60],[125,64],[250,67],[375,60]]);assert.deepEqual(log.find(row=>row[1]==='off'),[63,'off',60]);
 player.release('a');player.release('b');run(200);assert.equal(starts().at(-1)[1],67);player.release('c');assert.equal(on.size,0);assert.equal(timers.size,0);
});
test('with the song playing, arpeggio steps land on its grid, through a loop back',()=>{
 const beatAt=time=>(.3+time/500)%2,{player,starts,run}=setup({arp:{on:true,rate:8}},time=>({playing:true,beat:beatAt(time),bpm:120}));player.press('a',60);run(2600);
 const beats=starts().map(([at])=>beatAt(at));assert.ok(beats.length>=9);for(const beat of beats)assert.ok(Math.abs(beat*2-Math.round(beat*2))<.02,`beat ${beat}`);
});
test('the arpeggiator plays a Smart Chord',()=>{
 const {player,starts,run}=setup({scale:'major',chords:{on:true},arp:{on:true}});player.press('a',60);run(400);assert.deepEqual(starts().map(row=>row[1]),[60,64,67,72]);player.releaseAll();
});
test('a changed rate counts from the next step and never bursts',()=>{
 const {player,starts,run,settings}=setup({arp:{on:true}});player.press('a',60);run(1000);settings.arp={...settings.arp,rate:4};run(1000);const last=starts().slice(-2);assert.equal(last[1][0]-last[0][0],500);player.releaseAll();
});
test('releaseAll silences everything, whatever was going on',()=>{
 const {player,on,timers}=setup({scale:'major',chords:{on:true,strum:.5}});player.sustain(true);player.press('a',60);player.release('a');player.press('b',62);player.releaseAll();assert.equal(on.size,0);assert.equal(timers.size,0);assert.equal(player.pedal,false);assert.equal(player.lit().size,0);
});
test('a note Freestyle refuses is reported and no longer shown as playing',async()=>{
 const errors=[];const player=new InstrumentPlayer({settings:()=>TRACK_DEFAULTS,startVoice:()=>({ready:Promise.reject(new Error('no sound')),release(){}}),onError:error=>errors.push(error.message)});
 player.press('a',60);await new Promise(done=>setTimeout(done,0));assert.deepEqual(errors,['no sound']);assert.equal([...player.held.values()][0].voices.size,0);
});
test('settings are kept per track and survive a reload or broken storage',()=>{
 const data={},storage={getItem:key=>data[key]??null,setItem:(key,value)=>{data[key]=value;}};const first=new TrackSettings(storage);first.set('a',{octave:5,chords:{spread:.4}});first.set('a',{chords:{on:true}});
 const again=new TrackSettings(storage).get('a',{root:'F'});assert.equal(again.octave,5);assert.equal(again.root,'F');assert.deepEqual([again.chords.on,again.chords.spread,again.chords.open],[true,.4,true]);assert.equal(new TrackSettings(storage).get('b').octave,3);
 assert.equal(new TrackSettings({getItem:()=>'{broken'}).get('a').octave,3);for(let n=0;n<400;n++)first.set(`t${n}`,{octave:1});assert.equal(Object.keys(first.rows).length,300);
});
