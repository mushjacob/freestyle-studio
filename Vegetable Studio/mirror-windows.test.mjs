import test from 'node:test';
import assert from 'node:assert/strict';
import {MirrorWindows,createVideoWindow,WINDOW_UNAVAILABLE} from './mirror-windows.js';

function page(track=null){
 const frames=[],sent=[],listeners={},wait={};
 const video={
  style:{},focus(){},addEventListener(type,fn){listeners[type]=fn;},
  getBoundingClientRect:()=>({left:20,top:10,width:100,height:50})
 };
 const dialog=()=>({dataset:{},style:{},open:true,addEventListener(){},remove(){},close(){},querySelector:q=>q==='video'?video:wait});
 const view=createVideoWindow({id:'fx',w:200,h:100,interactive:true,onInput:m=>sent.push(m),track},
  {dialog,requestAnimationFrame:fn=>frames.push(fn)});
 const fire=(type,x,y)=>listeners[type]({type,clientX:x,clientY:y,pointerId:1,buttons:1,button:0,preventDefault(){}});
 return {view,video,wait,fire,sent,flush:()=>frames.splice(0).forEach(fn=>fn())};
}

test('a captured drag sends its last move before release even outside the plug-in',()=>{
 const r=page();
 r.fire('pointerdown',25,20);r.fire('pointermove',26,30);r.fire('pointermove',121,40);
 r.fire('pointerup',152,0);r.fire('lostpointercapture',152,0);r.flush();
 assert.deepEqual(r.sent.map(({kind,x,y})=>[kind,x,y]),[['down',10,20],['move',199,60],['up',199,0]]);
});
test('cancellation, capture loss and close each release once at the last valid position',()=>{
 for(const end of ['pointercancel','lostpointercapture','close']){
  const r=page();
  r.fire('pointerdown',19,10);r.fire('pointerup',22,12);
  r.fire('pointerdown',119.9,59.9);
  if(end==='close')r.view.close();else r.fire(end,0,0);
  r.fire('pointerup',22,12);r.flush();
  assert.deepEqual(r.sent.map(({kind,x,y})=>[kind,x,y]),[['down',199,99],['up',199,99]]);
 }
});
test('repeated layout keeps the decoder and replacing or ending a track clears the old picture',t=>{
 const original=globalThis.MediaStream;
 t.after(()=>{if(original===undefined)delete globalThis.MediaStream;else globalThis.MediaStream=original;});
 globalThis.MediaStream=class{constructor([track]){this.track=track;}};
 let r;
 const windows=new MirrorWindows({send:()=>true,openWindow:info=>{r=page(info.track);return r.view;}});
 const a=new EventTarget(),b=new EventTarget(),info={id:'fx',mid:'1',scope:'crop'};
 windows.track({mid:'1',track:a});windows.update([info]);
 const src=r.video.srcObject;
 windows.update([info]);assert.equal(r.video.srcObject,src);assert.equal(src.track,a);
 windows.update([{...info,mid:'2'}]);assert.equal(r.video.srcObject,null);assert.equal(r.wait.hidden,false);
 windows.track({mid:'2',track:b});a.dispatchEvent(new Event('ended'));assert.equal(r.video.srcObject.track,b);
 b.dispatchEvent(new Event('ended'));assert.equal(r.video.srcObject,null);
});
test('a switch from plug-in crop to unknown scope removes video and rejects input',()=>{
 let info,closed=0;
 const windows=new MirrorWindows({openWindow:options=>{info=options;return {close(){closed++;}};},send:()=>true});
 windows.track({mid:1,track:new EventTarget()});
 windows.update([{id:'fx',scope:'crop',mid:1}]);assert.ok(info.track);
 windows.update([{id:'fx',mid:1}]);assert.equal(closed,1);
 assert.equal(info.unavailable,WINDOW_UNAVAILABLE);assert.equal(info.track,null);assert.equal(info.interactive,false);
 assert.equal(windows.input('fx',{kind:'down'}),false);
});
