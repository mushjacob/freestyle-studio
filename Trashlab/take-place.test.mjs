// Where a new track and a recorded take end up: the code is cut from app.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const app=await readFile(new URL('./app.js',import.meta.url),'utf8');
const cut=(from,to)=>{const start=app.indexOf(from),end=app.indexOf(to,start+1);assert.ok(start>=0&&end>start,from);return app.slice(start,end);};

function recorder({onWait}={}){
 const made=[],failed=[],engine={projectId:'p1',interacting:true,applying:false},project={cloud:{timelineLaneIds:['a','b']}};
 const take={projectId:'p1',laneId:'b',row:1,startBeat:0,name:'Keys',channel:{id:'keys'},take:{finish:()=>[{pitch:60}]}};
 const run=new Function('engine','project','take','made','failed',`let midiTake=take,regionCreatePending=false,pianoClipId,selectedClip;const instrumentPanel=null,musicalTypingAudition={},recordingRegion={saving(){}},playlistSelection={select(){}};
  const paintRecordingButton=()=>{},takeBeat=()=>4,workspaceBusy=()=>false,pianoLaneInstrument=()=>take.channel,takeToRegionNotes=notes=>notes,regionStartAt=beat=>beat,uid=()=>'u',takeLengthBeats=()=>4,selectPattern=()=>{},paintPlaylistSelection=()=>{},clientLog=()=>{},toast=()=>{},endRecordingRegion=()=>{},fail=error=>failed.push(error.message);
  const createPatternRegionAt=async(row,beat,kind,options)=>{made.push([row,options.channel.id,options.notes.length]);return{patternId:'x',clipId:'y'};};
  ${cut('async function finishMidiRecording(','async function toggleRecord(')}
  return finishMidiRecording({stopTransport:false});`);
 const done=run(engine,project,take,made,failed);setTimeout(()=>{onWait?.({engine,project});engine.interacting=false;},20);return{done,made,failed};
}
test('a take waits for another save and is then stored on its track',async()=>{const t=recorder();assert.equal(await t.done,true);assert.deepEqual(t.made,[[1,'keys',1]]);assert.deepEqual(t.failed,[]);});
test('a take is not stored in a project that was opened meanwhile',async()=>{
 const t=recorder({onWait:({engine})=>{engine.projectId='p2';}});assert.equal(await t.done,false);assert.deepEqual(t.made,[]);assert.match(t.failed[0],/Another project was opened/);
});
test('it follows its track when the rows move, and is refused when the track is gone',async()=>{
 const moved=recorder({onWait:({project})=>{project.cloud.timelineLaneIds=['new','a','b'];}});await moved.done;assert.equal(moved.made[0][0],2);
 const gone=recorder({onWait:({project})=>{project.cloud.timelineLaneIds=['a'];}});assert.equal(await gone.done,false);assert.deepEqual(gone.made,[]);assert.match(gone.failed[0],/no longer there/);
});

function tracks({free}){
 const drawn=[],shell={state:{selectedTrack:1},selectTrack(row){this.state.selectedTrack=row;}};
 const show=new Function('logicShell','drawn',`let pendingTracks=[],free=${free};const $$=()=>Array(free).fill({}),$=()=>({children:[]}),renderPlaylist=()=>{drawn.push('all');free=Math.max(free,pendingTracks.length);paintPendingTracks();},paintPendingTracks=()=>{drawn.push('row');pendingTracks.forEach((entry,index)=>{if(index<free)entry.row=20+index;});};
  ${cut('function showPendingTracks()','function paintPendingTracks()')}
  ${cut('function showInstantTrack(','/** Undo of Add Track')}
  return showInstantTrack;`)(shell,drawn);return{show,shell,drawn};
}
test('a new track gets a row and the selection also when no empty row is left',()=>{
 for(const free of [0,3]){const t=tracks({free}),row=t.show({name:'Keys',kind:'instrument'});row.select();assert.equal(t.shell.state.selectedTrack,20);assert.equal(row.selected,true);assert.equal(t.drawn.includes('all'),free===0);t.shell.selectTrack(4);assert.equal(row.selected,false);}
});
test('the Tracks area is drawn with a row for each track being added',()=>{assert.match(app,/const laneCount=Math\.max\(12,\(project\.cloud\?\.timelineLaneIds\?\.length\|\|0\)\+\(pendingTracks\?\.length\|\|0\)/);});
