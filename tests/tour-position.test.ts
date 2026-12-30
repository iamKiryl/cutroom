import { strict as assert } from "node:assert";
import { test } from "node:test";
import { positionTour } from "../src/projects/tour-position.ts";

test("help stays on screen and outside the highlighted control", () => {
  for (const [width, height] of [
    [1280, 720],
    [390, 844],
    [320, 460],
  ]) {
    const card = { width: Math.min(330, width - 24), height: 226 };
    for (const target of [
      { left: width - 140, top: 8, width: 130, height: 40 },
      { left: 0, top: height - 50, width, height: 50 },
      { left: 8, top: 80, width: width - 16, height: height * 0.49 },
      { left: width - 140, top: height / 2, width: 130, height: 80 },
    ]) {
      const pos = positionTour(target, { width, height }, card);
      const right = pos.left + card.width,
        bottom = pos.top + Math.min(pos.maxHeight, card.height);
      assert.ok(
        pos.left >= 12 &&
          right <= width - 12 &&
          pos.top >= 12 &&
          bottom <= height - 12,
      );
      assert.ok(pos.maxHeight > 90);
      assert.ok(
        bottom <= target.top ||
          pos.top >= target.top + target.height ||
          right <= target.left ||
          pos.left >= target.left + target.width,
      );
    }
  }
});
