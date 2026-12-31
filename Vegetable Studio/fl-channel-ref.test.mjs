import test from 'node:test';
import assert from 'node:assert/strict';
import {flChannelStripLaneId,flSourceRef,flLaneRef,isFlProject,flRowGroup,flChannelGroupOptions,filterRowsByGroup,FL_DEFAULT_CHANNEL_GROUPS,flViewProjectLists} from './fl-channel-ref.js';
import {currentProjectFolders} from './library-browser.js';
import {projectRackView,resolveRackMembership} from './project-rack-view.js';

// The shape Freestyle's FLP import produces today: an FL pattern is split into one Freestyle pattern per
// channel, each with a single source and `importSource.channel` naming the FL channel.
const sample=(id,file)=>({id,kind:'sample',audioFileId:`asset-${file}`,name:`${file}.wav`,order:0,volume:.78125,muted:false,solo:false,busId:'master',rootPitch:60,samplePlaybackMode:'one-shot'});
const plugin=(id,laneId)=>({id,kind:'plugin',laneId,instrumentType:'native',name:'Synth Bass',order:0,volume:1,muted:false,solo:false,busId:'master'});
const split=(id,name,flPattern,flChannel,channelName,source)=>({id,name,ppq:96,bars:1,lengthTicks:384,pattern:{version:1,sources:[source],events:[{id:`${id}-e`,type:'sample',sourceId:source.id,tick:0,velocity:.8}],importSource:{format:'flp',patternId:flPattern,channel:{id:flChannel,name:channelName,filterGroup:1}}}});
const project=()=>({id:'project',selectedPattern:'p3-hat',lanes:[
 {id:'audio-lane',kind:'audio',name:'loop_take_E',order:0},
 {id:'bass-lane',kind:'instrument',name:'Synth Bass',order:10},
],patterns:[
 split('p3-hat','Pattern 3',3,2,'Hat',sample('s1','hat')),
 split('p3-snare','Pattern 3',3,3,'Snare',sample('s2','snare')),
 split('b2-kick','Boof #2',2,0,'Kick',sample('s3','kick')),
 split('b2-hat','Boof #2',2,2,'Hat',sample('s4','hat')),
 split('b1-bass','Boof',1,4,'Synth Bass',plugin('s5','bass-lane')),
 split('b2-bass','Boof #2',2,4,'Synth Bass',plugin('s6','bass-lane')),
]});

test('reads FL identity from dawRef first, then a single-source FLP import, never from names',()=>{
 assert.deepEqual(flSourceRef({dawRef:{daw:'fl',channel:7,name:'Lead',group:'Synths'}},null),{channel:7,name:'Lead',group:'Synths'});
 const dto=split('x','P',1,5,'Clap',sample('a','clap'));
 assert.deepEqual(flSourceRef(dto.pattern.sources[0],dto),{channel:5,name:'Clap',group:null});
 const two={...dto,pattern:{...dto.pattern,sources:[sample('a','clap'),sample('b','hat')]}};
 assert.equal(flSourceRef(two.pattern.sources[0],two),null,'a multi-source pattern does not say which source is the channel');
 assert.equal(flSourceRef({dawRef:{daw:'logic',channel:1}},null),null);
 assert.equal(flSourceRef({dawRef:{daw:'fl',channel:-1}},null),null);
 assert.equal(flSourceRef({name:'Hat'},{pattern:{sources:[{}]}}),null);
 assert.deepEqual(flLaneRef({dawRef:{daw:'fl',channel:5,name:'Loop'}}),{channel:5,name:'Loop',group:null});
 assert.equal(isFlProject(project().patterns,[]),true);
 assert.equal(isFlProject([{id:'p',pattern:{sources:[],events:[]}}],[]),false);
});

