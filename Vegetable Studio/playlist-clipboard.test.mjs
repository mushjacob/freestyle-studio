import assert from 'node:assert/strict';
import {PlaylistClipboard} from './playlist-clipboard.js';
import {serializeCloudPlacement} from './cloud-session.js';
import {CloudRangeEditController} from './cloud-range-edits.js';

const clone=value=>structuredClone(value);
const freeze=value=>{if(value&&typeof value==='object'){Object.freeze(value);Object.values(value).forEach(freeze);}return value;};
const pattern={id:'pattern',cloudId:'saved-pattern',bars:1,cloudRaw:{ppq:960,lengthTicks:3840,bars:1,pattern:{sources:[{id:'piano',kind:'plugin',laneId:'instrument'}],events:[{id:'note',type:'midi',sourceId:'piano',startTick:9,durationTick:123,note:60,velocity:.8}]}}};
const source={id:'placement',cloudId:'saved-placement',patternId:'pattern',track:0,start:.013,length:6.25,laneId:'lane-0',cloudTrackIndex:0,name:'Authored source',custom:{preserve:[1,2,3]},cloudRaw:{id:'saved-placement',placement_id:'saved-placement',placementId:'saved-placement',patternId:'saved-pattern',laneId:'lane-0',startMs:6.5,durationMs:2000,loopDurationMs:2000,offsetMs:23.5,repeatCount:2,windowMs:3125,loopPhaseMs:127.125,busId:'submix',sourceBusOverrides:{piano:'piano-bus'},muted:true,soloed:true,unknown:{routing:'keep'}}};
const audio={id:'audio',cloudId:'audio',laneId:'lane-1',track:1,cloudTrackIndex:1,start:2.007,length:1.125,offset:.247,offsetKnown:true,name:'Trimmed recording',volume:.43,mute:false,cloudRaw:{id:'audio',laneId:'lane-1',startMs:1003.5,durationSec:.5625,audioOffsetSec:.1235,audioFileId:'source-file',volume:.43,effects:{opaque:{keep:[1,2]}}}};
const project=()=>({id:'project',bpm:120,patterns:[clone(pattern)],clips:[clone(source)],audioClips:[clone(audio)],cloud:{projectId:'project',trackId:'context',timelineLaneIds:['lane-0','lane-1','lane-2']}});
const make=()=>{let n=0;return new PlaylistClipboard({idFactory:()=>`fresh-${++n}`});};
let checks=0;
const check=async(name,run)=>{await run();checks++;};

