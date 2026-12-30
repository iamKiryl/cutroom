import { strict as assert } from "node:assert";
import { test } from "node:test";
import { changeTimeline, sceneAtFrame } from "../src/projects/timeline-edit.ts";
import type { Action, EditablePlan } from "../src/video/project-plan.ts";
import { planDuration } from "../src/video/project-plan.ts";

const effect: Action = {
  kind: "fade_in",
  enabled: true,
  startFrame: 20,
  endFrame: 60,
  area: null,
  text: null,
  count: null,
};
const plan: EditablePlan = {
  scenes: [
    { materialId: "a", durationInFrames: 100, actions: [effect] },
    { materialId: "b", durationInFrames: 200, actions: [] },
  ],
};
const selection = { scene: 0, effect: 0 };
const scene = { scene: 0, effect: null };

test("moving and resizing effects clamp to the scene and optionally snap to the playhead", () => {
  const move = changeTimeline(plan, selection, "move", 80, 0, 0).plan.scenes[0]
    .actions[0];
  assert.deepEqual([move.startFrame, move.endFrame], [60, 100]);
  const snap = changeTimeline(plan, selection, "move", 13, 35, 3).plan.scenes[0]
    .actions[0];
  assert.deepEqual([snap.startFrame, snap.endFrame], [35, 75]);
  const raw = changeTimeline(plan, selection, "move", 13, 35, 0).plan.scenes[0]
    .actions[0];
  assert.deepEqual([raw.startFrame, raw.endFrame], [33, 73]);
  const start = changeTimeline(plan, selection, "start", -30, 0, 0).plan
    .scenes[0].actions[0];
  assert.deepEqual([start.startFrame, start.endFrame], [0, 60]);
  const end = changeTimeline(plan, selection, "end", -99, 0, 0).plan.scenes[0]
    .actions[0];
  assert.deepEqual([end.startFrame, end.endFrame], [20, 21]);
});

test("scene reorder retains relative effects and trimming protects enabled effects", () => {
  const moved = changeTimeline(plan, scene, "move", 160, 0, 0);
  assert.equal(moved.selection.scene, 1);
  assert.deepEqual(moved.plan.scenes, [plan.scenes[1], plan.scenes[0]]);
  assert.equal(planDuration(moved.plan), 300);
  const first = changeTimeline(plan, scene, "start", 50, 0, 0).plan.scenes[0];
  assert.equal(first.durationInFrames, 80);
  assert.deepEqual(
    [first.actions[0].startFrame, first.actions[0].endFrame],
    [0, 40],
  );
  const last = changeTimeline(plan, scene, "end", -50, 0, 0).plan;
  assert.equal(last.scenes[0].durationInFrames, 60);
  assert.equal(planDuration(last), 260);
  assert.equal(plan.scenes[0].durationInFrames, 100);
});

test("edit paused frame selects the scene at a cut and ignores out-of-bounds frames", () => {
  assert.deepEqual(
    [-1, 0, 99, 100, 299, 300].map((frame) => sceneAtFrame(plan, frame)),
    [-1, 0, 0, 1, 1, -1],
  );
});
