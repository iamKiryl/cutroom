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

test("partial overlap survives motion, corner rotation, and letterboxing", () => {
  for (const aspect of [9 / 16, 1, 16 / 9]) {
    const layer = {
      ...createLayer("face"),
      x: -25.2,
      y: 97.2,
      motion: "move" as const,
      dx: -70,
      dy: 80,
    };
    assert.equal(layerIssue([layer]), null);
    assert.ok(layerIssue([{ ...layer, x: -26 }]));
    for (const angle of [0, 45, 90, 135]) {
      for (const kind of ["line", "image", "face"] as const) {
        const pose = layerPose(
          { ...layer, kind, angle, height: kind === "line" ? 1 : 28 },
          95,
          aspect,
          5,
        );
        const dx = Math.min(0, (pose.x + 14) * aspect),
          dy = Math.max(0, pose.y + (kind === "line" ? 0.5 : 14) - 100);
        const rad = (angle * Math.PI) / 180;
        assert.ok(
          Math.abs(dx * Math.cos(rad) + dy * Math.sin(rad)) <=
            pose.contentWidth * aspect * 0.401,
        );
        assert.ok(
          Math.abs(dy * Math.cos(rad) - dx * Math.sin(rad)) <=
            pose.contentHeight * 0.401,
        );
        if (kind === "face")
          assert.ok(Math.hypot(dx, dy) <= pose.contentHeight * 0.401);
      }
    }
  }
});
test("local templates make independent copies without project state", async () => {
  const { canSavePreset, copyPreset } = await import(
    "../src/projects/layer-presets.ts"
  );
  const original = {
    ...createLayer("player"),
    skin: "berry" as const,
    locked: true,
    hidden: true,
    group: crypto.randomUUID(),
    bars: 39,
    accent: "halo" as const,
    x: -12,
  };
  const copy = copyPreset(original, "Disco");
  assert.equal(canSavePreset(original), true);
  assert.equal(canSavePreset(createLayer("image", crypto.randomUUID())), false);
  assert.notEqual(copy.id, original.id);
  assert.deepEqual(
    [copy.name, copy.x, copy.skin, copy.bars, copy.accent],
    ["Disco", 8, "berry", 39, "halo"],
  );
  assert.ok(!copy.group && !copy.locked && !copy.hidden);
  assert.ok(!layerSchema.safeParse({ ...copy, bars: 49 }).success);
});

test("opening a legacy scene recovers objects without changing the saved version", async () => {
  const { openSavedPlan } = await import("../src/video/project-plan.ts");
  const layer = { ...createLayer("player"), x: 100, y: 100 };
  const draft = openSavedPlan({
    scenes: [
      {
        id: crypto.randomUUID(),
        materialId: null,
        durationInFrames: 90,
        actions: [],
        graphic: {
          template: "blank",
          title: "",
          subtitle: "",
          background: "#142527",
          placement: "center",
          layers: [layer],
        },
      },
    ],
  });
  assert.equal(layerIssue(draft.scenes[0].graphic?.layers ?? []), null);
  assert.equal(layer.x, 100);
  assert.ok(layerIssue([layer]));
});
