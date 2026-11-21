import { strict as assert } from "node:assert";
import { test } from "node:test";
import { durationOf, editPlan, video } from "../src/video/edit-plan.ts";

test("three distinct scenes fill ten seconds with whole frames", () => {
  assert.equal(new Set(editPlan.map((scene) => scene.id)).size, 3);
  assert.equal(editPlan.length, 3);
  assert.ok(
    editPlan.every(
      (scene) =>
        Number.isInteger(scene.durationInFrames) && scene.durationInFrames > 0,
    ),
  );
  assert.equal(video.durationInFrames, 10 * video.fps);
});

test("swapping the opening scenes preserves the final cut and duration", () => {
  const [first, second, last] = editPlan;
  const variant = [second, first, last];
  assert.notEqual(variant[0].id, editPlan[0].id);
  assert.equal(last.id, "cta");
  assert.equal(durationOf(variant.slice(0, 2)), 210);
  assert.equal(durationOf(variant), 300);
});
