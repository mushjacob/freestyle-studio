import test from 'node:test';
import assert from 'node:assert/strict';
import {staleContextTrack} from './context-track.js';

test('a page on a lane FL Studio adoption removed reopens on Track 1', () => {
 const adopted={lanes:[{id:'pattern-track-1',name:'Track 1'}],clips:[]};
 assert.equal(staleContextTrack(adopted,'labs-lane'),'pattern-track-1');
});

test('a lane or take still in the project, or a read without lanes, changes nothing', () => {
 const project={lanes:[{id:'lane-a'},{id:'lane-b'}],clips:[{id:'take-1'}]};
 assert.equal(staleContextTrack(project,'lane-b'),null);
 assert.equal(staleContextTrack(project,'take-1'),null);
 assert.equal(staleContextTrack({lanes:[]},'lane-x'),null);
 assert.equal(staleContextTrack({},'lane-x'),null);
 assert.equal(staleContextTrack(project,''),null);
});

test('a take is preferred over a lane, the backing is never picked, a deleted entry never counts', () => {
 const project={lanes:[{id:'backing'},{id:'lane-a'}],clips:[{id:'backing',isBacking:true},{id:'gone',deleted:true},{id:'take-2'}]};
 assert.equal(staleContextTrack(project,'gone'),'take-2');
 assert.equal(staleContextTrack({lanes:[{id:'backing'}]},'old'),null);
});
