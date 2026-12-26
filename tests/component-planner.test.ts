import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  componentTarget,
  mentionedComponents,
} from "../src/server/components.ts";
import { withEffectTools } from "../src/server/effect-tools.ts";
import { createGeminiPlanner, GenerationError } from "../src/server/gemini.ts";
import { createLayer } from "../src/video/layers.ts";
import type { EditablePlan } from "../src/video/project-plan.ts";

test("the assistant distinguishes standalone components, inline emoji and ambiguous edits", () => {
  assert.deepEqual(
    mentionedComponents("Покажи проигрыватель и виниловую пластинку"),
    ["player", "record"],
  );
  assert.deepEqual(mentionedComponents("A conversation with emoji"), ["chat"]);
  assert.deepEqual(mentionedComponents("Анимированный эмоджи"), ["face"]);
  const first = createLayer("player");
  const scenes = new Map([[randomUUID(), [first, createLayer("player")]]]);
  assert.equal(
    componentTarget("Change the retro player skin", scenes),
    undefined,
  );
  assert.equal(componentTarget("Удали плеер", scenes), undefined);
  assert.equal(
    componentTarget(
      "Измени цвет плеера",
      new Map([["one", [first, createLayer("face")]]]),
    )?.objectId,
    first.id,
  );
});

function fixture() {
  const sceneId = randomUUID();
  const selected = createLayer("face");
  const neighbor = createLayer("face");
  const plan: EditablePlan = {
    format: "1:1",
    audio: { style: "neon", volume: 32, sync: true, bpm: 120 },
    scenes: [
      {
        id: sceneId,
        materialId: null,
        durationInFrames: 205,
        actions: [
          {
            kind: "fade_in",
            enabled: true,
            startFrame: 0,
            endFrame: 12,
            area: null,
            text: null,
            count: null,
          },
        ],
        graphic: {
          template: "blank",
          layers: [neighbor, selected],
          title: "",
          subtitle: "",
          placement: "center",
          background: "#272314",
        },
      },
    ],
  };
  const focus = { sceneId, objectId: selected.id };
  const revise = (target: string, changes: object) => {
    const planner = createGeminiPlanner({
      model: "gemini-3.5-flash-lite",
      apiKey: "fixture",
      request: async (_, init) => {
        const body = JSON.parse(String(init?.body));
        const schema =
          body.tools[0].functionDeclarations[0].parametersJsonSchema;
        assert.deepEqual(schema.properties.objectId.enum, [selected.id]);
        const args = {
          operation: "update",
          sceneId,
          objectId: target,
          changes,
        };
        return Response.json({
          candidates: [
            {
              finishReason: "STOP",
              content: {
                parts: [{ functionCall: { name: "edit_object", args } }],
              },
            },
          ],
        });
      },
    });
    return withEffectTools(
      () => {},
      () => false,
      (tools) =>
        planner(
          "Make it pulse and use 🚀",
          [],
          new AbortController().signal,
          plan,
          tools,
          plan.format,
          focus,
        ),
      true,
      plan,
    );
  };
  return { plan, revise, selected, neighbor };
}

test("a focused emoji update preserves the other layer, timeline, effects and audio", async () => {
  const { plan, revise, selected } = fixture();
  const expected = structuredClone(plan);
  const result = await revise(selected.id, {
    emoji: "🚀",
    expression: "cool",
    motion: "pulse",
  });
  const layers = expected.scenes[0].graphic?.layers;
  assert.ok(layers);
  layers[1] = { ...selected, emoji: "🚀", motion: "pulse" };
  assert.deepEqual(result, expected);
  assert.equal(selected.emoji, undefined);
});

test("reject edits to a different layer, unrelated component properties and no-op replies", async () => {
  const { revise, neighbor, selected } = fixture();
  for (const [id, changes] of [
    [neighbor.id, { motion: "pulse" }],
    [selected.id, { bars: 20 }],
    [selected.id, { motion: selected.motion }],
  ] as const) {
    await assert.rejects(revise(id, changes), GenerationError);
  }
});

test("a missing record is added once alongside the player without regenerating the scene", async () => {
  let calls = 0;
  const sceneId = randomUUID();
  const planner = createGeminiPlanner({
    model: "gemini-3.5-flash-lite",
    apiKey: "fixture",
    request: async (_, init) => {
      const body = JSON.parse(String(init?.body));
      const schema = body.tools[0].functionDeclarations[0].parametersJsonSchema;
      calls++;
      if (calls === 2)
        assert.deepEqual(schema.properties.kind.enum, ["record"]);
      const args =
        calls === 1
          ? {
              operation: "add",
              sceneId,
              kind: "player",
              changes: { text: "Sunset", y: 5 },
            }
          : {
              operation: "add",
              sceneId,
              kind: "record",
              changes: { motion: "rotate", repeat: 5, y: 60 },
            };
      return Response.json({
        candidates: [
          {
            finishReason: "STOP",
            content: {
              parts: [{ functionCall: { name: "edit_object", args } }],
            },
          },
        ],
      });
    },
  });
  const result = (await withEffectTools(
    () => {},
    () => false,
    (tools) =>
      planner(
        "Create a single scene with a retro player and a spinning vinyl record",
        [],
        new AbortController().signal,
        undefined,
        tools,
        "9:16",
      ),
    true,
  )) as EditablePlan;
  assert.equal(calls, 2);
  assert.equal(result.scenes.length, 1);
  assert.deepEqual(
    result.scenes[0].graphic?.layers?.map((layer) => layer.kind),
    ["player", "record"],
  );
});
