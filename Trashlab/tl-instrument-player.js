/** Turns pressed keys into notes for the Instrument tab: plain notes, Smart Chords with strum, the arpeggiator and sustain.
 * It owns every note it starts, so nothing can be left hanging. The sound itself is `startVoice` → {ready, release}. */
import {arpNotes,arpStepBeat,chordName,chordNotes,strumDelays} from './tl-music.js';

export const TRACK_DEFAULTS=Object.freeze({octave:3,mode:'keyboard',root:'C',scale:'chromatic',
 chords:Object.freeze({on:false,strum:0,engaged:true,spread:0,complexity:0,open:true,used:false}),arp:Object.freeze({on:false,style:'Up',rate:16,length:.5,swing:0,open:false})});
const STORE='trashlab-instrument-1',KEEP=300;
/** Each track's own settings, kept for the next visit. */
export class TrackSettings{
 constructor(storage){this.storage=storage;this.rows={};try{const rows=JSON.parse(storage?.getItem(STORE)||'{}');if(rows&&typeof rows==='object'&&!Array.isArray(rows))this.rows=rows;}catch{}}
 get(id,start={}){const row=this.rows[id]||{};return{...TRACK_DEFAULTS,...start,...row,chords:{...TRACK_DEFAULTS.chords,...row.chords},arp:{...TRACK_DEFAULTS.arp,...row.arp}};}
 set(id,patch){
  if(!id)return;const row=this.rows[id]||{},next={...row,...patch,...patch.chords?{chords:{...row.chords,...patch.chords}}:{},...patch.arp?{arp:{...row.arp,...patch.arp}}:{}};
  delete this.rows[id];this.rows[id]=next;for(const old of Object.keys(this.rows).slice(0,-KEEP))delete this.rows[old];
  try{this.storage?.setItem(STORE,JSON.stringify(this.rows));}catch{}
 }
}

export class InstrumentPlayer{
 /** settings() → one track's settings; clock() → {playing, beat, bpm}; onChange() after any key or note changes. */
 constructor({startVoice,settings,clock=()=>({playing:false,beat:0,bpm:120}),onChange=()=>{},onError=()=>{},later=(run,ms)=>setTimeout(run,ms),cancel=id=>clearTimeout(id),now=()=>performance.now(),random=Math.random}){
  Object.assign(this,{startVoice,settings,clock,onChange,onError,later,cancel,now,random});this.held=new Map();this.ringing=new Map();this.pedal=false;this.arp=null;this.arpVoices=new Map();
 }
 get chord(){for(const entry of [...this.held.values()].reverse())if(entry.chord&&!entry.done)return entry.chord;return'';}
 /** pitch → 'root' (a pressed key, or the arpeggiator's note) or 'chord' (added by Smart Chords). */
 lit(){const map=new Map();for(const entry of this.held.values()){if(!entry.done)for(const pitch of entry.voices.keys())if(!map.has(pitch))map.set(pitch,'chord');map.set(entry.pitch,'root');}for(const pitch of this.arpVoices.keys())map.set(pitch,'root');return map;}
 strike(voices,pitch,velocity){
  this.stop(this.ringing,pitch);this.stop(voices,pitch);let voice;try{voice=this.startVoice(pitch,velocity);}catch(error){this.onError(error);return;}
  voices.set(pitch,voice);Promise.resolve(voice?.ready).catch(error=>{if(voices.get(pitch)===voice){voices.delete(pitch);this.onChange();}this.onError(error);});
 }
 stop(voices,pitch){const voice=voices.get(pitch);if(!voice)return;voices.delete(pitch);try{voice.release?.();}catch(error){this.onError(error);}}
 /** End an entry's notes; while the pedal is down they ring on. */
 letGo(entry){
  for(const id of entry.timers)this.cancel(id);entry.timers.clear();
  for(const [pitch,voice]of [...entry.voices])if(this.pedal){entry.voices.delete(pitch);this.stop(this.ringing,pitch);this.ringing.set(pitch,voice);}else this.stop(entry.voices,pitch);
 }
 press(source,pitch,velocity=100/127){
  if(this.held.has(source)||!Number.isInteger(pitch)||pitch<0||pitch>127)return false;
  const settings=this.settings(),entry={pitch,velocity,notes:[pitch],voices:new Map(),timers:new Set(),chord:'',done:false};
  if(settings.chords.on){
   const options={root:settings.root,scale:settings.scale,complexity:settings.chords.complexity,spread:settings.chords.spread};
   for(const other of this.held.values())if(other.chord&&!other.done){other.done=true;this.letGo(other);}
   entry.notes=chordNotes(pitch,options);entry.chord=chordName(pitch,options);
  }
  this.held.set(source,entry);
  if(settings.arp.on)this.startArp();
  else{const delays=strumDelays(entry.notes.length,settings.chords.on?settings.chords.strum:0);entry.notes.forEach((note,index)=>{
   if(delays[index]<.001)return this.strike(entry.voices,note,velocity);
   const id=this.later(()=>{entry.timers.delete(id);this.strike(entry.voices,note,velocity);this.onChange();},delays[index]*1000);entry.timers.add(id);});}
  this.onChange();return true;
 }
 release(source){const entry=this.held.get(source);if(!entry)return false;this.held.delete(source);if(!entry.done)this.letGo(entry);if(!this.arpPitches().length)this.stopArp();this.onChange();return true;}
 sustain(down){if(this.pedal===!!down)return;this.pedal=!!down;if(!down)for(const pitch of [...this.ringing.keys()])this.stop(this.ringing,pitch);this.onChange();}
 releaseAll(){
  this.pedal=false;for(const entry of this.held.values())this.letGo(entry);this.held.clear();this.stopArp();
  for(const voices of [this.ringing,this.arpVoices])for(const pitch of [...voices.keys()])this.stop(voices,pitch);this.onChange();
 }

