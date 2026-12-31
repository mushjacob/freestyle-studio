import test from 'node:test';
import assert from 'node:assert/strict';
import {showNewTrack,showDeletedTrack,showTrackOrder,showMovedClip} from './action-previews.js';

const project=()=>({clips:[{id:'p1',patternId:'one',track:1,start:0,laneId:'b'}],audioClips:[{id:'a1',track:2,start:4,laneId:'c'}],channels:[{id:'x',laneId:'b'},{id:'y'}],trackNames:{0:'A',1:'B',2:'C'},mutedTracks:[2],cloud:{timelineLaneIds:['a','b','c'],rawProject:{lanes:[{id:'a'},{id:'b'},{id:'c'}]}}});
const rows=p=>[p.cloud.timelineLaneIds.join(' '),Object.entries(p.trackNames).map(x=>x.join('')).join(' '),p.clips.map(c=>c.track).join(),p.audioClips.map(c=>c.track).join(),p.mutedTracks.join()];

test('a new track pushes the tracks below it down with their clips, names and mutes',()=>{
 const p=project();assert.equal(showNewTrack(p,{id:'n',name:'New',row:1}),true);assert.deepEqual(rows(p),['a n b c','0A 1New 2B 3C','2','3','3']);assert.equal(p.cloud.rawProject.lanes.at(-1).id,'n');
 assert.equal(showNewTrack(p,{id:'n',name:'New',row:1}),false);
});
test('a new track on an empty row moves nothing',()=>{const p=project();showNewTrack(p,{id:'n',name:'New',row:4});assert.deepEqual(rows(p).slice(1),['0A 1B 2C 4New','1','2','2']);assert.equal(p.cloud.timelineLaneIds[4],'n');});
test('a deleted track takes its clips and rack channels with it',()=>{const p=project();assert.equal(showDeletedTrack(p,'b'),true);assert.deepEqual(rows(p),['a c','0A 1C','','1','1']);assert.deepEqual(p.channels.map(c=>c.id),['y']);assert.equal(showDeletedTrack(p,'b'),false);});
test('tracks in a new order, and nothing once the saved project has that order',()=>{const p=project();assert.equal(showTrackOrder(p,['b','a','c']),true);assert.deepEqual(rows(p),['b a c','0B 1A 2C','0','2','2']);assert.equal(showTrackOrder(p,['b','a','c']),false);assert.equal(showTrackOrder(p,['b','a']),false);});
test('a moved clip',()=>{const p=project(),is=c=>c.id==='p1';assert.equal(showMovedClip(p,is,{track:5,start:8}),true);assert.deepEqual([p.clips[0].track,p.clips[0].start],[5,8]);assert.equal(showMovedClip(p,is,{track:5,start:8}),false);assert.equal(showMovedClip(p,()=>false,{track:5,start:8}),false);});
