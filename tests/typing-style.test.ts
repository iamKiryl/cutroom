import { strict as assert } from "node:assert";
import { test } from "node:test";
import { editPlan } from "../src/video/project-plan.ts";
import { fieldColor, textContrast } from "../src/video/typing-style.ts";

test("typing samples inside the selected region and ignores isolated text pixels", () => {
  const sample = (x: number, y: number) =>
    x < 0.5 ? "#f0f0f0" : y < 0.15 ? "#ffffff" : "#192331";
  for (const [x, expected, foreground] of [
    [0, "#f0f0f0", "#000000"],
    [0.5, "#192331", "#ffffff"],
  ] as const) {
    const color = fieldColor({ x, y: 0, width: 0.5, height: 0.8 }, sample);
    assert.equal(color, expected);
    assert.equal(textContrast(color), foreground);
  }
});
test("opening a previous typing plan preserves its legacy appearance", () => {
  const old = {
    scenes: [
      {
        materialId: "a",
        durationInFrames: 30,
        actions: [
          {
            kind: "type_text" as const,
            text: "Привет",
            startFrame: 0,
            endFrame: 20,
            area: { x: 0, y: 0, width: 1, height: 1 },
            enabled: true,
            count: null,
          },
        ],
      },
    ],
  };
  assert.deepEqual(editPlan(old), old);
});
