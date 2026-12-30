/** What the Instrument tab plays: keys, scales, Smart Chords and the arpeggiator. No page, no sound: plain functions on MIDI
 * pitches, so all of it can be tested. Octaves are named the common way: C4 is middle C (MIDI 60). */

/** Computer keys as steps above the first key: the home row is the white keys, the row above it the black ones. */
export const KEY_STEPS=Object.freeze({KeyA:0,KeyW:1,KeyS:2,KeyE:3,KeyD:4,KeyF:5,KeyT:6,KeyG:7,KeyY:8,KeyH:9,KeyU:10,KeyJ:11,KeyK:12,KeyO:13,KeyL:14,KeyP:15,Semicolon:16,Quote:17});
export const KEY_LABELS=Object.freeze({KeyA:'A',KeyW:'W',KeyS:'S',KeyE:'E',KeyD:'D',KeyF:'F',KeyT:'T',KeyG:'G',KeyY:'Y',KeyH:'H',KeyU:'U',KeyJ:'J',KeyK:'K',KeyO:'O',KeyL:'L',KeyP:'P',Semicolon:';',Quote:"'"});
/** On Smart Keys every key is white: the home row plays them in order, then the row above goes on. */
const ROW=['KeyA','KeyS','KeyD','KeyF','KeyG','KeyH','KeyJ','KeyK','KeyL','Semicolon','Quote'];
export const OCTAVES=Object.freeze({min:0,max:8,start:3});
export const firstPitch=octave=>(octave+1)*12;

