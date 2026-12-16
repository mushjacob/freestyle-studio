/** The Piano roll's channel list and target in an FL Studio project (fl-piano-channels.js). */
import test from 'node:test';
import assert from 'node:assert/strict';
import {flPianoChannels,flPianoEntryFor,flPianoTarget,rackRowIdFor} from './fl-piano-channels.js';
import {projectRackView} from './project-rack-view.js';
import {emptyRackSourceTemplate,emptyRackSource} from './rack-empty-score.js';
import {attachPatternSource} from './cloud-session.js';

// The shape of a real FL-shaped project (RecRig1213): FL's channel list in `dawView.channels`, one lane per channel,
// one source per channel in each pattern that uses it, plus Playlist track lanes that are not channels.
const flexSource=id=>({id,kind:'plugin',laneId:'flex-lane',instrumentType:'native',name:'Surge XT',rackId:'fl:4',dawRef:{daw:'fl',channel:4,name:'FLEX Bass'},order:0,volume:1,muted:false,solo:false,busId:'master'});
const kickSource=id=>({id,kind:'sample',audioFileId:'asset-kick',name:'Basic 808 Kick.wav',rackId:'fl:0',dawRef:{daw:'fl',channel:0,name:'808 Kick'},order:0,volume:1,muted:false,solo:false,busId:'master',rootPitch:60,samplePlaybackMode:'one-shot'});
const patternDto=(id,name,sources)=>({id,name,ppq:96,bars:1,lengthTicks:384,pattern:{version:1,sources,events:[]}});
const project=(selectedPattern='new')=>({id:'project',selectedPattern,
 dawView:{daw:'fl',channels:[
  {channel:0,name:'808 Kick',group:'Unsorted',kind:'sampler',laneId:'kick-lane'},
  {channel:1,name:'808 Clap',group:'Unsorted',kind:'sampler',laneId:'clap-lane'},
  {channel:4,name:'FLEX Bass',group:'Unsorted',kind:'plugin',laneId:'flex-lane'},
  {channel:5,name:'loop_E',group:'Audio',kind:'audio',laneId:'audio-lane'},
  {channel:11,name:'Insert 7 - Volume',group:'Automation',kind:'automation',laneId:'auto-lane'}]},
 lanes:[
  {id:'audio-lane',kind:'audio',name:'loop_E',order:0,dawRef:{daw:'fl',channel:5,track:1}},
  {id:'track-2',kind:'instrument',name:'Track 2',order:1,trackType:'pattern',pluginChain:[],dawRef:{daw:'fl',track:2}},
  {id:'kick-lane',kind:'instrument',name:'808 Kick',order:2,trackType:'pattern',pluginChain:[],dawRef:{daw:'fl',channel:0}},
  {id:'clap-lane',kind:'instrument',name:'808 Clap',order:3,trackType:'pattern',pluginChain:[],dawRef:{daw:'fl',channel:1}},
  {id:'flex-lane',kind:'instrument',name:'FLEX Bass',order:4,instrumentType:'native',dawRef:{daw:'fl',channel:4}},
  {id:'auto-lane',kind:'instrument',name:'Insert 7 - Volume',order:5,trackType:'pattern',pluginChain:[],dawRef:{daw:'fl',channel:11}}],
 patterns:[
  patternDto('boof','Boof',[flexSource('boof-flex'),kickSource('boof-kick')]),
  patternDto('two','Boof #2',[flexSource('two-flex')]),
  patternDto('new','Pattern 9',[])]});
/** The Channel Rack's display rows as app.js builds them from the project rack view. */
function rackRows(selectedPattern){
 const input=project(selectedPattern);input.cloud={rawProject:input};
 input.channels=input.patterns.flatMap(pattern=>pattern.pattern.sources.map(source=>({id:`${pattern.id}:${source.id}`,patternSource:true,patternId:pattern.id,sourceId:source.id,name:source.name})));
 const view=projectRackView(input);
 return view.rows.map(row=>({id:row.id,channel:row.current.status==='bound'?{id:row.current.membership.channelId??`${row.current.membership.patternId}:${row.current.membership.sourceId}`,name:row.current.membership.source.name}:null,model:row}));
}