 /* ---- arpeggiator ---- */
 arpPitches(){return[...this.held.values()].filter(entry=>!entry.done).flatMap(entry=>entry.notes);}
 endArpNotes(){this.letGo({timers:new Set(),voices:this.arpVoices});}
 stopArp(){if(!this.arp)return;this.cancel(this.arp.timer);this.cancel(this.arp.gate);this.arp=null;this.endArpNotes();}
 startArp(){
  if(this.arp)return;const arp=this.arp={timer:null,gate:null,count:0,last:null,step:null,at:this.now()},{playing,beat,bpm}=this.clock();
  if(!playing){arp.step=0;return this.arpStep();}
  this.toGrid(arp,beat,-.02);this.waitFor(arp,(this.stepBeat(arp.step)-beat)*60000/bpm);
 }
 stepBeat(step){const {rate,swing}=this.settings().arp;return arpStepBeat(step,rate,swing);}
 /** The first step at or after a beat of the song. */
 toGrid(arp,beat,slack=0){const length=4/this.settings().arp.rate;let step=Math.max(0,Math.floor(beat/length)-1);while(this.stepBeat(step)<beat+slack)step++;arp.step=step;}
 waitFor(arp,ms){const wait=Math.max(0,ms);arp.at=this.now()+wait;arp.timer=this.later(()=>{if(this.arp===arp)this.arpStep();},wait);}
 arpStep(){
  const arp=this.arp,{style,length,rate}=this.settings().arp,pitches=this.arpPitches();if(!pitches.length)return this.stopArp();
  this.cancel(arp.gate);this.endArpNotes();const picks=arpNotes(pitches,style,arp.count++,{last:arp.last,random:this.random}),velocity=[...this.held.values()].at(-1).velocity;arp.last=picks[0];
  for(const pitch of picks)this.strike(this.arpVoices,pitch,velocity);
  const {playing,beat,bpm}=this.clock(),beatMs=60000/(bpm>0?bpm:120),from=this.stepBeat(arp.step);
  if(length<1)arp.gate=this.later(()=>{if(this.arp!==arp)return;this.endArpNotes();this.onChange();},Math.max(20,length*4/rate*beatMs));
  // Along with the song: always from its own position, so tempo changes, loops and jumps are followed.
  if(playing){const away=Math.abs(beat-from)>8/rate;if(away)this.toGrid(arp,beat,.01);else arp.step++;this.waitFor(arp,(this.stepBeat(arp.step)-beat)*beatMs);}
  else{const next=arp.at+(this.stepBeat(arp.step+1)-from)*beatMs;arp.step++;this.waitFor(arp,next-this.now());}
  this.onChange();
 }
}
