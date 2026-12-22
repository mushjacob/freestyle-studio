// A clip move refused with 412 because someone put a step in the clip's pattern
// meanwhile is sent again on a fresh read; a change of the clip itself is not
// overwritten.
import test from "node:test";
import assert from "node:assert/strict";
import { normalizeCloudProject, serializeCloudPlacement } from "./cloud-session.js";
import { CloudEngine } from "./cloud-engine.js";

function savedProject({ steps = [0], startMs = 0, muted = false, revision = "r1" } = {}) {
  const pattern = {
    id: "pat-1", name: "Drums", ppq: 96, bars: 1, lengthTicks: 384, updatedAt: revision,
    pattern: {
      version: 1,
      sources: [{ id: "kick", kind: "sample", name: "Kick", order: 0 }],
      events: steps.map((i) => ({ id: `e${i}`, type: "sample", sourceId: "kick", tick: i * 24, startTick: i * 24, velocity: 1 })),
    },
  };
  // As the API answers: a placement carries its pattern and the notes drawn on it.
  const placement = {
    id: "place-1", projectId: "p1", patternId: "pat-1", laneId: "plane-1", laneName: "Drums", name: "Drums",
    startMs, durationMs: 2000, loopDurationMs: 2000, repeatCount: 1, offsetMs: 0, windowMs: null, loopPhaseMs: 0,
    busId: "master", displayOrder: 1, muted, soloed: false, gain: 1, updatedAt: revision,
    notes: steps.map((i) => ({ startMs: i * 125 })), pattern: structuredClone(pattern),
  };
  return {
    id: "p1", bpm: 120, patterns: [pattern], placements: [placement], clips: [], timelineRevision: revision,
    lanes: [{ id: "plane-1", name: "Drums", kind: "instrument", trackType: "pattern", displayOrder: 1 }],
  };
}

const open = (options) =>
  JSON.parse(JSON.stringify(normalizeCloudProject(savedProject(options), { studioApi: true }, { projectId: "p1" })));

const refusedMove = async (fresh, edit = (next) => { next.clips[0].start += 4; }) => {
  const base = open();
  const next = structuredClone(base);
  edit(next);
  const engine = {
    ready: true, projectId: "p1", loadVersion: 1,
    patternHistory: { captureEdit: () => ({}) },
    session: { projectId: "p1", trackId: null, contextVersion: 1, refresh: async () => { engine.session.project = fresh; } },
  };
  const error = { status: 412, message: "" };
  const retry = await CloudEngine.prototype.retryAfterTimelineConflict.call(engine, error, { base, next, requests: [] });
  return { retry, error };
};

test("a step in the clip's pattern does not undo the clip move", async () => {
  const { retry, error } = await refusedMove(open({ steps: [0, 5], revision: "r2" }));
  assert.ok(retry, error.message);
  assert.equal(serializeCloudPlacement(retry.next.clips[0], retry.next).startMs, 2000);
  // The retry starts from the fresh read, so the other person's step stays.
  assert.deepEqual(retry.next.patterns, open({ steps: [0, 5], revision: "r2" }).patterns);
});

test('"Make unique" never leaves out a step added meanwhile', async () => {
  const { retry, error } = await refusedMove(open({ steps: [0, 5], revision: "r2" }), (next) => {
    next.patterns.push({ ...structuredClone(next.patterns[0]), id: "copy", name: "Drums #2", cloudId: undefined });
    next.clips[0].patternId = "copy";
  });
  assert.equal(retry, null); // the copy was made from the old steps: reported, to be done again
  assert.deepEqual(error.conflictTargets, ["place-1"]);
});

test('a clip removed while a step is added stays removed', async () => {
  const { retry, error } = await refusedMove(open({ steps: [0, 5], revision: "r2" }), (next) => { next.clips = []; });
  assert.ok(retry, error.message);
  assert.equal(retry.next.clips.length, 0);
});

test('a clip someone else moved or muted is still reported', async () => {
  for (const change of [{ startMs: 8000 }, { muted: true }]) {
    const { retry, error } = await refusedMove(open({ ...change, steps: [0, 5], revision: "r2" }));
    assert.equal(retry, null);
    assert.deepEqual(error.conflictTargets, ["place-1"]);
    assert.match(error.message, /changed in Freestyle after this edit started/);
  }
});
