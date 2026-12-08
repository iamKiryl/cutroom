import assert from "node:assert/strict";
import { test } from "node:test";
import { withEffectTools } from "../src/server/effect-tools.ts";

test("all seven effect tools validate action parameters, access and material scope", async () => {
  let allowed = true;
  const area = { x: 0.1, y: 0.2, width: 0.3, height: 0.3 };
  const examples = {
    outline: { area },
    zoom: {},
    type_text: { area, text: "Привет" },
    click: { area },
    move_cursor: {
      path: [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ],
    },
    reveal: { area, count: 4 },
    fade_in: {},
  };
  await withEffectTools(
    () => {
      if (!allowed) throw new Error("signed out");
    },
    (id) => id === "selected",
    async (tools) => {
      assert.equal(tools.declarations.length, 7);
      for (const [kind, example] of Object.entries(examples)) {
        const name = `effect_${kind}`;
        const args = {
          materialId: "selected",
          durationInFrames: 30,
          startFrame: 0,
          endFrame: 10,
          ...example,
        };
        assert.deepEqual((await tools.call(name, args)).action, {
          kind,
          enabled: true,
          startFrame: 0,
          endFrame: 10,
          area: null,
          text: null,
          count: null,
          ...example,
        });
        assert.ok((await tools.call(name, { ...args, endFrame: 40 })).error);
        assert.ok((await tools.call(name, { ...args, startFrame: -1 })).error);
        assert.ok(
          (await tools.call(name, { ...args, materialId: "foreign" })).error,
        );
        allowed = false;
        assert.ok((await tools.call(name, args)).error);
        allowed = true;
      }
    },
  );
});