test('the list is FL\'s instrument channels, once each, by FL name: no track lanes, audio, automation or per-pattern sources',()=>{
 const entries=flPianoChannels(rackRows('new'));
 assert.deepEqual(entries.map(entry=>[entry.channel,entry.name,entry.kind]).sort((a,b)=>a[0]-b[0]),[[0,'808 Kick','sample'],[1,'808 Clap','sample'],[4,'FLEX Bass','plugin']]);
 assert.equal(entries.filter(entry=>entry.name==='FLEX Bass').length,1);
 assert.ok(!entries.some(entry=>/Surge XT|Track 2|loop_E|Volume/.test(entry.name)));
 assert.ok(entries.every(entry=>entry.channelId===null),'the new pattern uses no channel yet');
});

test('every instrument channel is usable: in the pattern, a plug-in, a sampler another pattern uses, a sampler nothing uses yet',()=>{
 const byChannel=Object.fromEntries(flPianoChannels(rackRows('new')).map(entry=>[entry.channel,entry]));
 assert.equal(byChannel[4].usable,true);assert.equal(byChannel[0].usable,true,'a sampler another pattern uses');
 assert.equal(byChannel[1].usable,true,'a sampler no pattern has used: FL Studio is its sound');
 const inPattern=flPianoChannels(rackRows('boof')).find(entry=>entry.channel===4);
 assert.equal(typeof inPattern.channelId,'string');assert.equal(inPattern.usable,true);
});

test('the entry picked for an unused channel is the rack row whose source carries the FL identity (the rack path)',()=>{
 const rows=rackRows('new'),entry=flPianoChannels(rows).find(item=>item.name==='FLEX Bass'),row=rows.find(item=>item.id===entry.rowId);
 const made=emptyRackSourceTemplate(row);
 assert.equal(made.source.rackId,'fl:4');assert.deepEqual(made.source.dawRef,{daw:'fl',channel:4,name:'FLEX Bass'});assert.equal(made.source.laneId,'flex-lane');
 assert.equal(Object.hasOwn(made.source,'id'),false,'the caller allocates a fresh source id, never the lane id');
});

test('a new pattern opens on an instrument channel, not on an audio channel or a lane',()=>{
 const rows=rackRows('new');
 for(const selected of ['audio-lane','track-2',undefined,null,'missing']){
  const target=flPianoTarget(rows,selected);
  assert.equal(target.name,'FLEX Bass',`selection ${selected}`);assert.equal(target.channelId,null);assert.equal(target.usable,true);
 }
 assert.equal(flPianoTarget(rows,'flex-lane').name,'FLEX Bass','the channel\'s own lane is that channel');
 assert.equal(flPianoTarget(rows,'boof:boof-kick').name,'808 Kick','another pattern\'s source of a channel is that channel');
 const kickRow=rows.find(row=>row.model.fl?.channel===0).id,clapRow=rows.find(row=>row.model.fl?.channel===1).id;
 assert.equal(flPianoTarget(rows,'audio-lane',{selectedRow:kickRow}).name,'808 Kick','the Channel Rack\'s selected row wins');
 assert.equal(flPianoTarget(rows,'audio-lane',{selectedRow:clapRow}).name,'808 Clap','a sampler no pattern has used yet is taken like any other');
});

test('a pattern that has instrument channels keeps the Piano roll on one of them and adds nothing',()=>{
 const rows=rackRows('boof'),entries=flPianoChannels(rows),flex=entries.find(entry=>entry.channel===4),kick=entries.find(entry=>entry.channel===0);
 assert.equal(flPianoTarget(rows,flex.channelId),null,'a channel of this pattern is fine as it is');
 assert.equal(flPianoTarget(rows,kick.channelId),null);
 assert.equal(flPianoTarget(rows,'audio-lane').channelId!=null,true);
 assert.equal(flPianoTarget(rows,'two:two-flex').channelId,flex.channelId,'the same FL channel in this pattern');
 assert.equal(flPianoTarget(rows,'flex-lane').channelId,flex.channelId);
 assert.equal(flPianoTarget(rackRows('two'),'boof:boof-kick').name,'FLEX Bass','an unused channel is not added while the pattern has another');
});

test('entry lookup and non-FL input',()=>{
 const rows=rackRows('boof');
 assert.equal(flPianoEntryFor(rows,'audio-lane'),null);assert.equal(flPianoEntryFor(rows,null),null);
 assert.equal(flPianoEntryFor(rows,'flex-lane').name,'FLEX Bass');
 assert.deepEqual(flPianoChannels(null),[]);assert.deepEqual(flPianoChannels([{id:'a',channel:{id:'a'},model:null}]),[]);
 assert.equal(flPianoTarget([],'x'),null);
 assert.deepEqual(flPianoChannels([{id:'r',channel:null,model:{binding:{kind:'plugin',laneId:'l'},kind:'plugin',memberships:[]}}]),[],'a Studio lane row is not an FL channel');
});

