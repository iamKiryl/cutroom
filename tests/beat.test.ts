import assert from "node:assert/strict";
import test from "node:test";
import {
  beatFrames,
  beatPhase,
  beatWav,
  defaultBeat,
} from "../src/video/beat.ts";
import { createLayer, layerPose } from "../src/video/layers.ts";
import { openSavedPlan } from "../src/video/project-plan.ts";
import { audioSchema } from "../src/video/project-schema.ts";

test("markers stay on the nearest frame without accumulating drift", () => {
  const face = { ...createLayer("face"), rhythm: "glow" as const };
  for (const bpm of [60, 100, 120, 128, 137, 199, 200]) {
    const marks = beatFrames(9000, bpm, 30);
    assert.equal(marks.length, 5 * bpm);
    marks.forEach((frame, index) => {
      assert.ok(Math.abs(frame - (index * 1800) / bpm) <= 0.50001);
      assert.equal(
        layerPose(face, 30, 1, undefined, beatPhase(frame, bpm, 30)).glow,
        1,
      );
      assert.ok(beatPhase(frame + 1, bpm, 30) > 0);
    });
  }
  assert.equal(beatPhase(12 + 3, 120, 30), 0);
  assert.equal(layerPose(face, 0).glow, 0);
});
test("beat PCM has the expected duration and accents, and is repeatable", () => {
  const drums = beatWav("drums", 120, 30, 30);
  assert.deepEqual(drums, beatWav("drums", 120, 30, 30));
  assert.notDeepEqual(drums, beatWav("neon", 120, 30, 30));
  assert.equal(drums.length, 44 + 22050 * 2);
  const samples = new Int16Array(drums.buffer, 44);
  const energy = (i: number) =>
    samples.slice(i, i + 500).reduce((sum, x) => sum + x * x, 0);
  assert.ok(energy(0) > energy(9000) * 10);
  assert.ok(energy(11025) > energy(9000) * 10);
  assert.throws(() => beatWav("neon", 120, 9001, 30));
});
test("plans retain audio and reject invalid controls", () => {
  assert.deepEqual(
    openSavedPlan({ scenes: [], audio: defaultBeat }).audio,
    defaultBeat,
  );
  assert.equal(openSavedPlan({ scenes: [] }).audio, undefined);
  for (const patch of [
    { bpm: 0 },
    { bpm: 201 },
    { volume: -1 },
    { volume: 110 },
    { style: "other" },
    { sync: "true" },
  ])
    assert.equal(
      audioSchema.safeParse({ ...defaultBeat, ...patch }).success,
      false,
    );
});

test("uploaded beat grid aligns when trimming before or after the first beat", () => {
  assert.deepEqual(beatFrames(60, 120, 30, 9), [9, 24, 39, 54]);
  assert.deepEqual(beatFrames(60, 120, 30, -6), [9, 24, 39, 54]);
  assert.equal(beatPhase(9, 120, 30, -6), 0);
  assert.equal(beatPhase(8, 120, 30, 9), 1);
});
