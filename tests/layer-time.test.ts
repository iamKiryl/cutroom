import { strict as assert } from "node:assert";
import { test } from "node:test";
import { layerRange, retimeLayer } from "../src/projects/layer-time.ts";
import { createLayer, layerPose } from "../src/video/layers.ts";

test("layer timing uses the same visible frames as the renderer", () => {
  const layer = createLayer("text");
  const later = retimeLayer(layer, 90, "start", 15);
  assert.deepEqual(layerRange(later, 90), { start: 15, end: 90 });
  assert.equal(layerPose(later, (14 * 100) / 89).visible, false);
  assert.equal(layerPose(later, (15 * 100) / 89).visible, true);
  const shorter = retimeLayer(later, 90, "end", -10);
  assert.deepEqual(layerRange(retimeLayer(shorter, 90, "move", 30), 90), {
    start: 25,
    end: 90,
  });
  assert.deepEqual(layerRange(retimeLayer(shorter, 90, "move", -40), 90), {
    start: 0,
    end: 65,
  });
  assert.deepEqual(layerRange(retimeLayer(shorter, 90, "start", 120), 90), {
    start: 78,
    end: 80,
  });
  assert.equal(layer.start, undefined);
});
test("locked, single frame and unchanged layers preserve their identity", () => {
  const layer = createLayer("text");
  const locked = { ...layer, locked: true };
  assert.equal(retimeLayer(locked, 90, "start", 3), locked);
  assert.equal(retimeLayer(layer, 1, "end", 3), layer);
  assert.equal(retimeLayer(layer, 90, "move", 1), layer);
});
