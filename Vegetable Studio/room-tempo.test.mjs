import test from 'node:test';import assert from 'node:assert/strict';
import {roomTempoFrom,shownTempo,ROOM_TEMPO_HOLD_MS} from './room-tempo.js';
test('the last valid tempo in a batch is used; other keys and bad values are ignored',()=>{
 assert.equal(roomTempoFrom([['ch/0/g/1','1000'],['tempo',140]]),140);
 assert.equal(roomTempoFrom([['tempo',140],['tempo',150]]),150);
 assert.equal(roomTempoFrom([['tempo','128.5']]),128.5);
 for(const bad of [null,'',true,'fast',5,600,Number.NaN])assert.equal(roomTempoFrom([['tempo',bad]]),null,String(bad));
 assert.equal(roomTempoFrom([]),null);assert.equal(roomTempoFrom(null),null);
});
test('the field keeps the room tempo until the saved project has it, or the hold runs out',()=>{
 const held={bpm:130,at:1000};
 assert.equal(shownTempo(140,held,1200),130,'saved project still has the old tempo');
 assert.equal(shownTempo(130,held,1200),130,'caught up');
 assert.equal(shownTempo(140,held,1000+ROOM_TEMPO_HOLD_MS+1),140,'hold ran out: the saved tempo wins');
 assert.equal(shownTempo(140,null,1200),140);
});
