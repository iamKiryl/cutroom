import assert from "node:assert/strict";
import { test } from "node:test";
import {
  blockFileLimit,
  exportBlock,
  importBlock,
} from "../src/projects/layer-presets.ts";
import { dialogueFrames, parseDialogue } from "../src/video/dialogue.ts";
import { createLayer, layerIssue } from "../src/video/layers.ts";

test("dialogue keeps authors, emoji, colons, relative reading time and line numbers", () => {
  const text = "  Я: Привет 👋\r\n\n Лена: 10:30?\nЯ: ок";
  const { messages, total, error } = parseDialogue(text);
  assert.equal(error, "");
  assert.deepEqual(
    messages.map((m) => m.right),
    [true, false, true],
  );
  assert.equal(messages[1].body, "10:30?");
  assert.equal(messages[0].body, "Привет 👋");
  assert.equal(messages[2].start, messages[0].weight + messages[1].weight);
  assert.equal(dialogueFrames(text, 1, 30), Math.ceil(total * 30));
  assert.ok(messages[0].weight > messages[2].weight);
  assert.match(parseDialogue("Я: всё\n\nНет имени").error, /3/);
  for (const bad of [
    "",
    "Имя: ",
    "А: 1\nБ: 2\nВ: 3",
    "Я: ок\n".repeat(61),
    `Я: ${"о".repeat(401)}`,
  ])
    assert.ok(layerIssue([{ ...createLayer("chat"), dialogue: bad }]));
});
test("portable blocks are validated, detached and independent", () => {
  for (const kind of ["player", "face", "record", "chat"] as const) {
    const layer = {
      ...createLayer(kind),
      group: crypto.randomUUID(),
      locked: true,
    };
    const json = exportBlock(layer);
    const copy = importBlock(json);
    assert.equal(copy.kind, layer.kind);
    assert.notEqual(copy.id, layer.id);
    assert.notEqual(importBlock(json).id, copy.id);
    assert.equal(copy.dialogue, layer.dialogue);
    assert.equal(copy.group, undefined);
    assert.ok(!copy.locked);
    const raw = JSON.parse(json);
    for (const invalid of [
      { ...raw, version: 2 },
      { ...raw, html: "script" },
      { ...raw, layer: { ...raw.layer, assetId: crypto.randomUUID() } },
      { ...raw, layer: { ...raw.layer, x: -100 } },
      { ...raw, layer: createLayer("image", crypto.randomUUID()) },
    ])
      assert.throws(() => importBlock(JSON.stringify(invalid)));
  }
  assert.throws(() => importBlock(" ".repeat(blockFileLimit + 1)));
  assert.throws(() => importBlock("{"));
});
