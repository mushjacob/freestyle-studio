// Stop, Play and the pattern picker pressed faster than Freestyle confirms a stop.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const app=await readFile(new URL('./app.js',import.meta.url),'utf8');
const cut=(from,to)=>{const start=app.indexOf(from),end=app.indexOf(to,start);assert.ok(start>=0&&end>start,from);return app.slice(start,end);};
const code=[
 cut('let panelPattern=false,queuedPlay=null','function paintDrumMachinePlay()'),
 cut('async function togglePlay(',' if(currentPlayClockRead()){const cancelled'),
 " played.push(mode+':'+picked);engine.previewing=mode==='pattern';engine.playing=mode==='song';return true;}",
 cut('function stop(){','/** Logic \u21e7Space'),
].join('\n');
function setup(){
 const node={classList:{toggle(){},add(){},remove(){}},style:{},setAttribute(){}},played=[],stops=[];
 const engine={ready:true,loading:false,playing:false,previewing:false,playAttempt:null,recorder:{},positionAt:()=>({beat:0})};
 const make=new Function('engine','played','stops','node',`let mode='song',picked=1,stopRequest=null,midiTake=null,playClockRead=null,transportUiVersion=0,rangePlayback=null,playheadFrame=null,pianoScrubCancel=null;
  const $=()=>node,playbackUiScope=()=>'p',paintTransportBusy=()=>{},paintDrumMachinePlay=()=>{},recordingActive=()=>false,openCloudPanel=()=>{},toast=()=>{},updateTick=()=>{},cancelAnimationFrame=()=>{},fail=error=>{throw error;},finishMidiRecording=async()=>{};
  const stopTransportAndTake=()=>new Promise(resolve=>stops.push(()=>{engine.playing=engine.previewing=false;resolve();}));
  ${code}
  const pick=${cut('select:id=>{',',add:addPattern').slice('select:'.length).replace('selectPattern(id)','picked=id').replace('catch(fail)','catch(()=>{})')};
  return{togglePlay,stop,pick,toggleDrumMachinePlay,state:()=>({mode,panelPattern,queued:!!queuedPlay})};`);
 return{...make(engine,played,stops,node),engine,played,stops};
}
const settle=()=>new Promise(resolve=>setTimeout(resolve,5));

test('Stop takes back a Play that waits for an earlier Stop',async()=>{
 const t=setup();t.engine.playing=true;t.stop();t.togglePlay();t.stop();assert.equal(t.stops.length,1);t.stops[0]();await settle();
 assert.deepEqual(t.played,[]);assert.equal(t.state().queued,false);
});
test('Play pressed after Stop still starts by itself',async()=>{
 const t=setup();t.engine.playing=true;t.stop();t.togglePlay();t.stops[0]();await settle();assert.deepEqual(t.played,['song:1']);
});
test('picking two patterns quickly plays the last one',async()=>{
 const t=setup();await t.toggleDrumMachinePlay();assert.deepEqual(t.played,['pattern:1']);
 t.pick(2);t.pick(3);t.stops[0]();await settle();assert.deepEqual(t.played,['pattern:1','pattern:3']);
 assert.deepEqual(t.state(),{mode:'pattern',panelPattern:true,queued:false});
});
test('Stop after picking a pattern leaves silence and hands Play back to the arrangement',async()=>{
 const t=setup();await t.toggleDrumMachinePlay();t.pick(2);t.stop();t.stops[0]();await settle();
 assert.deepEqual(t.played,['pattern:1']);assert.equal(t.state().panelPattern,false);assert.equal(t.state().mode,'song');
});
test('a finished MIDI take waits for another save instead of being refused',()=>{
 const finish=cut('async function finishMidiRecording(','async function toggleRecord('),loop=finish.slice(finish.indexOf('for(let wait='),finish.indexOf('createPatternRegionAt('));assert.match(loop,/regionCreatePending/);assert.match(loop,/externalPending/);
});