export const ROOTS=Object.freeze(['C','C♯','D♭','D','D♯','E♭','E','F','F♯','G♭','G','G♯','A♭','A','A♯','B♭','B']);
const LETTER={C:0,D:2,E:4,F:5,G:7,A:9,B:11};
/** 0–11 for a note name written with ♯/♭ or #/b, or null. */
export function rootClass(name){const match=/^([A-G])([#♯b♭]?)$/.exec(String(name??'').trim());return match?(LETTER[match[1]]+(/[#♯]/.test(match[2])?1:match[2]?-1:0)+12)%12:null;}
export const SCALES=Object.freeze([
 Object.freeze({id:'chromatic',name:'Chromatic',steps:[0,1,2,3,4,5,6,7,8,9,10,11]}),
 Object.freeze({id:'major',name:'Major Scale',steps:[0,2,4,5,7,9,11]}),
 Object.freeze({id:'minor',name:'Minor Scale',steps:[0,2,3,5,7,8,10]}),
 Object.freeze({id:'major-pentatonic',name:'Major pentatonic',steps:[0,2,4,7,9]}),
 Object.freeze({id:'minor-pentatonic',name:'Minor pentatonic',steps:[0,3,5,7,10]}),
]);
export const scaleOf=id=>SCALES.find(scale=>scale.id===id)||SCALES[0];
export const inScale=(pitch,root,scaleId)=>scaleOf(scaleId).steps.includes(((pitch-rootClass(root))%12+12)%12);
const SHARP=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'],FLAT=['C','D♭','D','E♭','E','F','G♭','G','A♭','A','B♭','B'];
const flats=(root,scaleId)=>/♭|b$/.test(root)||(scaleId==='major'?root==='F':scaleId==='minor'&&['C','D','F','G'].includes(root));
export const pitchClassName=(pitch,root='C',scaleId='chromatic')=>(flats(root,scaleId)?FLAT:SHARP)[((pitch%12)+12)%12];
export const pitchName=(pitch,root,scaleId)=>`${pitchClassName(pitch,root,scaleId)}${Math.floor(pitch/12)-1}`;

export const isBlack=pitch=>[1,3,6,8,10].includes(((pitch%12)+12)%12);
/** The piano from the octave's C, as many white keys as fit: [{pitch,black,slot}] (`slot`: how many white keys are left of it). */
export function pianoKeys(octave,whites){const keys=[];let slot=0;for(let pitch=firstPitch(octave);pitch<=127&&slot<whites;pitch++){const black=isBlack(pitch);keys.push({pitch,black,slot});if(!black)slot++;}return keys.at(-1)?.black?keys.slice(0,-1):keys;}
/** Smart Keys: only the notes of the scale, two octaves and the top root, all white. */
export function smartKeys(octave,root,scaleId){const base=firstPitch(octave)+rootClass(root),steps=scaleOf(scaleId).steps,keys=[];for(const add of [0,12])for(const step of steps)keys.push(base+add+step);keys.push(base+24);return keys.filter(pitch=>pitch<=127).map((pitch,slot)=>({pitch,black:false,slot}));}
/** The pitch a computer key plays, or null. */
export function typedPitch(code,{octave,smart=null}){
 if(smart){const at=ROW.indexOf(code);return at<0?null:smart[at]?.pitch??null;}
 if(!Object.hasOwn(KEY_STEPS,code))return null;const pitch=firstPitch(octave)+KEY_STEPS[code];return pitch<=127?pitch:null;
}
export const smartKeyLabel=slot=>KEY_LABELS[ROW[slot]]??'';

/* ---- Smart Chords ---- */
const CHORDS={M:[0,4,7],m:[0,3,7],o:[0,3,6],M7:[0,4,7,11],m7:[0,3,7,10],7:[0,4,7,10],o7:[0,3,6,10],M9:[0,4,7,11,14],'M9#11':[0,4,7,11,14,18],m9:[0,3,7,10,14],m7b9:[0,3,7,10,13],o7b9:[0,3,6,10,13],9:[0,4,7,10,14],M11:[0,4,7,11,14,17],m11:[0,3,7,10,14,17],m11b9:[0,3,7,10,13,17],o11b9:[0,3,6,10,13,17],11:[0,7,10,14,17]};
/** The chord on each degree of a major scale, from plain to rich. A minor scale is the major one from its sixth degree. */
const DEGREES=[['M','m','m','M','M','m','o'],['M7','m7','m7','M7','7','m7','o7'],['M9','m9','m7b9','M9','9','m9','o7b9'],['M11','m11','m11b9','M9#11','11','m11','o11b9']];
export const complexityLevel=complexity=>Math.round(Math.max(0,Math.min(1,complexity))*3);
export function chordType(pitch,{root,scale,complexity}){
 const steps=scaleOf(scale==='minor'?'minor':'major').steps,degree=steps.indexOf(((pitch-rootClass(root))%12+12)%12);
 return degree<0?'o7':DEGREES[complexityLevel(complexity)][scale==='minor'?(degree+5)%7:degree];
}
/** The notes of the chord on a key. `spread` 0 keeps them close together, 1 opens them upwards; the key itself is the bass. */
export function chordNotes(pitch,options){
 let notes=CHORDS[chordType(pitch,options)].slice();const last=notes.length-1,close=Math.round((1-Math.max(0,Math.min(1,options.spread)))*last),keep=Math.round(3*(1-close/last)+4);
 notes=notes.slice(Math.max(0,notes.length-keep));for(let n=0;n<close;n++)notes.unshift(notes.pop()-12);
 return[...new Set([0,...notes.map(step=>step+12)])].sort((a,b)=>a-b).map(step=>pitch+step).filter(value=>value>=0&&value<=127);
}
export function chordName(pitch,options){
 const [,quality,number,altered]=/^([Mmo]?)(\d*)((?:[b#]\d+)*)$/.exec(chordType(pitch,options)),mark=altered.replace(/b/g,'♭').replace(/#/g,'♯');
 return`${pitchClassName(pitch,options.root,options.scale)}${{M:'maj',m:'m',o:'dim','':''}[quality]}${number}${mark?`(${mark})`:''}`;
}
/** When each of n notes starts, in seconds. Strum −1…1: longer the further from 0, from the top when negative. */
export function strumDelays(n,strum){
 const total=Math.abs(Math.tanh(strum*2)*.52),delays=Array.from({length:n},(_,index)=>n<2||!total?0:(1-(1-index/(n-1))**2)*total);return strum<0?delays.reverse():delays;
}

/* ---- Arpeggiator ---- */
export const ARP_STYLES=Object.freeze(['Up','Down','Up And Down','Down And Up','Random','Repeat']);
/** Steps per whole note; the slow rates take more of the slider. */
export const ARP_RATES=Object.freeze([1,2,4,8,16,32,64,128]);const WEIGHTS=[10,9,8,7,6,5,4,3];
export function rateFromSlider(at){const total=WEIGHTS.reduce((sum,width)=>sum+width,0);let sum=0,index=0;for(;index<WEIGHTS.length-1;index++){sum+=WEIGHTS[index];if(at*total<sum)break;}return ARP_RATES[index];}
export function sliderFromRate(rate){const total=WEIGHTS.reduce((sum,width)=>sum+width,0),index=Math.max(0,ARP_RATES.indexOf(rate));return(WEIGHTS.slice(0,index).reduce((sum,width)=>sum+width,0)+WEIGHTS[index]/2)/total;}
/** The pitches of one step. `held` in any order; `last` is the previous Random pick, so it never repeats itself. */
export function arpNotes(held,style,step,{last=null,random=Math.random}={}){
 const up=[...new Set(held)].sort((a,b)=>a-b),n=up.length;if(!n)return[];if(style==='Repeat')return up;if(n===1)return up;
 if(style==='Random'){const pool=up.filter(pitch=>pitch!==last);return[pool[Math.min(pool.length-1,Math.floor(random()*pool.length))]];}
 if(style==='Down')return[up[n-1-step%n]];if(style==='Up And Down'||style==='Down And Up'){const at=step%(2*n-2),index=at<n?at:2*n-2-at;return[up[style==='Up And Down'?index:n-1-index]];}
 return[up[step%n]];
}
/** Beats (quarter notes) from the grid's start to a step. Swing 0–1 moves every second step later, up to a triplet feel. */
export const arpStepBeat=(step,rate,swing)=>4/rate*(step+(step%2?swing/3:0));
