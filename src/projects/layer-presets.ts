import { z } from "zod";
import { offsetKeys } from "../video/keyframes.ts";
import { type Layer, layerIssue, layerSchema } from "../video/layers.ts";

export function canSavePreset(layer: Layer) {
  return (
    ["chat", "face", "player", "record"].includes(layer.kind) &&
    !layerIssue([layer])
  );
}
export function copyPreset(layer: Layer, name = layer.name): Layer {
  const { locked, hidden, group, ...props } = layer;
  return offsetKeys(
    {
      ...props,
      name,
      id: crypto.randomUUID(),
      x: (100 - layer.width) / 2,
      y: (100 - layer.height) / 2,
    },
    (100 - layer.width) / 2 - layer.x,
    (100 - layer.height) / 2 - layer.y,
  );
}
export function readPresets(key: string): Layer[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((value) => {
      const parsed = layerSchema.safeParse(value);
      return parsed.success && canSavePreset(parsed.data) ? [parsed.data] : [];
    });
  } catch {
    return [];
  }
}

export const blockFileLimit = 65536;
const blockFile = z.strictObject({
  format: z.literal("cutroom.block"),
  version: z.literal(1),
  layer: layerSchema,
});
export function exportBlock(layer: Layer) {
  if (!canSavePreset(layer)) throw new Error("Сохраните корректный блок.");
  return JSON.stringify(
    { format: "cutroom.block", version: 1, layer: copyPreset(layer) },
    null,
    2,
  );
}
export function importBlock(text: string) {
  if (new TextEncoder().encode(text).length > blockFileLimit)
    throw new Error("Максимальный размер блока — 64 КБ.");
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("Не удалось прочитать JSON.");
  }
  const file = blockFile.safeParse(raw);
  if (
    !file.success ||
    !file.data.layer.name.trim() ||
    !canSavePreset(file.data.layer)
  )
    throw new Error(
      "Выберите заготовку Cutroom версии 1 без внешних материалов.",
    );
  return copyPreset(file.data.layer);
}
export function downloadBlock(layer: Layer) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([exportBlock(layer)], { type: "application/json" }),
  );
  link.download = `${layer.name.replace(/[^\p{L}\p{N} _-]/gu, "_")}.cutroom.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
