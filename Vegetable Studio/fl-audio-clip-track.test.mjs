import test from 'node:test';
import assert from 'node:assert/strict';
import {flClipRow} from './fl-playlist-rows.js';
import {flPairedClipMoves,flAudioClipTrackOps} from './fl-room.js';
import {CloudSession,normalizeCloudProject} from './cloud-session.js';

// An FL-shaped project as Freestyle serves it once it has paired audio clips with FL's own (server contract,
// "Audio clips and takes"): the clip card carries `dawRef = {daw, key: "pl/<T>/<id>", clipId, track, channel}`. The
// lane was imported for FL's Track 4 and still says so; FL Studio has since moved one clip to Track 6.
const lane={id:'lane-audio',kind:'audio',name:'Take Two',order:0,dawRef:{daw:'fl',track:4,channel:9}};
const clip=(id,track,flId,startMs)=>({id,laneId:'lane-audio',name:'Take Two',startMs,durationSec:2,audioOffsetSec:0,volume:1,dawRef:{daw:'fl',key:`pl/${track}/${flId}`,clipId:flId,track,channel:9}});
const project=()=>({id:'project',title:'Rig',bpm:120,lanes:[structuredClone(lane)],patterns:[],placements:[],
 clips:[clip('clip-moved',6,'a1',0),clip('clip-stayed',4,'b2',4000),{id:'clip-unpaired',laneId:'lane-audio',name:'Loose',startMs:8000,durationSec:1,audioOffsetSec:0,volume:1}],
 dawView:{daw:'fl',playlistTracks:[1,2,3,4,5,6].map(track=>({track,name:`Track ${track}`,color:'#565c63',height:1,laneId:track===4?'lane-audio':null})),patterns:[],channels:[]}});
const rows=view=>Object.fromEntries(view.audioClips.map(item=>[item.cloudId,item.track]));

test('a paired audio clip is drawn on FL’s Playlist track (dawRef.track), not on its lane’s row',()=>{
 const raw=project(),view=normalizeCloudProject(raw,{studioApi:true},{projectId:raw.id});
 // Track 6 is row 5 although the clip's lane is Track 4's; the clip FL left alone and the unpaired one stay on row 3.
 assert.deepEqual(rows(view),{'clip-moved':5,'clip-stayed':3,'clip-unpaired':3});
 assert.equal(view.audioClips[0].laneId,'lane-audio');assert.equal(view.audioClips[0].cloudTrackIndex,5);
 assert.equal(flClipRow(raw.clips[0]),5);assert.equal(flClipRow(raw.clips[2]),null);assert.equal(flClipRow({dawRef:{daw:'fl',track:0}}),null);assert.equal(flClipRow({dawRef:{daw:'ableton',track:2}}),null);
});

test('a project that is not FL-shaped keeps placing audio clips by lane even if a clip names a track',()=>{
 const raw=project();delete raw.dawView;delete raw.lanes[0].dawRef;
 const view=normalizeCloudProject(raw,{studioApi:true},{projectId:raw.id});
 assert.deepEqual(rows(view),{'clip-moved':0,'clip-stayed':0,'clip-unpaired':0});
});

const audio=(a,s,extra={})=>({a,s,l:384,ss:0,se:384,m:false,...extra});

test('flPairedClipMoves: the room holds a paired clip’s id under another track',()=>{
 const clips=[clip('c1',4,'a1',0),clip('c2',4,'b2',4000),{id:'c3',laneId:'x'}];
 // FL Studio moved a1 from Track 4 to Track 6 (old key gone, same id on 6); b2 is where its card says.
 assert.deepEqual(flPairedClipMoves({'pl/6/a1':audio(9,96),'pl/4/b2':audio(9,768)},clips),[{id:'c1',key:'pl/6/a1',track:6}]);
 // Nothing to follow: every key is where the cards say, or the room is not there yet.
 assert.deepEqual(flPairedClipMoves({'pl/4/a1':audio(9,0),'pl/4/b2':audio(9,768)},clips),[]);
 assert.deepEqual(flPairedClipMoves({},clips),[]);assert.deepEqual(flPairedClipMoves(null,null),[]);
 // The id only under a pattern or automation clip, under another channel, or twice: not followed.
 assert.deepEqual(flPairedClipMoves({'pl/6/a1':{p:3,s:0,l:384},'pl/7/b2':{au:12,s:0,l:384}},clips),[]);
 assert.deepEqual(flPairedClipMoves({'pl/6/a1':audio(10,0)},clips),[]);
 assert.deepEqual(flPairedClipMoves({'pl/6/a1':audio(9,0),'pl/8/a1':audio(9,0)},clips),[]);
 // The old key still there wins (the batch has not fully arrived).
 assert.deepEqual(flPairedClipMoves({'pl/4/a1':audio(9,0),'pl/6/a1':audio(9,0)},clips),[]);
});

