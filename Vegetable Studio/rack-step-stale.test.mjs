/** A step click whose rows or edit gate change while it is held is reported (rack-step-stroke.js `onStale`), never
 *  dropped without a word; a click the person cancels is not reported. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {RackStepGesture} from './rack-step-stroke.js';

function rig({editable=()=>true,scope=()=>({pattern:'p1'})}={}){
 const calls={commit:[],stale:[],finish:[]};
 const gesture=new RackStepGesture({getScope:scope,getRows:()=>[{channelId:'kick',steps:Array(16).fill(false)}],
  getCells:()=>Array.from({length:16},(_,index)=>({channelId:'kick',index,left:index*10,right:index*10+10,top:0,bottom:10})),
  getMode:()=>'toggle',isEditable:editable,commit:result=>{calls.commit.push([...result.stepsByChannel.get('kick')]);},
  onFinish:result=>calls.finish.push(result),onStale:result=>calls.stale.push(result),raf:()=>1,caf:()=>{}});
 const at=(x,extra={})=>({pointerId:1,isPrimary:true,button:0,clientX:x,clientY:5,...extra});
 return {gesture,calls,at};
}
test('a plain click commits its step and is not stale',()=>{
 const {gesture,calls,at}=rig();
 assert.equal(gesture.start(at(85)),true);
 const result=gesture.finish(at(85));
 assert.equal(result.changed,true);assert.equal(calls.stale.length,0);
 assert.equal(calls.commit.length,1);assert.equal(calls.commit[0][8],true);
});
test('the edit gate closing under a held click drops it and reports it as stale',()=>{
 let open=true;const {gesture,calls,at}=rig({editable:()=>open});
 assert.equal(gesture.start(at(85)),true);
 open=false;
 const result=gesture.finish(at(85));
 assert.equal(result.changed,false);assert.equal(result.stale,true);
 assert.equal(calls.commit.length,0);assert.equal(calls.stale.length,1);
});
test('the scope changing under a held click is stale too',()=>{
 let pattern='p1';const {gesture,calls,at}=rig({scope:()=>({pattern})});
 gesture.start(at(25));pattern='p2';
 assert.equal(gesture.finish(at(25)).stale,true);
 assert.equal(calls.commit.length,0);assert.equal(calls.stale.length,1);
});
test('a change after the release callbacks, before the commit, is stale and not committed',()=>{
 let open=true;const {gesture,calls,at}=rig({editable:()=>open});
 gesture.onFinish=()=>{open=false;};
 gesture.start(at(25));
 const result=gesture.finish(at(25));
 assert.equal(result.stale,true);assert.equal(calls.commit.length,0);assert.equal(calls.stale.length,1);
});
test('a cancel the app or the person asked for is not stale',()=>{
 const {gesture,calls,at}=rig();
 gesture.start(at(85));gesture.cancel();
 assert.equal(calls.stale.length,0);assert.equal(calls.commit.length,0);
});
