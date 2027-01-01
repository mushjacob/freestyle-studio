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
  ${cut('async function saveMidiTake(','async function toggleRecord(')}
  return saveMidiTake({stopTransport:false});`);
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

// The rows of the Tracks area as app.js draws them: how many there are, which are empty, and who waits in them.
function tracks(count){
 const shell={state:{selectedTrack:1},selectTrack(row){this.state.selectedTrack=row;}},lanes=Array.from({length:count},(_,index)=>'lane-'+index),amount=/const laneCount=(Math\.max\(.*?\)\+1\)\));/.exec(app)[1];
 const show=new Function('logicShell','lanes',`let pendingTracks=[],rows=[],takeTrack=null;const project={cloud:{timelineLaneIds:lanes}},allClips=()=>[],window={};
  const row=track=>({dataset:{track:String(track)},className:track<lanes.length?'real':'logic-track-empty',classList:{toggle(){}},closest:()=>null,removeAttribute(){},setAttribute(){}});
  const $$=()=>rows.filter(item=>item.className==='logic-track-empty'),$=()=>({children:[]}),logicTrackHeaderHtml=()=>'',document={createElement:()=>({firstElementChild:{querySelectorAll:()=>[],querySelector:()=>null,innerHTML:''}})};
  const renderPlaylist=()=>{const laneCount=${amount};rows=Array.from({length:laneCount},(_,track)=>row(track));paintPendingTracks();};
  ${cut('function paintPendingTracks()','/** The row of a track being added')}
  ${cut('function showInstantTrack(','/** Undo of Add Track')}
  renderPlaylist();return{showInstantTrack,render:renderPlaylist};`)(shell,lanes);
 // As InstantTracks does it: the lane is drawn, then the waiting row goes, then the new lane is chosen if its row still was.
 const land=(row,id)=>{row.saved();const asked=row.selected;lanes.push(id);show.render();row.remove();if(asked)shell.selectTrack(lanes.indexOf(id));};
 // While an edit is being saved or something is dragged, the saved lane is drawn only afterwards: finish().
 const landLater=(row,id)=>{row.saved();row.remove();return()=>{lanes.push(id);show.render();};};
 const add=name=>{const row=show.showInstantTrack({name,kind:'instrument'});row.select();return row;};return{shell,lanes,add,land,landLater};
}
for(const count of [3,10,11,12,15]){
 test(`${count} tracks: one new track has its row and the selection at once, and keeps it when it is saved`,()=>{
  const t=tracks(count),row=t.add('A');assert.equal(row.row,count);assert.equal(t.shell.state.selectedTrack,count);t.land(row,'A');assert.equal(t.lanes[t.shell.state.selectedTrack],'A');
 });
 test(`${count} tracks: two added quickly have a row each, and the last one stays chosen`,()=>{
  const t=tracks(count),a=t.add('A'),b=t.add('B');assert.deepEqual([a.row,b.row],[count,count+1]);assert.equal(t.shell.state.selectedTrack,count+1);t.land(a,'A');assert.equal(t.shell.state.selectedTrack,count+1);assert.equal(b.row,count+1);t.land(b,'B');assert.equal(t.lanes[t.shell.state.selectedTrack],'B');
 });
 test(`${count} tracks: the first of two is saved during an edit and drawn after it; the second stays chosen`,()=>{
  const t=tracks(count),a=t.add('A'),b=t.add('B'),finish=t.landLater(a,'A');finish();assert.equal(b.row,count+1);assert.equal(t.shell.state.selectedTrack,b.row);t.land(b,'B');assert.equal(t.lanes[t.shell.state.selectedTrack],'B');
  const u=tracks(count),c=u.add('A'),d=u.add('B'),first=u.landLater(c,'A'),second=u.landLater(d,'B');first();second();assert.equal(u.lanes[u.shell.state.selectedTrack],'B','both drawn after the same drag');
 });
 test(`${count} tracks: when the first of two is refused, the second moves up and stays chosen`,()=>{
  const t=tracks(count),a=t.add('A'),b=t.add('B');a.remove();assert.equal(b.row,count);assert.equal(t.shell.state.selectedTrack,count);t.land(b,'B');assert.equal(t.lanes[t.shell.state.selectedTrack],'B');
 });
}
test('a track chosen while the new one is saved stays chosen',()=>{const t=tracks(12),row=t.add('A');t.shell.selectTrack(4);t.land(row,'A');assert.equal(t.shell.state.selectedTrack,4);});

test('an Undo that waited is not applied to a project opened meanwhile',async()=>{
 const applied=[],log=[],scope={projectId:'p1'};let waiting=true,release;
 const queue=new Function('applied','log','scope','wait','waits',`let historyQueue=Promise.resolve(),historyQueueDepth=0,historyQueueEpoch=0,historyPressCount=0,historyPressNow=0,lastHistoryPress=null,lastOperationError=null;const HISTORY_QUEUE_LIMIT=32,tempoTurn={waiting:false},tempoSaving=()=>false,rackEditsQueued=[],mixerGestures={busy:false,busyBefore:()=>false},duplicateQueueDepth=0,duplicateQueue=Promise.resolve(),engine={patternHistory:null},effectEdits={hideLast:()=>false},knobTurns={hideLast:()=>false,redoLast:()=>false,busy:false},historyPresses=[],slowTakes={press:()=>false},document={activeElement:null};
  const tempoAdaptBlocked=()=>false,reserveHistoryPress=()=>null,historyPastEnd=()=>false,fileImportScope=()=>scope,clientLog=(name,data)=>log.push(data.event+':'+(data.reason||'')),workspaceBusy=()=>false,historyRouteOwner=()=>null,historyRouteApplied=()=>{},historyStepWaits=waits,waitForMixerSaves=wait,undoStep=()=>applied.push(scope.projectId),redoStep=undoStep,$=()=>null,historyFeedbackBusy=()=>true,paintHistoryFeedback=()=>{};
  ${cut('function queueHistoryStep(','// A Mixer gesture, pattern slice')}
  return queueHistoryStep;`)(applied,log,scope,()=>new Promise(resolve=>{release=()=>{waiting=false;resolve();};}),()=>waiting);
 const first=queue('undo');await new Promise(resolve=>setTimeout(resolve,5));scope.projectId='p2';release();await first;assert.deepEqual(applied,[]);assert.ok(log.includes('cancelled:project_changed'));
 await queue('undo');assert.deepEqual(applied,['p2'],'a new press works there');
});

test('the keyboard waits for its own new track, also when that track moves up, and leaves when another one is chosen',()=>{
 const run=(selected,laneId=null)=>new Function('selected','laneId',`let newInstrument={laneId},pianoFocus=null;const project={cloud:{timelineLaneIds:['a','b']}},pendingTracks=[{instant:true,kind:'audio',row:2},{instant:true,kind:'instrument',row:3}],instrumentPanel=null,editorPaneVisible=()=>false,editorPaneKind='',pianoDraft=null;
  ${cut('function followEditorTrack(row){','\n}\n')}
  }
  followEditorTrack(selected);return !!newInstrument;`)(selected,laneId);
 assert.equal(run(3),true);assert.equal(run(2),false);assert.equal(run(0),false);assert.equal(run(1,'b'),true);assert.equal(run(0,'b'),false);
});