await check('copy is detached and never changes frozen canonical placements or notes',()=>{
 const p=freeze(project()),clipboard=make(),value=clipboard.copy({project:p,selectedIds:['placement']});
 value.entries[0].clip.cloudRaw.unknown.routing='modified';
 assert.equal(clipboard.snapshot().entries[0].clip.cloudRaw.unknown.routing,'keep');
 assert.deepEqual(p.patterns[0].cloudRaw.pattern.events,pattern.cloudRaw.pattern.events);
});
await check('pattern paste preserves exact serializer phase trim routing and source reference',()=>{
 const p=freeze(project()),clipboard=make();clipboard.copy({project:p,selectedIds:['placement']});
 const plan=clipboard.paste({project:p,at:12.517}),copy=plan.created[0],before=serializeCloudPlacement(source,p),after=serializeCloudPlacement(copy,p);
 assert.equal(copy.id,'fresh-1');assert.equal(copy.cloudId,undefined);assert.equal(copy.cloudRaw.id,undefined);assert.equal(copy.cloudRaw.placement_id,undefined);assert.equal(copy.cloudRaw.placementId,undefined);
 assert.equal(copy.patternId,'pattern');assert.equal(after.patternId,'saved-pattern');assert.equal(after.startMs,6258.5);
 assert.deepEqual({...after,startMs:before.startMs},before);assert.deepEqual(copy.custom,source.custom);assert.deepEqual(copy.cloudRaw.unknown,source.cloudRaw.unknown);
 assert.equal(plan.clips.length,2);assert.equal(plan.audioClips,p.audioClips);assert.deepEqual(plan.audioOps,[]);assert.equal(clipboard.assertCurrent(plan,p),true);
});
await check('group paste preserves fractional relative onsets lengths and vertical separation',()=>{
 const p=project(),other=clone(source);other.id='placement-2';other.cloudId='saved-second';other.track=1;other.laneId='lane-1';other.cloudTrackIndex=1;other.start=2.071;other.cloudRaw.id='saved-second';other.cloudRaw.startMs=1035.5;p.clips.push(other);
 const clipboard=make();clipboard.copy({project:p,selectedIds:['placement','placement-2']});
 const plan=clipboard.paste({project:p,at:8.013,track:1});assert.deepEqual(plan.created.map(clip=>[clip.start,clip.track,clip.length]),[[8.013,1,6.25],[10.071,2,6.25]]);
 assert.deepEqual(plan.created.map(clip=>serializeCloudPlacement(clip,p).laneId),['lane-1','lane-2']);
});
await check('duplicate starts at selection end and leaves previous clipboard intact',()=>{
 const p=project(),clipboard=make();clipboard.copy({project:p,selectedIds:['audio']});const previous=clipboard.snapshot();
 const plan=clipboard.duplicate({project:p,selectedIds:['placement']});assert.equal(plan.created[0].start,source.start+source.length);assert.deepEqual(clipboard.snapshot(),previous);
});
await check('pattern cut removes selected placements once and paste uses shared pattern',()=>{
 const p=project(),clipboard=make(),plan=clipboard.cut({project:p,selectedIds:['placement']});
 assert.equal(plan.clips.length,0);assert.equal(p.clips.length,1);assert.equal(plan.audioClips,p.audioClips);assert.equal(plan.changed,true);
 const next={...p,clips:plan.clips};const pasted=clipboard.paste({project:next,at:0});assert.equal(pasted.created[0].patternId,'pattern');assert.equal(pasted.created[0].start,0);assert.equal(pasted.created[0].cloudRaw.loopPhaseMs,127.125);
});
await check('audio duplicate creates exact same-lane insert/inverse without fake local audio',()=>{
 const p=freeze(project()),clipboard=make(),plan=clipboard.duplicate({project:p,selectedIds:['audio']});
 assert.equal(plan.audioClips,p.audioClips);assert.equal(plan.created.length,0);assert.deepEqual(plan.createdIds,['fresh-1']);
 assert.deepEqual(plan.audioOps,[{op:'insert',id:'fresh-1',source_id:'audio',start_ms:(audio.start+audio.length)*500,duration_sec:.5625,audio_offset_sec:.1235}]);
 assert.deepEqual(plan.inverseAudioOps,[{op:'remove',id:'fresh-1',expected:{start_ms:(audio.start+audio.length)*500,duration_sec:.5625,audio_offset_sec:.1235}}]);
 assert.equal('volume' in plan.audioOps[0],false);assert.equal('lane_id' in plan.audioOps[0],false);
});
await check('audio copy paste dispatches one documented batch and retains real reload receipt',async()=>{
 const p=project(),clipboard=make();clipboard.copy({project:p,selectedIds:['audio']});const plan=clipboard.paste({project:p,at:8.001}),calls=[],receipts=[];
 const controller=new CloudRangeEditController({getProject:()=>p,getScope:()=>({load:1,context:2}),flush:async()=>clipboard.assertCurrent(plan,p),cloudCall:async(name,args)=>{calls.push({name,args});return{ok:true,replay:false,engine_reload_required:true};},onCommitted:receipt=>receipts.push(receipt)});
 const result=await controller.applyBatch(plan.audioOps,{inverseOps:plan.inverseAudioOps});
 assert.deepEqual(calls,[{name:'apply_clip_batch',args:{project_id:'project',track_id:'context',ops:plan.audioOps}}]);
 assert.equal(result.status,'committed');assert.equal(result.receipt.engine_reload_required,true);assert.equal(result.canUndo,true);assert.equal(receipts.length,1);
});
await check('mixed paste keeps patterns and audio intents separate without claiming atomicity',()=>{
 const p=project(),clipboard=make();clipboard.copy({project:p,selectedIds:['placement','audio']});const plan=clipboard.paste({project:p,at:4.013});
 assert.equal(plan.created.length,1);assert.equal(plan.audioOps.length,1);assert.equal(plan.audioClips.length,1);assert.equal(plan.clips.length,2);assert.equal(plan.created[0].start,4.013);assert.equal(plan.audioOps[0].start_ms,3003.5);
});
await check('audio cut prepares guarded deletes without changing source selection or the previous clipboard',()=>{
 const p=project(),clipboard=make();clipboard.copy({project:p,selectedIds:['placement']});const previous=clipboard.snapshot(),before=clone(p);
 const plan=clipboard.cut({project:p,selectedIds:['placement','audio']});assert.equal(plan.requiresNativeCut,true);assert.deepEqual(plan.audioOps,[{op:'remove',id:'audio',expected:{start_ms:1003.5,duration_sec:.5625,audio_offset_sec:.1235}}]);assert.deepEqual(plan.clips,[]);assert.deepEqual(plan.audioClips,[]);assert.deepEqual(p,before);assert.deepEqual(clipboard.snapshot(),previous);
});
await check('same-lane audio limit rejects cross-lane mixed paste before returning partial changes',()=>{
 const p=project(),clipboard=make();clipboard.copy({project:p,selectedIds:['placement','audio']});const before=clone(p);
 assert.throws(()=>clipboard.paste({project:p,at:8,track:1}),/source lane/);assert.deepEqual(p,before);
});
await check('project tempo live-source and dispatch fences reject stale metadata',()=>{
 const p=project(),clipboard=make();clipboard.copy({project:p,selectedIds:['audio']});
 assert.throws(()=>clipboard.paste({project:{...p,id:'other',cloud:{...p.cloud,projectId:'other'}},at:4}),/another project/);
 assert.throws(()=>clipboard.paste({project:{...p,bpm:130},at:4}),/tempo changed/);
 const plan=clipboard.paste({project:p,at:4});p.audioClips[0].offset+=.01;
 assert.throws(()=>clipboard.assertCurrent(plan,p),/Playlist changed/);assert.equal(clipboard.paste({project:p,at:4}).audioOps[0].audio_offset_sec,.1235,'a copy keeps its window when its source is trimmed later');
 p.audioClips=[];assert.throws(()=>clipboard.paste({project:p,at:4}),/no longer in the project/);
});
await check('unknown source offset truncation and unresolved durable identity never default to zero',()=>{
 for(const change of [clip=>clip.offsetKnown=false,clip=>delete clip.cloudRaw.audioOffsetSec,clip=>clip.cloudRaw.id='wrong',clip=>clip.cloudRaw.truncated=true]){
  const p=project();change(p.audioClips[0]);assert.throws(()=>make().copy({project:p,selectedIds:['audio']}));
 }
});
await check('fresh IDs avoid local durable copied and earlier unaccepted paste identities',()=>{
 const p=project();let i=0;const candidates=['placement','saved-placement','audio','fresh','fresh','fresh-2'],clipboard=new PlaylistClipboard({idFactory:()=>candidates[i++]});clipboard.copy({project:p,selectedIds:['placement']});
 assert.equal(clipboard.paste({project:p,at:4}).created[0].id,'fresh');assert.equal(clipboard.paste({project:p,at:8}).created[0].id,'fresh-2');
 assert.throws(()=>new PlaylistClipboard({idFactory:()=> 'placement'}).duplicate({project:p,selectedIds:['placement']}),/fresh identity/);
});
await check('empty selection is no-op and stale selection does not clear useful clipboard',()=>{
 const p=project(),clipboard=make();clipboard.copy({project:p,selectedIds:['placement']});const previous=clipboard.snapshot();
 assert.equal(clipboard.copy({project:p,selectedIds:[]}),null);assert.deepEqual(clipboard.snapshot(),previous);assert.equal(clipboard.cut({project:p,selectedIds:[]}).changed,false);assert.equal(clipboard.duplicate({project:p,selectedIds:[]}).changed,false);
 assert.throws(()=>clipboard.copy({project:p,selectedIds:['placement','missing']}),/selection changed/);assert.deepEqual(clipboard.snapshot(),previous);
});