// Owner report (round 6): steps could be entered on "808 HiHat" and "Midnight" only; Kick and Snare answered
// "A sample source needs its explicit canonical audioFileId". An FL sampler's sound is FL Studio's own file, so its
// source carries FL's identity and no Freestyle audio file.
test('an FL sampler no pattern uses yet gets a source from its FL identity, or the one Freestyle offers',()=>{
 const rows=rackRows('new'),clap=rows.find(row=>row.model.fl?.channel===1),made=emptyRackSourceTemplate(clap);
 assert.deepEqual(made.source,{kind:'sample',rackId:'fl:1',dawRef:{daw:'fl',channel:1,name:'808 Clap',group:'Unsorted'},name:'808 Clap'});
 const input=project('new');input.cloud={rawProject:input};input.channels=[];
 input.dawView.channels[1].sourceTemplate={id:'fl-ch-1',name:'808 Clap',kind:'sample',rackId:'fl:1',dawRef:{daw:'fl',channel:1,name:'808 Clap'},outputLaneId:'clap-lane',busId:'master',volume:.78125,muted:false,solo:false};
 const offered=projectRackView(input).rows.find(row=>row.fl?.channel===1);
 assert.deepEqual(emptyRackSource(offered,{id:'fresh'}),{name:'808 Clap',kind:'sample',rackId:'fl:1',dawRef:{daw:'fl',channel:1,name:'808 Clap'},outputLaneId:'clap-lane',busId:'master',volume:.78125,muted:false,solo:false,id:'fresh'});
 // Another channel's template is never used.
 input.dawView.channels[1].sourceTemplate.rackId='fl:0';input.dawView.channels[1].sourceTemplate.dawRef.channel=0;
 assert.equal(emptyRackSourceTemplate(projectRackView(input).rows.find(row=>row.fl?.channel===1)).source.rackId,'fl:1');
});

test('an FL channel\'s source attaches to a pattern without a Freestyle audio file or lane; any other sample still needs one',()=>{
 const make=()=>{const pattern={id:'p1',name:'Pattern 1',bars:1,steps:{},notes:{},cloudSources:{},cloudRaw:patternDto('p1','Pattern 1',[])};return{project:{channels:[],patterns:[pattern]},pattern};};
 for(const source of [{id:'s1',kind:'sample',rackId:'fl:1',name:'808 Clap'},{id:'s2',kind:'sample',dawRef:{daw:'fl',channel:1},name:'808 Clap'},{id:'s3',kind:'plugin',rackId:'fl:4',dawRef:{daw:'fl',channel:4},name:'FLEX Bass'}]){
  const {project,pattern}=make(),channel=attachPatternSource(project,pattern,source);
  assert.equal(pattern.cloudSources[channel.id],source.id);assert.equal(channel.type,source.kind==='plugin'?'instrument':'sample');assert.equal(pattern.steps[channel.id].length,16);
 }
 const {project,pattern}=make();
 assert.throws(()=>attachPatternSource(project,pattern,{id:'s4',kind:'sample',rackId:'rack-1',name:'Loose'}),/audioFileId/);
 assert.throws(()=>attachPatternSource(project,pattern,{id:'s5',kind:'plugin',name:'Loose'}),/laneId/);
});

test('a followed channel the shown pattern does not use is found by its FL channel, and an unknown one has no row',()=>{
 const row=(id,channel,fl,memberships=[],lane=null)=>({id,channel,model:{binding:{kind:'fl-channel',channel:fl},kind:'sample',fl:{kind:'sampler',name:id},memberships,lane}});
 const rows=[row('row-kick',null,0,[{channelId:'kick-in-boof'}],{id:'kick-lane'}),row('row-flex',{id:'flex-here'},4)];
 assert.equal(rackRowIdFor(rows,'flex-here'),'row-flex');
 assert.equal(rackRowIdFor(rows,'kick-in-boof'),'row-kick');
 assert.equal(rackRowIdFor(rows,'kick-lane'),'row-kick');
 assert.equal(rackRowIdFor(rows,'pattern-unknown'),null);
 assert.equal(rackRowIdFor(rows,null),null);
 assert.equal(rackRowIdFor([{id:'plain',channel:{id:'plain'},model:null}],'plain'),'plain');
});
