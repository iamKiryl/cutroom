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

test("object MCP checks scope, authorization, valid timing and removal", async () => {
  let allowed = true;
  await withEffectTools(
    () => {
      if (!allowed) throw new Error("forbidden");
    },
    () => false,
    async (tools) => {
      const sceneId = crypto.randomUUID();
      const call = (args: Record<string, unknown>) =>
        tools.call("edit_object", { sceneId, ...args });
      assert.ok(
        (await call({ operation: "add", kind: "face", changes: { x: -28 } }))
          .error,
      );
      assert.ok(
        (
          await call({
            operation: "add",
            kind: "chat",
            changes: { dialogue: "bad" },
          })
        ).error,
      );
      const chat = await call({
        operation: "add",
        kind: "chat",
        changes: { dialogue: "Я: Привет!\nДруг: 👋" },
      });
      const chatId = (chat.layers as { id: string }[])[0].id;
      const edited = await call({
        operation: "update",
        objectId: chatId,
        changes: {
          theme: "light",
          flip: true,
          entrance: "left",
          exit: "blur",
          curve: "smooth",
        },
      });
      assert.equal((edited.layers as { theme: string }[])[0].theme, "light");
      assert.equal((edited.layers as { exit: string }[])[0].exit, "blur");
      assert.ok(
        (
          await call({
            operation: "update",
            objectId: chatId,
            changes: { fadeIn: 90 },
          })
        ).error,
      );
      await call({ operation: "remove", objectId: chatId });
      const result = await call({
        operation: "add",
        kind: "face",
        changes: { x: -17, expression: "wink", accent: "rays" },
      });
      assert.equal(
        (result.layers as { expression: string }[])[0].expression,
        "wink",
      );
      const objectId = (result.layers as { id: string }[])[0].id;
      assert.ok(
        (
          await call({
            operation: "update",
            objectId,
            changes: { start: 95, end: 10 },
          })
        ).error,
      );
      assert.ok(
        (
          await call({
            operation: "remove",
            sceneId: crypto.randomUUID(),
            objectId,
          })
        ).error,
      );
      allowed = false;
      assert.ok((await call({ operation: "remove", objectId })).error);
      allowed = true;
      assert.deepEqual(
        (await call({ operation: "remove", objectId })).layers,
        [],
      );
    },
    true,
  );
});