test('FL groups: All, Unsorted, Audio, Automation, then named groups; default by kind',()=>{
 assert.deepEqual(FL_DEFAULT_CHANNEL_GROUPS,['Unsorted','Audio','Automation']);
 const rows=[{id:'a',kind:'sample'},{id:'b',kind:'audio'},{id:'c',kind:'plugin',fl:{group:'Synths'}},{id:'d',kind:'automation'}];
 assert.deepEqual(rows.map(flRowGroup),['Unsorted','Audio','Synths','Automation']);
 assert.deepEqual(flChannelGroupOptions(rows),['All','Unsorted','Audio','Automation','Synths']);
 assert.deepEqual(flChannelGroupOptions([]),['All','Unsorted','Audio','Automation'],'the built-in groups are always offered');
 assert.deepEqual(filterRowsByGroup(rows,'Unsorted').map(row=>row.id),['a']);
 assert.deepEqual(filterRowsByGroup(rows,'Audio').map(row=>row.id),['b']);
 assert.deepEqual(filterRowsByGroup(rows,'Synths').map(row=>row.id),['c']);
 assert.deepEqual(filterRowsByGroup(rows,'All').map(row=>row.id),['a','b','c','d']);
 assert.deepEqual(filterRowsByGroup(rows,'Gone').map(row=>row.id),['a','b','c','d'],'a group that no longer exists shows everything');
});

test('a split FL import lists each FL channel once, in FL channel order, with FL names',()=>{
 const view=projectRackView(project());
 assert.deepEqual(view.rows.map(row=>[row.fl?.channel??null,row.name,row.kind]),[
  [0,'Kick','sample'],[1,'loop_take_E','audio'],[2,'Hat','sample'],[3,'Snare','sample'],[4,'Synth Bass','plugin'],
 ],'the unnumbered audio lane takes the free FL number 1');
 const hat=view.rows.find(row=>row.fl?.channel===2);
 assert.equal(hat.memberships.length,2,'the hat of Pattern 3 and of Boof #2 is one channel');
 assert.equal(resolveRackMembership(hat,'p3-hat').status,'bound');
 assert.equal(resolveRackMembership(hat,'b2-hat').membership.sourceId,'s4');
 const bass=view.rows.find(row=>row.fl?.channel===4);
 assert.equal(bass.lane?.id,'bass-lane','the instrument lane attaches to the FL channel row, no extra unused row');
 assert.equal(view.rows.filter(row=>row.lane?.id==='bass-lane').length,1);
 assert.equal(view.diagnostics.filter(item=>item.code==='rack_names_differ').length,0,'file names differing from the FL name are not a conflict');
 assert.deepEqual(view.rows.map(flRowGroup),['Unsorted','Audio','Unsorted','Unsorted','Unsorted']);
});

test('an audio lane with an FL channel takes its FL place; projects not from FL keep audio lanes out of the rack',()=>{
 const input=project();input.lanes[0].dawRef={daw:'fl',channel:1,name:'Loop'};
 const view=projectRackView(input);
 assert.deepEqual(view.rows.map(row=>[row.fl?.channel,row.name]),[[0,'Kick'],[1,'Loop'],[2,'Hat'],[3,'Snare'],[4,'Synth Bass']]);
 const plain={id:'project',selectedPattern:'A',lanes:[{id:'audio',kind:'audio',name:'Audio lane'}],patterns:[{id:'A',name:'A',ppq:96,bars:1,lengthTicks:384,pattern:{version:1,sources:[],events:[]}}]};
 assert.equal(projectRackView(plain).rows.length,0);
});

test('dawRef sources in one multi-channel pattern each keep their own FL row',()=>{
 const pattern={id:'P',name:'Pattern 1',ppq:96,bars:1,lengthTicks:384,pattern:{version:1,events:[],sources:[
  {...sample('k','kick'),dawRef:{daw:'fl',channel:0,name:'Kick'}},
  {...sample('h','hat'),dawRef:{daw:'fl',channel:1,name:'Hat',group:'Drums'}},
 ]}};
 const view=projectRackView({id:'project',selectedPattern:'P',lanes:[],patterns:[pattern]});
 assert.deepEqual(view.rows.map(row=>[row.fl.channel,row.name,flRowGroup(row)]),[[0,'Kick','Unsorted'],[1,'Hat','Drums']]);
 assert.deepEqual(flChannelGroupOptions(view.rows),['All','Unsorted','Audio','Automation','Drums']);
});

