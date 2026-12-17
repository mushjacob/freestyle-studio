import test from 'node:test';
import assert from 'node:assert/strict';
import {MirrorNotes} from './mirror-notes.js';
import {installMirrorUi} from './mirror-ui.js';

test('a new streamer hears no held notes, repeats or delayed key-ups from the old streamer',()=>{
 const packets=[],timers=new Set();
 const notes=new MirrorNotes({send:(_,packet)=>packets.push(packet),now:()=>1,
  setTimeout:fn=>{timers.add(fn);return fn;},clearTimeout:fn=>timers.delete(fn)});
 const voice=notes.voice(2,64,.5);
 notes.reset();
 assert.deepEqual(packets.at(-1).h,[]);assert.equal(timers.size,0);
 packets.length=0;notes.voice(2,64,.9);voice.release();
 assert.equal(packets.length,1);assert.equal(packets[0].e.length,1);assert.deepEqual(packets[0].h,[[2,64]]);
});


test('unbound FL rack rows and pattern sources audition their own FL channel without a cloud lane',()=>{
 const calls=[],controller={canPlayNotes:true,noteChannel:{channel:9,name:'Other'},start:async()=>{},status:()=>({}),noteVoice(...args){calls.push(args);return {release(){}};}};
 const ui=installMirrorUi({host:{dawRoom:{join(){},available:true}},getProjectId:()=>'p',getProject:()=>({dawView:{daw:'fl'}}),createController:()=>controller});
 const sampler={name:'Clap',cloudSource:{rackId:'fl:0'}},unused={name:'Keys',binding:{kind:'fl-channel',channel:3}};
 assert.deepEqual(ui.noteBinding(sampler),{channel:0,name:'Clap'});
 ui.noteVoice(sampler,64,.7);ui.noteVoice(unused,60,.8);
 assert.deepEqual(calls,[[0,64,.7,'Clap'],[3,60,.8,'Keys']]);
 assert.equal(ui.noteVoice({name:'Unknown'},60,.5),null);
 controller.canPlayNotes=false;
 assert.equal(ui.noteBinding(unused),null);assert.equal(ui.noteVoice(sampler,64,.7),null);
});

test('hiding the view retires old key leases without disabling redundant release delivery',()=>{
 let now=0,timer;
 const sent=[],notes=new MirrorNotes({send:(_,packet)=>sent.push(packet),now:()=>now,
  setTimeout:fn=>timer=fn,clearTimeout:()=>{timer=null;}});
 const first=notes.voice(0,63,.8);
 now=430;notes.releaseAll();
 now=470;timer();
 assert.deepEqual(sent.at(-1).e.map(([seq,,,,velocity])=>[seq,velocity]),[[0,102],[1,0]]);
 const next=notes.voice(0,63,.8);
 const count=sent.length;
 first.release();
 assert.equal(sent.length,count);
 assert.deepEqual(sent.at(-1).h,[[0,63]]);
 next.release();
 assert.deepEqual(sent.at(-1).h,[]);
 assert.deepEqual(sent.at(-1).e.map(event=>event[4]),[102,0,102,0]);
 notes.dispose();
 assert.equal(timer,null);
});
