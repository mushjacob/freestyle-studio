import test from 'node:test';
import assert from 'node:assert/strict';
import {LiveRecordingClip} from './abl-record-clip.js';

function stage({position=()=>null}={}){
 let time=0;const frames=[],rows=new Map(),shown=[];
 const element=()=>{const node={className:'',dataset:{},style:{},parentElement:null,querySelector:()=>({textContent:''}),remove(){node.parentElement=null;}};return node;};
 const row=track=>{if(!rows.has(track))rows.set(track,{append(node){node.parentElement=rows.get(track);}});return rows.get(track);};
 const clip=new LiveRecordingClip({document:{createElement:element,defaultView:{requestAnimationFrame:run=>frames.push(run),cancelAnimationFrame(){}}},laneGrid:row,pxPerBeat:()=>10,bpm:()=>120,positionSec:position,level:()=>.5,painted:node=>shown.push(node.style.left),now:()=>time});
 return{clip,rows,shown,step(ms){time+=ms;for(const run of frames.splice(0))run();}};
}

test('the clip is there from the press on Record and grows once the take runs',()=>{
 let position=null;const at=stage({position:()=>position});at.clip.start({takeId:'t',track:2,startSec:4,waiting:true});
 const node=at.clip.take.element;assert.equal(node.parentElement,at.rows.get(2));assert.equal(node.style.left,'80px');at.step(900);assert.equal(at.clip.take.lengthSec,0);
 at.clip.run({startSec:5});position=5;at.step(100);assert.equal(node.style.left,'100px');position=6;at.step(900);assert.equal(at.clip.take.lengthSec,1);assert.equal(node.style.width,'20px');assert.ok(at.shown.length>0);
});
test('it keeps its length after Stop and leaves when the saved clip is there',()=>{
 let position=1;const at=stage({position:()=>position});at.clip.start({track:0,startSec:0});at.step(500);at.clip.freeze();position=9;at.step(500);assert.equal(at.clip.take.lengthSec,1);
 const node=at.clip.take.element;at.clip.remove();assert.equal(node.parentElement,null);assert.equal(at.clip.active,false);at.clip.run({startSec:3});assert.equal(at.clip.active,false);
});
