import assert from "node:assert/strict";
import test from "node:test";
import {
  componentLimit,
  componentSchema,
  exportComponent,
  importComponent,
  instantiate,
} from "../src/projects/components.ts";
import { snapshot } from "../src/video/keyframes.ts";
import { createLayer } from "../src/video/layers.ts";

function fixture() {
  const shape = createLayer("circle");
  shape.keys = [
    snapshot(shape, 0),
    snapshot({ ...shape, color: "#000000", x: 30 }, 100),
  ];
  return {
    id: crypto.randomUUID(),
    name: "Подпись",
    parts: [
      { layer: shape, text: false, color: true },
      { layer: createLayer("text"), text: true, color: false },
    ],
  };
}
test("components preserve animation, isolate copies and expose only selected controls", () => {
  const preset = componentSchema.parse(fixture());
  const [shape, label] = preset.parts;
  const fields = new FormData();
  fields.set(`text-${label.layer.id}`, "Привет");
  fields.set(`color-${label.layer.id}`, "#123456");
  fields.set(`color-${shape.layer.id}`, "#abcdef");
  const [a, b] = instantiate(preset, fields, 28);
  const [other] = instantiate(preset, new FormData(), 0);
  assert.ok(a.group);
  assert.equal(a.group, b.group);
  assert.notEqual(a.group, other.group);
  assert.notEqual(a.id, other.id);
  assert.notEqual(a.id, shape.layer.id);
  assert.equal(b.text, "Привет");
  assert.equal(b.color, label.layer.color);
  assert.equal(a.keys?.[1].color, "#abcdef");
  assert.equal(a.keys?.[1].x, 30);
  assert.equal(other.keys?.[1].color, "#000000");
  assert.deepEqual(other.keys, shape.layer.keys);
  assert.throws(() => instantiate(preset, fields, 29), /30/);
});
test("components reject missing or duplicate layers and project-bound assets", () => {
  const item = fixture();
  for (const layer of [
    item.parts[0].layer,
    createLayer("image", crypto.randomUUID()),
    { ...createLayer("text"), locked: true },
    { ...createLayer("text"), hidden: true },
  ]) {
    assert.equal(
      componentSchema.safeParse({
        ...item,
        parts: [item.parts[0], { layer, text: true, color: false }],
      }).success,
      false,
    );
  }
  assert.equal(
    componentSchema.safeParse({ ...item, parts: item.parts.slice(1) }).success,
    false,
  );
});

test("component JSON round trip preserves keys and controls with a fresh library ID", () => {
  const original = componentSchema.parse(fixture());
  const raw = exportComponent(original);
  const copy = importComponent(raw);
  assert.notEqual(copy.id, original.id);
  assert.notEqual(copy.id, importComponent(raw).id);
  assert.deepEqual(copy.parts, JSON.parse(JSON.stringify(original.parts)));
  assert.equal(copy.name, original.name);
});
test("component file rejects oversized, malformed and incompatible data", () => {
  const raw = exportComponent(componentSchema.parse(fixture()));
  const file = JSON.parse(raw);
  assert.throws(
    () => importComponent("я".repeat(componentLimit / 2 + 1)),
    /512/,
  );
  assert.throws(() => importComponent("{"), /JSON/);
  for (const bad of [
    { ...file, version: 2 },
    { ...file, format: "cutroom.block" },
    { ...file, extra: true },
  ]) {
    assert.throws(() => importComponent(JSON.stringify(bad)), /версии/);
  }
  file.component.parts[0].layer = createLayer("image", crypto.randomUUID());
  assert.throws(() => importComponent(JSON.stringify(file)), /версии/);
});