test('flAudioClipTrackOps: one batch nulls the old key and sets the same id on the new track with every field kept',()=>{
 const value=audio(9,768,{ss:12.5,se:300,m:true,zz:{later:1}}),state={'pl/1/a1':value,'pl/3/p9':{p:2,s:0,l:384}};
 assert.deepEqual(flAudioClipTrackOps(state,'pl/1/a1',{playlistTrack:3,startTick:1152}),[['pl/1/a1',null],['pl/3/a1',{a:9,s:1152,l:384,ss:12.5,se:300,m:true,zz:{later:1}}]]);
 // Start left out: only the track changes. The room's value is not modified.
 assert.deepEqual(flAudioClipTrackOps(state,'pl/1/a1',{playlistTrack:4}),[['pl/1/a1',null],['pl/4/a1',value]]);assert.equal(value.s,768);
 // The same track is a plain move of the one key.
 assert.deepEqual(flAudioClipTrackOps(state,'pl/1/a1',{playlistTrack:1,startTick:95.6}),[['pl/1/a1',{...value,s:96}]]);
 assert.throws(()=>flAudioClipTrackOps(state,'pl/2/a1',{playlistTrack:3}),{code:'fl_room_clip_missing'});
 assert.throws(()=>flAudioClipTrackOps(state,'pl/3/p9',{playlistTrack:5}),{code:'fl_room_clip_missing'});
 assert.throws(()=>flAudioClipTrackOps({...state,'pl/3/a1':audio(9,0)},'pl/1/a1',{playlistTrack:3}),{code:'fl_room_clip_conflict'});
 for(const playlistTrack of [0,501,1.5,undefined])assert.throws(()=>flAudioClipTrackOps(state,'pl/1/a1',{playlistTrack}),{code:'fl_room_invalid'});
 assert.throws(()=>flAudioClipTrackOps(state,'pl/1/a1',{playlistTrack:2,startTick:-1}),{code:'fl_room_invalid'});
});

test('CloudSession.projectFlClipRefs: the clip follows the room’s key to its row; lanes and other clips are untouched',()=>{
 const raw=project(),state={studioApi:true},session=new CloudSession(),events=[];
 Object.assign(session,{projectId:raw.id,trackId:'',rawProject:raw,rawState:state,project:normalizeCloudProject(raw,state,{projectId:raw.id})});
 session.addEventListener('state',event=>events.push(event.detail));
 assert.equal(session.projectFlClipRefs([{id:'clip-stayed',key:'pl/2/b2',track:2,startMs:6000},{id:'clip-unpaired',key:'pl/2/zz',track:2},{id:'nobody',key:'pl/2/yy',track:2}]),true);
 assert.deepEqual(rows(session.project),{'clip-moved':5,'clip-stayed':1,'clip-unpaired':3});
 const moved=session.rawProject.clips[1];
 assert.deepEqual(moved.dawRef,{daw:'fl',key:'pl/2/b2',clipId:'b2',track:2,channel:9});assert.equal(moved.startMs,6000);assert.equal(moved.laneId,'lane-audio');
 assert.equal(session.project.audioClips.find(item=>item.cloudId==='clip-stayed').start,12);
 assert.deepEqual(session.rawProject.lanes,[lane]);assert.equal(session.rawProject.clips.length,3);assert.equal(session.rawProject.clips[2].dawRef,undefined);
 assert.equal(events.length,1);assert.equal(events[0].source,'fl-clip-refs');assert.equal(events[0].project,session.project);
 // Already there: nothing changes and nothing is announced.
 assert.equal(session.projectFlClipRefs([{id:'clip-stayed',key:'pl/2/b2',track:2}]),false);assert.equal(events.length,1);
 assert.equal(session.projectFlClipRefs([]),false);assert.equal(session.projectFlClipRefs(null),false);
});
