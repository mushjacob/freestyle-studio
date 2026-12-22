import test from 'node:test';
import assert from 'node:assert/strict';
import { PlaylistLoopRegion } from './playlist-loop.js';

function rig(setLoopRegion) {
  const overlay = { style: {}, dataset: {}, classList: { toggle() {} }, setAttribute() {} };
  const win = { addEventListener() {}, removeEventListener() {} };
  const doc = { defaultView: win, createElement: () => overlay, addEventListener() {}, removeEventListener() {} };
  const ruler = { ownerDocument: doc, addEventListener() {}, removeEventListener() {}, querySelector: () => overlay, append() {} };
  const engine = { ready: true, projectId: 'p', loadVersion: 1, session: { trackId: 't', positionAt: () => ({ bpm: 120 }) }, setLoopRegion };
  const calls = [];
  const loop = new PlaylistLoopRegion({ ruler, viewport: {}, engine, getProject: () => ({ bpm: 120 }), getScale: () => 40,
    onCommit: (range) => calls.push(['commit', range.startBeat]), onChanged: () => calls.push(['changed']),
    onFailed: (range, error) => calls.push(['failed', error.message]), raf: () => 0, caf() {} });
  return { loop, calls };
}

test('a live DAW hears about a loop before the engine answers', async () => {
  let answer;
  const { loop, calls } = rig(() => new Promise((resolve) => { answer = resolve; }));
  const pending = loop.apply({ enabled: true, startBeat: 4, endBeat: 8 });
  assert.deepEqual(calls, [['commit', 4]]);
  answer({ ok: true });
  await pending;
  assert.deepEqual(calls, [['commit', 4], ['changed']]);
});

test('a loop the engine refuses is reported so the DAW can be put back', async () => {
  const { loop, calls } = rig(async () => { throw new Error('refused'); });
  await assert.rejects(loop.apply({ enabled: true, startBeat: 4, endBeat: 8 }), /refused/);
  assert.deepEqual(calls, [['commit', 4], ['failed', 'refused']]);
});
