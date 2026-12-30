import test from 'node:test';
import assert from 'node:assert/strict';
import {ARP_RATES,ROOTS,SCALES,arpNotes,arpStepBeat,chordName,chordNotes,chordType,complexityLevel,firstPitch,inScale,pianoKeys,pitchName,rateFromSlider,rootClass,sliderFromRate,smartKeys,strumDelays,typedPitch} from './tl-music.js';

const C={root:'C',scale:'major',complexity:0,spread:0},A={root:'A',scale:'minor',complexity:0,spread:0};

test('computer keys play a piano: home row white, the row above black, from the C of the octave',()=>{
 assert.equal(firstPitch(3),48);assert.equal(pitchName(48),'C3');assert.equal(pitchName(60),'C4');
 assert.deepEqual(['KeyA','KeyW','KeyS','KeyK','Quote'].map(code=>typedPitch(code,{octave:3})),[48,49,50,60,65]);
 assert.equal(typedPitch('KeyQ',{octave:3}),null);assert.equal(typedPitch('Quote',{octave:9}),null);
});
test('the piano shows as many whole white keys as fit and never ends on a black one',()=>{
 const keys=pianoKeys(3,8);assert.equal(keys.filter(key=>!key.black).length,8);assert.equal(keys[0].pitch,48);assert.equal(keys.at(-1).pitch,60);
 for(let n=1;n<30;n++)assert.equal(pianoKeys(3,n).at(-1).black,false);assert.ok(pianoKeys(8,40).every(key=>key.pitch<=127));
});
test('Smart Keys are the scale over two octaves with the root on top, played by the home row',()=>{
 const keys=smartKeys(3,'D','minor');assert.deepEqual(keys.map(key=>key.pitch),[50,52,53,55,57,58,60,62,64,65,67,69,70,72,74]);
 assert.equal(typedPitch('KeyS',{octave:3,smart:keys}),52);assert.equal(typedPitch('KeyW',{octave:3,smart:keys}),null);assert.ok(keys.every(key=>inScale(key.pitch,'D','minor')));
});
test('roots with two names are the same key',()=>{
 assert.equal(ROOTS.length,17);assert.ok(ROOTS.every(root=>Number.isInteger(rootClass(root))));assert.equal(rootClass('C♯'),rootClass('D♭'));assert.equal(rootClass('Bb'),10);assert.equal(rootClass('H'),null);assert.equal(SCALES.length,5);
});
test('chords follow the scale: major, minor and diminished where they belong',()=>{
 assert.deepEqual([60,62,64,65,67,69,71].map(pitch=>chordType(pitch,C)),['M','m','m','M','M','m','o']);
 assert.deepEqual([57,59,60,62,64,65,67].map(pitch=>chordType(pitch,A)),['m','o','M','m','m','M','M']);
 assert.equal(chordType(61,C),'o7','a note outside the scale');assert.deepEqual([0,.2,.5,.84,1].map(complexityLevel),[0,1,2,3,3]);
 assert.equal(chordType(67,{...C,complexity:.34}),'7');assert.equal(chordType(65,{...C,complexity:1}),'M9#11');
});
test('the pressed key is the bass; spread opens the chord upwards',()=>{
 assert.deepEqual(chordNotes(60,C),[60,64,67,72]);assert.deepEqual(chordNotes(60,{...C,spread:1}),[60,72,76,79]);
 for(const complexity of [0,.34,.67,1])for(const spread of [0,.3,.6,1])for(let pitch=36;pitch<84;pitch++){const notes=chordNotes(pitch,{...C,complexity,spread});assert.equal(notes[0],pitch);assert.equal(new Set(notes).size,notes.length);assert.ok(notes.length>=3&&notes.length<=8,`${notes}`);}
 const width=spread=>{const notes=chordNotes(60,{...C,complexity:.34,spread});return notes.at(-1)-notes[1];};assert.ok(width(1)>width(0));
});
test('chord names read like a chart',()=>{
 assert.equal(chordName(60,C),'Cmaj');assert.equal(chordName(62,C),'Dm');assert.equal(chordName(71,C),'Bdim');
 assert.equal(chordName(67,{...C,complexity:.34}),'G7');assert.equal(chordName(65,{...C,complexity:1}),'Fmaj9(♯11)');assert.equal(chordName(64,{...C,complexity:.67}),'Em7(♭9)');assert.equal(chordName(70,{root:'F',scale:'major',complexity:0,spread:0}),'B♭maj');
});
test('strum spreads the notes over at most half a second, from the top when negative',()=>{
 assert.deepEqual(strumDelays(4,0),[0,0,0,0]);const up=strumDelays(4,1);assert.equal(up[0],0);assert.ok(up[3]>.45&&up[3]<.52);assert.ok(up.every((value,index)=>!index||value>up[index-1]));
 const down=strumDelays(4,-1);assert.equal(down[3],0);assert.ok(down[0]>.45);assert.deepEqual(strumDelays(1,1),[0]);
});
test('every arpeggio style plays the held notes in its own order',()=>{
 const play=(style,n=8)=>Array.from({length:n},(_,step)=>arpNotes([64,60,67],style,step)[0]);
 assert.deepEqual(play('Up',4),[60,64,67,60]);assert.deepEqual(play('Down',4),[67,64,60,67]);assert.deepEqual(play('Up And Down',6),[60,64,67,64,60,64]);assert.deepEqual(play('Down And Up',6),[67,64,60,64,67,64]);
 assert.deepEqual(arpNotes([64,60,67],'Repeat',3),[60,64,67]);let last=null;for(let n=0;n<200;n++){const [pitch]=arpNotes([60,64,67],'Random',n,{last});assert.notEqual(pitch,last);last=pitch;}
 assert.deepEqual(arpNotes([],'Up',0),[]);assert.deepEqual(arpNotes([60],'Random',4,{last:60}),[60]);
});
test('arpeggio rates sit on a slider and steps on the beat; swing delays every second step',()=>{
 for(const rate of ARP_RATES)assert.equal(rateFromSlider(sliderFromRate(rate)),rate);assert.equal(rateFromSlider(0),1);assert.equal(rateFromSlider(1),128);
 assert.deepEqual([0,1,2,3].map(step=>arpStepBeat(step,16,0)),[0,.25,.5,.75]);assert.equal(arpStepBeat(2,8,1),1);assert.ok(Math.abs(arpStepBeat(1,8,1)-2/3)<1e-9);
});