test('FL imports: per-sample playback lanes are not channels; an unnumbered audio lane fills the free FL number',()=>{
 const input=project();
 input.lanes.push({id:'pattern-hat',kind:'instrument',trackType:'pattern',pluginChain:[],name:'Hat',order:1});
 input.lanes.find(lane=>lane.id==='bass-lane').trackType='pattern';
 input.lanes.find(lane=>lane.id==='bass-lane').pluginChain=[];
 input.patterns.push(split('b2-clap','Boof #2',2,1,'Clap',sample('s7','clap')));
 const view=projectRackView(input);
 assert.deepEqual(view.rows.map(row=>[row.fl.channel??null,row.name,row.kind,!!row.fl.inferred]),[
  [0,'Kick','sample',false],[1,'Clap','sample',false],[2,'Hat','sample',false],[3,'Snare','sample',false],[4,'Synth Bass','plugin',false],[null,'loop_take_E','audio',false],
 ],'no free number below the last channel: it is listed after them, unnumbered');
 assert.equal(view.rows.find(row=>row.fl.channel===4).lane.id,'bass-lane','a lane a plug-in source plays through stays attached');
});

test('a lane with a plug-in in a project not from FL is still listed as an unused instrument',()=>{
 const view=projectRackView({id:'project',selectedPattern:'A',lanes:[{id:'pad',kind:'instrument',trackType:'plugin',pluginChain:[{type:'pad-synth'}],name:'Pad'},{id:'p',kind:'instrument',trackType:'pattern',pluginChain:[],name:'Pattern 1'}],patterns:[{id:'A',name:'A',ppq:96,bars:1,lengthTicks:384,pattern:{version:1,sources:[],events:[]}}]});
 assert.deepEqual(view.rows.map(row=>row.name),['Pad']);
});

test('flChannelStripLaneId: the lane that carries an FL channel\'s volume, pan and mute',()=>{
 const lanes=[
  {id:'track-1',kind:'instrument',name:'Track 1',dawRef:{daw:'fl',track:1,name:'Track 1'}},
  {id:'strip-0',kind:'instrument',name:'Kick',dawRef:{daw:'fl',channel:0,name:'Kick'}},
  {id:'strip-1',kind:'instrument',name:'Clap',dawRef:{daw:'fl',channel:1}},
  {id:'audio-track',kind:'audio',name:'Vocal',dawRef:{daw:'fl',channel:7,track:3}},
  {id:'plain',kind:'instrument',name:'Plain'}];
 const project={lanes,dawView:{daw:'fl',channels:[{channel:0,laneId:'strip-0'},{channel:5,laneId:'plain'},{channel:6,laneId:'gone'},{channel:7,laneId:'audio-track'},{channel:8,laneId:null}]}};
 assert.equal(flChannelStripLaneId(project,0),'strip-0');
 assert.equal(flChannelStripLaneId(project,1),'strip-1','a lane dawRef is enough, dawView need not name it');
 assert.equal(flChannelStripLaneId(project,5),'plain','dawView names the lane when no lane carries the channel in dawRef');
 assert.equal(flChannelStripLaneId(project,6),null,'a lane that is not in the project');
 assert.equal(flChannelStripLaneId(project,7),null,'a Playlist track lane is never a channel strip');
 assert.equal(flChannelStripLaneId(project,8),null);assert.equal(flChannelStripLaneId(project,9),null);
 for(const bad of [undefined,null,-1,1.5,'0',10000])assert.equal(flChannelStripLaneId(project,bad),null);
 assert.equal(flChannelStripLaneId({lanes:[...lanes,{id:'strip-0b',dawRef:{daw:'fl',channel:0}}],dawView:project.dawView},0),null,'two lanes claiming one channel: no guess');
 assert.equal(flChannelStripLaneId({lanes:[{id:'x',dawRef:{daw:'logic',channel:0}}]},0),null);
 assert.equal(flChannelStripLaneId(null,0),null);assert.equal(flChannelStripLaneId({},0),null);
 // The channel of a pattern source (dawRef, else rackId) leads to the same lane.
 assert.equal(flChannelStripLaneId(project,flSourceRef({rackId:'fl:1'}).channel),'strip-1');
});

