import assert from "node:assert/strict";
import { test } from "node:test";
import { exportBlock, importBlock } from "../src/projects/layer-presets.ts";
import {
  frameOf,
  isEmoji,
  keyAtFrame,
  putKey,
  removeKey,
  sample,
  snapshot,
  typeText,
} from "../src/video/keyframes.ts";
import {
  createLayer,
  type Layer,
  layerIssue,
  layerPose,
  layerSchema,
} from "../src/video/layers.ts";

test("emoji keyboard and typing preserve graphemes", () => {
  for (const value of ["👩🏽‍🚀", "❤️", "🇵🇱", "1️⃣", "🏳️‍🌈", "😎"]) {
    assert.ok(isEmoji(value));
    assert.equal(typeText(`${value}!`, 0.5), value);
  }
  for (const value of ["", "😅😎", "hello", "123", "<b>🔥</b>"])
    assert.ok(!isEmoji(value));
});
test("keyframes interpolate numeric fields and RGB, switch expressions, clamp time and survive resizing", () => {
  const a: Layer = {
    ...createLayer("face"),
    color: "#000000",
    start: 20,
    end: 80,
    x: 10,
    opacity: 0,
  };
  const b: Layer = {
    ...a,
    color: "#ffffff",
    x: 70,
    width: 36,
    opacity: 100,
    angle: 180,
    emoji: "👩🏽‍🚀",
  };
  const layer = putKey(putKey(a, 100, b), 0, a);
  const mid = sample(layer, 50);
  assert.deepEqual(
    [mid.x, mid.width, mid.opacity, mid.angle, mid.color, mid.emoji],
    [40, 32, 50, 90, "#808080", undefined],
  );
  assert.ok(
    sample({ ...layer, keyCurve: "smooth" }, 25).x < sample(layer, 25).x,
  );
  assert.equal(sample(layer, 100).emoji, b.emoji);
  assert.equal(frameOf(layer, 50, 101), 50);
  assert.equal(keyAtFrame(layer, 20, 101), 0);
  const updated = putKey(layer, 50, mid);
  assert.equal(keyAtFrame(updated, frameOf(updated, 50, 60), 60), 50);
  assert.equal(putKey(updated, 50, b).keys?.length, 3);
  assert.equal(removeKey(removeKey(layer, 0), 100).emoji, b.emoji);
  assert.equal(sample(layer, 0).x, 10);
  assert.equal(layerIssue([layer]), null);
});
test("layer validation, effects and transferable paths", () => {
  const layer = createLayer("face");
  const a = snapshot({ ...layer, emoji: "🔥" }, 0),
    b = snapshot({ ...layer, x: 65, emoji: "🌈" }, 100);
  for (const keys of [[a, a], [b, a], [{ ...a, x: -99 }]]) {
    assert.ok(layerIssue([{ ...layer, keys }]));
  }
  assert.ok(!layerSchema.safeParse({ ...layer, emoji: "no" }).success);
  assert.ok(
    !layerSchema.safeParse({ ...layer, keys: Array(33).fill(a) }).success,
  );
  assert.ok(layerIssue([{ ...createLayer("rect"), keys: [a] }]));
  const copy = importBlock(
    exportBlock({ ...layer, keys: [a, b], rhythm: "bounce" }),
  );
  assert.equal(copy.keys?.[1].emoji, "🌈");
  assert.notEqual(copy.id, layer.id);
  assert.ok(layerPose(copy, 25).scale > 1);
  assert.ok(layerPose({ ...layer, rhythm: "glow" }, 25).glow > 0.9);
  assert.notEqual(layerPose({ ...layer, rhythm: "shake" }, 20).angle, 0);
});
