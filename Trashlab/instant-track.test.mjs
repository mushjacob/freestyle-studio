import assert from 'node:assert/strict';
import {InstantTracks,createdLane} from './instant-track.js';
let checks=0;const test=async(name,fn)=>{await fn();checks++;console.log('✓ '+name);};
const gate=()=>{let open;const promise=new Promise(resolve=>{open=resolve;});return{promise,open};};
function fixture(over={}){
 const log=[],scope={projectId:'p',trackId:'t',loadVersion:1,contextVersion:1},history={begin:0,finished:[],failed:[],beginExternalStep(){this.begin++;return{id:this.begin};},finishExternalStep(token,step){this.finished.push(step);},failExternalStep(token,error){this.failed.push(error);}};
 const deps={session:{call:async(name,args,options)=>{log.push(['call',name,args.name,options.idempotencyKey]);return{laneId:'lane-'+args.name,timelineRevision:7};},projectNewLane:({lane})=>{log.push(['draw',lane.id]);return true;}},studio:{call:async(name,{body},options)=>{log.push(['studio',name,body,options.idempotencyKey]);return{data:{lane:{id:'inst'},presetApplied:'Soft Piano'}};}},scope:()=>({...scope}),history:()=>history,flush:async()=>{log.push(['flush']);},refresh:async()=>{log.push(['refresh']);},showRow:spec=>{log.push(['row',spec.name]);return{select(){},remove(){log.push(['unrow',spec.name]);}};},onLane:id=>log.push(['lane',id]),undoStep:id=>({undo:id,redo:id}),onError:error=>log.push(['error',error.message]),...over};
 return{log,scope,history,tracks:new InstantTracks(deps),deps};
}
await test('the row is drawn synchronously and the saved lane is drawn from the reply, before the project is read again',async()=>{
 const {log,tracks,history}=fixture();const done=tracks.add({kind:'vocal'});assert.deepEqual(log,[['row','Voice/Audio']]);assert.equal(tracks.busy,true);await done;
 const names=log.map(entry=>entry[0]);assert.ok(names.indexOf('draw')>names.indexOf('call')&&names.indexOf('lane')<names.indexOf('refresh'));assert.equal(names.filter(name=>name==='call').length,1);assert.equal(history.finished.length,1);assert.equal(tracks.busy,false);
});
await test('tracks added quickly are created in order, each with its own key, and settled() waits for all of them',async()=>{
 const first=gate(),order=[];const {tracks}=fixture({session:{projectNewLane:()=>true,call:async(name,args,options)=>{order.push(args.name+' start');if(args.name==='A')await first.promise;order.push(args.name+' end');return{laneId:args.name,key:options.idempotencyKey};}}});
 tracks.add({name:'A'});tracks.add({name:'B'});assert.equal(tracks.pending.length,2);let settled=false;const wait=tracks.settled().then(()=>{settled=true;});await new Promise(resolve=>setTimeout(resolve,10));assert.deepEqual(order,['A start']);assert.equal(settled,false);first.open();await wait;assert.deepEqual(order,['A start','A end','B start','B end']);
});
await test('an instrument track asks for the free piano patch, and a patch that did not load is reported',async()=>{
 const {log,tracks}=fixture();await tracks.add({kind:'instrument'});const [,name,body]=log.find(entry=>entry[0]==='studio');assert.equal(name,'createInstrumentLane');assert.equal(body.instrument_id,'labs');assert.equal(body.preset,'Soft Piano');assert.equal(log.some(entry=>entry[0]==='error'),false);
 const silent=fixture({studio:{call:async()=>({laneId:'x',presetApplied:null})}});await silent.tracks.add({kind:'instrument'});assert.match(silent.log.find(entry=>entry[0]==='error')[1],/did not load/);
});
await test('the row is told that its track is saved before it goes, and not when it was refused',async()=>{
 const seen=[],row=()=>({select(){},saved(){seen.push('saved');},remove(){seen.push('remove');}});await fixture({showRow:row}).tracks.add({});assert.deepEqual(seen.slice(0,2),['saved','remove']);
 seen.length=0;await assert.rejects(fixture({showRow:row,session:{call:async()=>{throw new Error('no');}}}).tracks.add({}));assert.deepEqual(seen,['remove']);
});
await test('a refused creation takes its row away, says why and leaves no Undo step',async()=>{
 const {log,tracks,history}=fixture({session:{call:async()=>{throw new Error('Track limit reached.');}}});await assert.rejects(tracks.add({}),/Track limit/);assert.ok(log.some(entry=>entry[0]==='unrow'));assert.deepEqual(log.filter(entry=>entry[0]==='error'),[['error','Track limit reached.']]);assert.equal(history.finished.length,0);assert.equal(history.failed.length,1);assert.equal(tracks.busy,false);
});
await test('another project opened meanwhile: nothing is drawn there and no error is shown',async()=>{
 const wait=gate();const f=fixture({session:{projectNewLane:()=>{throw new Error('must not draw');},call:async()=>{await wait.promise;return{laneId:'late'};}}});const done=f.tracks.add({});await new Promise(resolve=>setTimeout(resolve,5));f.scope.projectId='other';wait.open();await assert.rejects(done,{name:'AbortError'});assert.equal(f.log.some(entry=>['lane','error'].includes(entry[0])),false);
});
await test('both reply shapes name the lane; an answer without one is uncertain, never guessed',()=>{
 assert.equal(createdLane({structuredContent:{ok:true,response:{trackId:'a'}}}).laneId,'a');assert.equal(createdLane({data:{lane:{id:'b'},timelineRevision:3}}).revision,3);assert.throws(()=>createdLane({ok:true}),error=>error.operationUncertain===true);assert.throws(()=>createdLane({ok:false,error:{message:'no'}}),error=>error.explicitRejection===true);
});
console.log(`Instant tracks: ${checks} checks passed.`);