test('an FL-shaped project counts its patterns and channels from dawView, for the footer and the Browser tree alike',()=>{
 // The Studio's own lists hold more than FL has: per-channel and unnumbered patterns, and pattern sources.
 const raw={patterns:[{id:'p1'},{id:'p2'},{id:'p2-hat'},{id:'studio-only'}],dawView:{daw:'fl',v:1,
  patterns:[{name:'Boof',number:1,patternId:'p1'},{name:'',number:2,patternId:'p2'},{name:'Twice',number:2,patternId:'p2'},{number:3},null],
  channels:[{channel:0,name:'808 Kick',kind:'sampler'},{channel:1,name:'Take',kind:'audio'},{channel:2,name:'Insert 7 - Volume',kind:'automation'},{channel:2,name:'again'},{channel:-1},'x']}};
 const lists=flViewProjectLists(raw);
 assert.deepEqual(lists.patterns,[{id:'p1',number:1,name:'Boof'},{id:'p2',number:2,name:null}]);
 assert.deepEqual(lists.channels,[{channel:0,name:'808 Kick',kind:'sampler'},{channel:1,name:'Take',kind:'audio'},{channel:2,name:'Insert 7 - Volume',kind:'automation'}],'automation channels are Channel Rack channels');
 assert.deepEqual(flViewProjectLists({dawView:{daw:'fl'}}),{patterns:[],channels:[]});
 // Any other project keeps the Studio's own lists.
 for(const other of [null,{},{dawView:null},{dawView:{daw:'logic',patterns:[{patternId:'p1'}],channels:[{channel:0}]}}])assert.equal(flViewProjectLists(other),null);
 // The Browser tree lists what it is given, so its folder counts are the footer's numbers.
 const project={patterns:[{id:'p1',name:'Boof'},{id:'p2',name:'Pattern 2'},{id:'p2-hat',name:'Pattern 2'},{id:'studio-only',name:'Sketch'}],channels:[{id:'a'},{id:'b'},{id:'c'},{id:'d'},{id:'e'}]};
 const folders=currentProjectFolders(project,{patterns:lists.patterns.map(entry=>({id:entry.id,name:entry.name||project.patterns.find(item=>item.id===entry.id).name})),channels:lists.channels.map(entry=>({id:`fl:${entry.channel}`,name:entry.name}))});
 assert.deepEqual(folders.patterns.map(row=>row.name),['Boof','Pattern 2']);
 assert.equal(folders.patterns.length,lists.patterns.length);assert.equal(folders.channels.length,lists.channels.length);
 assert.equal(currentProjectFolders(project).patterns.length,4,'without FL lists the tree keeps the Studio patterns');
 assert.equal(currentProjectFolders(project).channels.length,5);
});

test('a take placed several times is one channel: audio lanes without a channel number add no row when FL listed its channels',()=>{
 const lane=(id,dawRef)=>({id,name:'take',kind:'audio',trackType:'audio',...(dawRef?{dawRef}:{})});
 const raw={lanes:[lane('a',{daw:'fl',channel:0}),lane('b'),lane('c')],patterns:[],dawView:{daw:'fl',v:1,channels:[{channel:0,name:'take',kind:'audio'},{channel:1,name:'Kick',kind:'sampler'}]}};
 const rows=raw=>projectRackView({id:'p',patterns:[],lanes:raw.lanes,cloud:{projectId:'p',rawProject:raw}}).rows;
 assert.deepEqual(rows(raw).map(row=>row.fl.channel).sort(),[0,1]);
 const older=structuredClone(raw);delete older.dawView;
 assert.equal(rows(older).length,3,'without FL\'s list every audio lane still shows');
});