const ack={ok:true,applied:true,projectId:'project',engine_reload_required:false};
function nativeCutPlans(clipboard,plan){return clipboard.cutReadRequests(plan).map((request,index)=>({projectId:plan.projectId,operation:'delete',dry_run:true,applied:false,ripple:false,idempotency_key:request.idempotency_key,lane_ids:request.lane_ids,start_ms:request.start_ms,end_ms:request.end_ms,ops:[clone(plan.audioOps[index])],inverse_ops:[{op:'restore',id:plan.audioOps[index].id,...clone(plan.audioOps[index].expected)}]}));}
function cutCanonical(p,plan){return{...clone(p),clips:clone(plan.clips),audioClips:clone(plan.audioClips)};}
function restoredAudio(op,template=audio){return{...clone(template),id:op.id,cloudId:op.id,start:op.start_ms/500,length:op.duration_sec/.5,offset:op.audio_offset_sec/.5,cloudRaw:{...clone(template.cloudRaw),id:op.id,startMs:op.start_ms,durationSec:op.duration_sec,audioOffsetSec:op.audio_offset_sec}};}
await check('native Cut planning retains exact authenticated restore inverses and ignores unselected overlap edits',()=>{
 const p=project(),clipboard=make(),plan=clipboard.cut({project:p,selectedIds:['audio']}),requests=clipboard.cutReadRequests(plan),native=nativeCutPlans(clipboard,plan);assert.deepEqual(requests[0],{project_id:'project',track_id:'context',lane_ids:['lane-1'],operation:'delete',start_ms:1003.5,end_ms:1566,ripple:false,idempotency_key:requests[0].idempotency_key,dry_run:true});assert.deepEqual(clipboard.cutReadRequests(plan),requests,'dry-run keys are stable for this one captured Cut');native[0].ops.push({op:'remove',id:'unselected-overlap',expected:{start_ms:1003.5,duration_sec:.5625,audio_offset_sec:0}});native[0].inverse_ops.push({op:'restore',id:'unselected-overlap',start_ms:1003.5,duration_sec:.5625,audio_offset_sec:0});const prepared=clipboard.prepareCut(plan,native);assert.deepEqual(prepared.audioOps,plan.audioOps);assert.deepEqual(prepared.inverseAudioOps,[{op:'restore',id:'audio',start_ms:1003.5,duration_sec:.5625,audio_offset_sec:.1235}]);assert.equal(prepared.serverAuthoredInverse,true);assert.deepEqual(plan.inverseAudioOps,[],'preparing does not mutate the captured public plan');assert.equal(clipboard.snapshot(),null);
});
await check('audio Cut is published only after acknowledgement and all mixed clips are canonically absent',()=>{
 const p=project(),clipboard=make();clipboard.copy({project:p,selectedIds:['placement']});const previous=clipboard.snapshot(),plan=clipboard.cut({project:p,selectedIds:['placement','audio']}),removed=cutCanonical(p,plan);assert.throws(()=>clipboard.confirmCut(plan,{project:removed,receipt:ack}),/native.*inverse/i);clipboard.prepareCut(plan,nativeCutPlans(clipboard,plan));for(const receipt of [{ok:true,applied:false},{ok:true,dry_run:true},{},{ok:true,projectId:'other'}])assert.throws(()=>clipboard.confirmCut(plan,{project:removed,receipt}));assert.throws(()=>clipboard.confirmCut(plan,{project:{...removed,clips:clone(p.clips)},receipt:ack}),/not confirmed removal/);assert.deepEqual(clipboard.snapshot(),previous);clipboard.confirmCut(plan,{project:removed,receipt:ack});const confirmed=clipboard.snapshot();assert.equal(confirmed.mode,'cut');assert.equal(confirmed.entries.length,2);assert.equal(confirmed.nativeRestores[0].id,'audio');
});
await check('Cut paste restores the same archived audio UUID with only its start changed and consumes once after confirmation',()=>{
 const p=project(),clipboard=make(),cut=clipboard.cut({project:p,selectedIds:['audio']}),removed=cutCanonical(p,cut);clipboard.prepareCut(cut,nativeCutPlans(clipboard,cut));clipboard.confirmCut(cut,{project:removed,receipt:ack});const plan=clipboard.paste({project:removed,at:8.001});assert.deepEqual(plan.audioOps,[{op:'restore',id:'audio',start_ms:4000.4999999999995,duration_sec:.5625,audio_offset_sec:.1235}]);assert.deepEqual(plan.createdIds,['audio']);assert.equal(plan.serverAuthoredOps,true);assert.equal(plan.consumesCut,true);assert.equal('source_id' in plan.audioOps[0],false);assert.deepEqual(plan.inverseAudioOps,[{op:'remove',id:'audio',expected:{start_ms:plan.audioOps[0].start_ms,duration_sec:.5625,audio_offset_sec:.1235}}]);assert.throws(()=>clipboard.confirmPaste(plan,{project:removed,receipt:ack}),/not confirmed every restored/);const actual={...removed,audioClips:[restoredAudio(plan.audioOps[0])]};assert.equal(clipboard.confirmPaste(plan,{project:actual,receipt:ack}).consumed,true);assert.equal(clipboard.snapshot(),null);assert.equal(clipboard.paste({project:actual,at:12}).changed,false);assert.throws(()=>clipboard.confirmPaste(plan,{project:actual,receipt:ack}),/unchanged Paste plan/);
});
await check('mixed Cut paste retains relative pattern phase and requires canonical pattern confirmation before consuming',()=>{
 const p=project(),clipboard=make(),cut=clipboard.cut({project:p,selectedIds:['placement','audio']}),removed=cutCanonical(p,cut);clipboard.prepareCut(cut,nativeCutPlans(clipboard,cut));clipboard.confirmCut(cut,{project:removed,receipt:ack});const plan=clipboard.paste({project:removed,at:8});assert.equal(plan.created.length,1);assert.equal(plan.audioOps.length,1);assert.equal(plan.created[0].start,8);assert.equal(plan.created[0].cloudRaw.loopPhaseMs,source.cloudRaw.loopPhaseMs);const actual={...removed,audioClips:[restoredAudio(plan.audioOps[0])]};assert.throws(()=>clipboard.confirmPaste(plan,{project:actual,receipt:ack}),/every restored pattern/);actual.clips=[{...clone(plan.created[0]),id:'server-placement',cloudId:'server-placement',cloudRaw:{...clone(plan.created[0].cloudRaw),id:'server-placement'}}];assert.equal(clipboard.confirmPaste(plan,{project:actual,receipt:ack}).consumed,true);
});
await check('native Cut proof rejects wrong request project, timing, operation, omitted or fabricated restore identities',()=>{
 for(const change of [r=>r.projectId='other',r=>r.idempotency_key='foreign-key',r=>r.lane_ids=['other-lane'],r=>r.start_ms++,r=>r.ops[0].expected.audio_offset_sec=0,r=>r.inverse_ops[0].duration_sec=1,r=>r.inverse_ops[0].id='new-audio',r=>r.inverse_ops[0].op='insert',r=>r.inverse_ops[0].lane_id='new-lane',r=>r.inverse_ops.push(clone(r.inverse_ops[0])),r=>r._truncated=true,r=>r.dry_run=false]){const p=project(),clipboard=make(),plan=clipboard.cut({project:p,selectedIds:['audio']}),native=nativeCutPlans(clipboard,plan);change(native[0]);assert.throws(()=>clipboard.prepareCut(plan,native));assert.equal(clipboard.snapshot(),null);}
});
await check('changed clipboard, public plan, source lanes and already-undone Cut cannot authorize archived restore',()=>{
 const p=project(),clipboard=make(),cut=clipboard.cut({project:p,selectedIds:['audio']}),native=nativeCutPlans(clipboard,cut),removed=cutCanonical(p,cut);clipboard.prepareCut(cut,native);clipboard.copy({project:p,selectedIds:['placement']});const saved=clipboard.confirmCut(cut,{project:removed,receipt:ack});assert.equal(clipboard.snapshot().entries[0].clip.id,'placement','a newer copy stays on the clipboard');assert.equal(clipboard.paste({project:removed,at:8,cut:saved}).audioOps[0].id,'audio','a Paste that was waiting for the Cut still gets it');const tampered=clipboard.cut({project:p,selectedIds:['audio']});tampered.audioOps[0].id='new-id';assert.throws(()=>clipboard.cutReadRequests(tampered),/unchanged/);
 const other=make(),plan=other.cut({project:p,selectedIds:['audio']});other.prepareCut(plan,nativeCutPlans(other,plan));other.confirmCut(plan,{project:cutCanonical(p,plan),receipt:ack});assert.throws(()=>other.paste({project:p,at:8}),/already restored/);assert.throws(()=>other.paste({project:removed,at:8,track:2}),/source lanes/);assert.throws(()=>other.paste({project:{...removed,cloud:{...removed.cloud,timelineLaneIds:['lane-0','changed']}},at:8}),/no longer exists/);
});
await check('several selected audio clips prepare one guarded batch and keep each source window and lane',()=>{
 const p=project(),second=clone(audio);Object.assign(second,{id:'audio-two',cloudId:'audio-two',start:4.007,track:2,laneId:'lane-2'});Object.assign(second.cloudRaw,{id:'audio-two',laneId:'lane-2',startMs:2003.5});p.audioClips.push(second);const clipboard=make(),plan=clipboard.cut({project:p,selectedIds:['audio','audio-two']}),removed=cutCanonical(p,plan),native=nativeCutPlans(clipboard,plan);assert.equal(new Set(clipboard.cutReadRequests(plan).map(r=>r.idempotency_key)).size,2);const prepared=clipboard.prepareCut(plan,native);assert.equal(prepared.audioOps.length,2);clipboard.confirmCut(plan,{project:removed,receipt:ack});const paste=clipboard.paste({project:removed,at:6.007});assert.deepEqual(paste.audioOps.map(op=>[op.id,op.start_ms,op.duration_sec,op.audio_offset_sec]),[['audio',3003.5,.5625,.1235],['audio-two',4003.5,.5625,.1235]]);assert.equal(new Set(paste.audioOps.map(op=>op.id)).size,paste.audioOps.length,'no restore-plus-update duplicate identities');
});
await check('worker ID reallocation cannot invalidate a durable copied audio source or dispatch plan',()=>{
 const p=project();Object.assign(p.audioClips[0],{engineClipId:3,engineTrackId:8,cloudRuntime:{id:3,mozart_track_id:8,session_epoch:1}});const clipboard=make();clipboard.copy({project:p,selectedIds:['audio']});Object.assign(p.audioClips[0],{engineClipId:91,engineTrackId:19,cloudRuntime:{id:91,mozart_track_id:19,session_epoch:2}});const plan=clipboard.paste({project:p,at:8});assert.equal(plan.audioOps[0].source_id,'audio');Object.assign(p.audioClips[0],{engineClipId:102,engineTrackId:24,cloudRuntime:{id:102,mozart_track_id:24,session_epoch:3}});assert.equal(clipboard.assertCurrent(plan,p),true);
 for(const change of [clip=>{clip.length+=.125;clip.cloudRaw.durationSec+=.0625;},clip=>clip.cloudRaw.audioFileId='replaced-source']){const changed=clone(p),replaced=change(changed.audioClips[0])==='replaced-source';if(replaced)assert.throws(()=>clipboard.paste({project:changed,at:8}),/was replaced/);else assert.equal(clipboard.paste({project:changed,at:8}).audioOps[0].duration_sec,.5625);assert.throws(()=>clipboard.assertCurrent(plan,changed),/Playlist changed/);}
});
await check('a Cut with pattern clips that are gone already brings back only its audio',()=>{
 const p=project(),clipboard=make(),value=clipboard.copy({project:p,selectedIds:['placement','audio']}),without={...clone(p),clips:[]},plan=clipboard.cut({project:without,selectedIds:['audio'],rest:{...value,entries:value.entries.filter(entry=>entry.kind==='pattern')}});
 clipboard.prepareCut(plan,nativeCutPlans(clipboard,plan));const removed=cutCanonical(without,plan),saved=clipboard.confirmCut(plan,{project:removed,receipt:ack}),paste=clipboard.paste({project:removed,at:4,audioOnly:true,cut:saved});
 assert.deepEqual([paste.created.length,paste.audioOps.length],[0,1]);assert.ok(Math.abs(paste.audioOps[0].start_ms-(4+audio.start-source.start)*500)<1e-6,'the distance to the pattern clip stays');
 const whole=restoredAudio({...paste.audioOps[0],start_ms:Math.round(paste.audioOps[0].start_ms)});assert.equal(clipboard.confirmPaste(paste,{project:{...removed,audioClips:[whole]},receipt:ack}).consumed,true,'Freestyle saves whole milliseconds');
});
console.log(`playlist-clipboard: ${checks} cases passed`);

{// Freestyle keeps six decimals of a position and a length: a take of 3.1466666666666665 seconds can be cut, and nothing further off is accepted.
 const range=(ms,sec)=>{const p=project(),clipboard=make(),plan=clipboard.cut({project:p,selectedIds:['audio']}),native=nativeCutPlans(clipboard,plan);native[0].end_ms+=ms;native[0].ops[0].expected.duration_sec+=sec;native[0].inverse_ops[0].duration_sec+=sec;return()=>clipboard.prepareCut(plan,native);};
 assert.doesNotThrow(range(3.4e-7,3.4e-7));assert.throws(range(1e-4,0),/another audio Cut planning range/);assert.throws(range(0,1e-4),/must remove and exactly restore/);
}
