import test from 'node:test';
import assert from 'node:assert/strict';
import {PatchDeck} from './tl-patches.js';

const row=(name,n=name)=>({name,family:'labs',familyKey:'labs',patchKey:`key ${n}`,pack:'Pack'}),ROWS=[row('One'),row('Two'),row('Three')],tick=()=>new Promise(done=>setTimeout(done,0));
function setup({rows=ROWS,data={},load=async()=>{},search}={}){
 const calls={search:[],load:[]},timers=[],errors=[],storage={getItem:key=>data[key]??null,setItem:(key,value)=>{data[key]=value;}};
 const deck=new PatchDeck({storage,search:search||(async(lane,query)=>{calls.search.push([lane,query]);return rows;}),load:async(lane,patch)=>{calls.load.push([lane,patch.name]);return load(lane,patch);},onError:error=>errors.push(error.message),later:run=>timers.push(run),cancel:id=>{if(id)timers[id-1]=null;}});
 deck.show({laneId:'a',family:'labs',preset:'Two'});return{deck,calls,data,errors,settle:async()=>{for(const run of timers.splice(0))run?.();await tick();await tick();}};
}

test('the list is read once and is there at once the next time',async()=>{
 const {deck,calls,data}=setup();assert.deepEqual(deck.rows(),[]);await Promise.all([deck.ensure(),deck.ensure()]);assert.deepEqual(calls.search,[['a','piano']]);assert.equal(deck.rows().length,3);
 const again=setup({data});assert.equal(again.deck.rows().length,3);await again.deck.ensure();assert.equal(again.calls.search.length,0);
});
test('next and previous walk the list round from the saved patch; the name changes at once',async()=>{
 const {deck,calls,settle}=setup();await deck.ensure();assert.equal(deck.current,'Two');await deck.step(1);assert.equal(deck.current,'Three');assert.equal(calls.load.length,0);
 await deck.step(1);assert.equal(deck.current,'One');await deck.step(-1);assert.equal(deck.current,'Three');await settle();assert.deepEqual(calls.load,[['a','Three']],'only the patch it ended on');
});
test('a click during a load is not lost: the last one wins',async()=>{
 let finish;const {deck,calls,settle}=setup({load:()=>new Promise(done=>{finish=done;})});await deck.ensure();await deck.step(1);await settle();await deck.step(1);await settle();assert.equal(calls.load.length,1);
 finish();await tick();await tick();assert.deepEqual(calls.load.map(call=>call[1]),['Three','One']);finish();await tick();assert.equal(deck.current,'One');
});
test('the picked patch shows until the project has it, and a change from elsewhere shows then',async()=>{
 const {deck,settle}=setup();await deck.ensure();deck.pick(ROWS[0]);await settle();deck.show({laneId:'a',family:'labs',preset:'Two'});assert.equal(deck.current,'One');
 deck.show({laneId:'a',family:'labs',preset:'One'});assert.equal(deck.current,'One');deck.show({laneId:'a',family:'labs',preset:'Other'});assert.equal(deck.current,'Other');
});
test('undoing a patch shows the previous one again',async()=>{
 const {deck,settle}=setup();await deck.ensure();deck.pick(ROWS[0]);await settle();deck.show({laneId:'a',family:'labs',preset:'One'});deck.show({laneId:'a',family:'labs',preset:'Two'});assert.equal(deck.current,'Two');
});
test('two patches with one name are told apart',async()=>{
 const twins=[row('Soft','1'),row('Soft','2'),row('Hard')],{deck,settle}=setup({rows:twins});await deck.ensure();deck.pick(twins[1]);await settle();deck.show({laneId:'a',family:'labs',preset:'Soft'});await deck.step(1);assert.equal(deck.current,'Hard');
});
test('a failed load goes back to the saved patch and is reported; a failed search too',async()=>{
 const {deck,errors,settle}=setup({load:async()=>{throw new Error('refused');}});await deck.ensure();await deck.step(1);await settle();assert.equal(deck.current,'Two');assert.deepEqual(errors,['refused']);
 const broken=setup({search:async()=>{throw new Error('offline');}});assert.deepEqual(await broken.deck.ensure(),[]);assert.equal(broken.deck.error(),'offline');assert.equal(await broken.deck.step(1),null);
});
test('each instrument remembers its category; a track without patches has none',async()=>{
 const {deck,calls,data}=setup();await deck.choose('bass');assert.deepEqual(calls.search,[['a','bass']]);assert.equal(setup({data}).deck.list,'bass');deck.show(null);assert.equal(deck.current,'');assert.deepEqual(deck.rows(),[]);assert.equal(await deck.step(1),null);
});
