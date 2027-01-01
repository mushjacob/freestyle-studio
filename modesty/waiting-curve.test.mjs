/** Two quick edits of a volume curve while somebody else changes it: every edit sends the whole curve, so none that was made on the old one may be sent. */
import test from 'node:test';import assert from 'node:assert/strict';
import {InlineEnvelopeController} from './audacity-envelope.js';
const point=(timeSec,value)=>({timeSec,value,curve:'linear',tension:0}),tick=()=>new Promise(done=>setTimeout(done,0));
/** `on.write(n)` runs before the n-th write is carried out, `on.read(n)` before the n-th list is answered. */
function setup(on={}){
 const clip={id:'c',cloudId:'c',start:0,length:8,offset:0},project={id:'p',bpm:120},errors=[],writes=[];let reads=0,free=[];
 const saved={id:'e',projectId:'p',clipId:'c',target:{kind:'clip_gain'},points:[point(0,1),point(1,1),point(2,1),point(4,1)],defaultValue:1,valueType:'continuous',revision:1,persisted:true};
 const other=(index,value)=>{saved.points=saved.points.map((row,i)=>i===index?{...row,value}:row);saved.revision++;};
 const cloudCall=async(name,args)=>{
  if(name==='list_automation'){await on.read?.(++reads,{other});return structuredClone({projectId:'p',envelopes:[saved]});}
  writes.push(structuredClone(args));await on.write?.(writes.length,{other});
  if(args.expected_revision!==undefined&&args.expected_revision!==saved.revision)throw Object.assign(new Error('Changed.'),{code:'revision_conflict'});
  saved.points=structuredClone(args.points);saved.revision++;await on.written?.(writes.length,{other});return structuredClone({ok:true,envelope:saved});
 };
 const curve=new InlineEnvelopeController({cloudCall,getProject:()=>project,getClipBinding:()=>'b',prepareWrite:()=>on.hold?new Promise((done,fail)=>free.push(()=>on.refuse?.()?fail(new Error('Not now.')):done())):Promise.resolve(),onError:error=>errors.push(error.message)});
 const edit=(index,value)=>{curve.begin(clip);curve.move(index,{timeSec:saved.points[index].timeSec,value});return curve.commit().then(()=>'saved',error=>error.message);};
 return{curve,clip,saved,other,edit,writes,errors,next:async()=>{while(!free.length)await tick();free.shift()();},values:()=>saved.points.map(row=>row.value),shown:()=>curve.get(clip).points.map(row=>row.value)};
}
test('two quick edits are both saved when nobody else is there',async()=>{
 const t=setup();await t.curve.load(t.clip);assert.deepEqual(await Promise.all([t.edit(1,.2),t.edit(2,.3)]),['saved','saved']);assert.deepEqual(t.values(),[1,.2,.3,1]);assert.deepEqual(t.shown(),t.values());
});
test('the curve was changed before the first is sent: neither is sent, both say so, and the saved curve is shown',async()=>{
 const t=setup({hold:true});await t.curve.load(t.clip);const edits=[t.edit(1,.2),t.edit(2,.3)];t.other(3,.1);t.curve.invalidate();
 const drain=(async()=>{for(let i=0;i<20;i++){await tick();}})();await t.next();await drain;
 for(const text of await Promise.all(edits))assert.match(text,/changed meanwhile/);assert.equal(t.writes.length,0);assert.deepEqual(t.values(),[1,1,1,.1]);assert.deepEqual(t.shown(),[1,1,1,.1]);
 const again=t.edit(1,.2);await t.next();assert.equal(await again,'saved');assert.deepEqual(t.values(),[1,.2,1,.1],'an edit made on the new curve is saved');
});
test('Freestyle refuses the first because of a change: the second does not go over it',async()=>{
 const t=setup({write:(n,{other})=>{if(n===1)other(3,.1);}});await t.curve.load(t.clip);const [first,second]=await Promise.all([t.edit(1,.2),t.edit(2,.3)]);
 assert.equal(first,'Changed.');assert.match(second,/changed meanwhile/);assert.equal(t.writes.length,1);assert.deepEqual(t.values(),[1,1,1,.1]);assert.deepEqual(t.shown(),[1,1,1,.1]);
});
test('a first save that only failed does not hold the second back, which has both edits in it',async()=>{
 const t=setup({write:n=>{if(n===1)throw new Error('Connection lost.');}});await t.curve.load(t.clip);assert.deepEqual(await Promise.all([t.edit(1,.2),t.edit(2,.3)]),['Connection lost.','saved']);assert.deepEqual(t.values(),[1,.2,.3,1]);
});
test('changed right after the first was saved: the second is not sent',async()=>{
 const t=setup({written:(n,{other})=>{if(n===1)other(3,.1);}});await t.curve.load(t.clip);const [,second]=await Promise.all([t.edit(1,.2),t.edit(2,.3)]);assert.match(second,/changed meanwhile/);assert.deepEqual(t.values(),[1,.2,1,.1]);
});
test('a point in the hand while the change is found is put back, not sent',async()=>{
 const t=setup({hold:true});await t.curve.load(t.clip);const first=t.edit(1,.2);t.other(3,.1);t.curve.invalidate();
 t.curve.begin(t.clip);t.curve.move(2,{timeSec:2,value:.3});await t.next();assert.match(await first,/changed meanwhile/);
 await assert.rejects(t.curve.commit(),/changed meanwhile/);assert.equal(t.writes.length,0);assert.deepEqual(t.shown(),[1,1,1,.1]);
});
test('read again by hand while an edit waits or a point is held: the change is still found',async()=>{
 const t=setup({hold:true});await t.curve.load(t.clip);const first=t.edit(1,.2);t.other(3,.1);await t.curve.load(t.clip,{force:true});await t.next();assert.match(await first,/changed meanwhile/);assert.equal(t.writes.length,0);
 const u=setup();await u.curve.load(u.clip);u.curve.begin(u.clip);u.curve.move(2,{timeSec:2,value:.3});u.other(3,.1);await u.curve.load(u.clip,{force:true});await assert.rejects(u.curve.commit(),/changed meanwhile/);assert.deepEqual(u.values(),[1,1,1,.1]);
});
test('a curve that arrived while an edit waited is read again when that edit is given up, and can be edited at once',async()=>{
 let refuse=true;const t=setup({hold:true,refuse:()=>refuse});await t.curve.load(t.clip);const edit=t.edit(1,.2);t.other(3,.1);await t.curve.load(t.clip,{force:true});assert.deepEqual(t.shown(),[1,.2,1,1],'the waiting edit stays on screen');
 await t.next();assert.equal(await edit,'Not now.');for(let i=0;i<10;i++)await tick();
 assert.equal(t.writes.length,0);assert.deepEqual(t.shown(),[1,1,1,.1],'what Freestyle holds, without another edit');refuse=false;const again=t.edit(1,.3);await t.next();assert.equal(await again,'saved');assert.deepEqual(t.values(),[1,.3,1,.1]);
});
test('the curve read again does not go over an edit begun meanwhile',async()=>{
 let refuse=true,reads=0;const t=setup({hold:true,refuse:()=>refuse,read:async n=>{reads=n;if(n===3)await new Promise(done=>setTimeout(done,20));}});await t.curve.load(t.clip);const edit=t.edit(1,.2);t.other(3,.1);await t.curve.load(t.clip,{force:true});
 await t.next();assert.equal(await edit,'Not now.');await tick();assert.equal(reads,3);refuse=false;const next=t.edit(2,.4);assert.deepEqual(t.shown(),[1,1,.4,1]);await new Promise(done=>setTimeout(done,40));assert.deepEqual(t.shown(),[1,1,.4,1],'still in the hand of the person');
 await t.next();assert.match(await next,/changed meanwhile/);for(let i=0;i<10;i++)await tick();assert.deepEqual(t.values(),[1,1,1,.1]);assert.deepEqual(t.shown(),t.values());
});
