import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createLayer,
  type Layer,
  layerIssue,
  layerPose,
  layerSchema,
} from "../src/video/layers.ts";

test("layer timing, independent fade and movement use local scene time", () => {
  const layer: Layer = {
    ...createLayer("circle"),
    start: 20,
    end: 80,
    fadeIn: 20,
    fadeOut: 10,
    opacity: 80,
    motion: "move",
    dx: 20,
    dy: -10,
  };
  assert.equal(layerPose(layer, 10).visible, false);
  assert.equal(layerPose(layer, 20).opacity, 0);
  assert.equal(layerPose(layer, 26).opacity, 0.4);
  assert.equal(layerPose(layer, 50).x, layer.x + 10);
  assert.equal(layerPose(layer, 50).y, layer.y - 5);
  assert.equal(layerPose(layer, 80).opacity, 0);
  assert.equal(layerPose({ ...layer, hidden: true }, 50).visible, false);
  assert.equal(layerIssue([layer]), null);
  assert.ok(layerIssue([layer, layer]));
  assert.ok(layerIssue([{ ...layer, start: 80 }]));
  assert.ok(layerIssue([{ ...layer, fadeOut: 90 }]));
  assert.ok(layerIssue([{ ...layer, motion: "type" }]));
  assert.ok(layerIssue([createLayer("image")]));
  assert.equal(layerSchema.safeParse({ ...layer, width: 0 }).success, false);
  assert.equal(
    layerSchema.safeParse({ ...layer, color: "url(example)" }).success,
    false,
  );
});
test("typing respects Unicode and rotation repeats", () => {
  const layer = createLayer("text");
  assert.equal(
    layerPose({ ...layer, text: "🎵Я", motion: "type" }, 50).text,
    "🎵",
  );
  assert.equal(
    layerPose({ ...layer, motion: "rotate", repeat: 2 }, 75).angle,
    180,
  );
});
