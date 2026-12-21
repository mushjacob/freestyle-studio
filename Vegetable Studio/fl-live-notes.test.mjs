import test from 'node:test';import assert from 'node:assert/strict';
import {pyRound,flNoteKeyId,flNoteValue} from './fl-live-notes.js';
test('rounds half to even like the server (Python round)',()=>{
 assert.equal(pyRound(0.5),0);assert.equal(pyRound(1.5),2);assert.equal(pyRound(2.5),2);assert.equal(pyRound(2.6),3);assert.equal(pyRound(47.9),48);
});
test('note keys follow the server: FL ids keep their FL id, Studio ids get s-',()=>{
 assert.equal(flNoteKeyId('fl:3:17'),'17');assert.equal(flNoteKeyId('fl:abc'),'abc');
 assert.equal(flNoteKeyId('note 1/x'),'s-note_1_x');assert.equal(flNoteKeyId('a'.repeat(60)),'s-'+'a'.repeat(40));
 assert.equal(flNoteKeyId(''),null);
});
test('note values are FL ticks, MIDI key, velocity 0..1 and FL extras',()=>{
 assert.deepEqual(flNoteValue({start:1,duration:.5,pitch:62,velocity:.75},96),{t:96,k:62,l:48,v:.75});
 assert.deepEqual(flNoteValue({start:0,duration:.001,pitch:60,velocity:0},96),{t:0,k:60,l:1,v:.8});
 assert.deepEqual(flNoteValue({start:2,duration:1,pitch:48,muted:true,cloudRaw:{flNote:{pan:.2,zz:1}}},96),{t:192,k:48,l:96,v:.8,pan:.2,m:true});
 assert.equal(flNoteValue({start:-1,duration:1,pitch:60},96),null);
});
