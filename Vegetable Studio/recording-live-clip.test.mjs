import test from 'node:test';
import assert from 'node:assert/strict';
import {LiveRecordingClip,livePeaks,liveClipGeometry,pushLevel} from './recording-live-clip.js';

function stage({level=.5,song=()=>null}={}){
 let time=0;const frames=[],rows=new Map(),live=new Map(),grown=[];
 const element=()=>{const node={className:'',dataset:{},style:{},isConnected:false,parentElement:null,classList:{names:new Set(),add(name){this.names.add(name);}},setAttribute(){},querySelector:()=>({textContent:'',remove(){}}),remove(){node.isConnected=false;node.parentElement=null;}};return node;};
 const row=id=>{if(!rows.has(id))rows.set(id,{append(node){node.isConnected=true;node.parentElement=rows.get(id);}});return rows.get(id);};
 const pyramid={clips:new Map(),setLive(id,peaks,options){live.set(id,{peaks,options});},clearLive(id){live.delete(id);},sync(){}};
 const clip=new LiveRecordingClip({pyramid,painter:{paint(){}},getLaneGrid:lane=>row(lane||'next free row'),getBpm:()=>120,getLevel:()=>typeof level==='function'?level():level,getSongSec:song,onGrow:item=>grown.push(item),audioWaveMarkup:()=>'',now:()=>time,raf:run=>frames.push(run),caf(){},document:{createElement:element}});
 return{clip,live,grown,rows,step(ms){time+=ms;for(const run of frames.splice(0))run();}};
}

test('the clip is on the track with the press on Record and waits for the take',()=>{
 const at=stage();at.clip.start({startSec:2});const node=at.clip.take.element;assert.equal(node.isConnected,true);assert.equal(node.parentElement,at.rows.get('next free row'));
 at.step(700);assert.equal(at.clip.elapsedMs(),0);assert.equal(at.clip.clip().start,4);
 at.clip.run({laneId:'vocal',startSec:2.5});at.step(1000);assert.equal(at.clip.take.element.parentElement,at.rows.get('vocal'));assert.equal(at.clip.clip().start,5);assert.equal(at.clip.clip().length,2);
});
test('it grows with the playhead, and by its own time when the clock is somewhere else',()=>{
 let song=null;const at=stage({song:()=>song});at.clip.start({startSec:1});at.clip.run({startSec:1});song=1.9;at.step(1000);assert.ok(Math.abs(at.clip.elapsedMs()-900)<1e-6);
 song=60;at.step(1000);assert.equal(at.clip.elapsedMs(),2000);song=null;at.step(500);assert.equal(at.clip.elapsedMs(),2500);
});
test('the waveform follows the level, stays after Stop and goes over to the saved clip',()=>{
 let level=.2;const at=stage({level:()=>level});at.clip.start({});at.clip.run({startSec:0});at.step(100);level=.8;at.step(100);const id=at.clip.take.id;assert.equal(Math.max(...at.live.get(id).peaks.channels[0].max),.8);
 at.clip.freeze();const length=at.clip.clip().length;at.step(3000);assert.equal(at.clip.clip().length,length);assert.equal(at.clip.take.element.classList.names.has('recording-clip-saving'),true);
 at.clip.handOver('saved-1');assert.equal(at.clip.active,false);assert.equal(at.live.has(id),false);assert.equal(at.live.get('saved-1').options.until,'stored');
});
test('levels have no holes and the geometry is in beats',()=>{
 const levels=[];pushLevel(levels,.3,0);pushLevel(levels,.6,200);assert.deepEqual(levels,[.3,.3,.3,.3,.3,.3,.3,.3,.6]);pushLevel(levels,.1,210);assert.equal(levels.at(-1),.6);
 assert.equal(livePeaks([.5],25).channels[0].min[0],-.5);assert.deepEqual(liveClipGeometry({startSec:2,elapsedMs:1000,bpm:90}),{start:3,length:1.5});
});
