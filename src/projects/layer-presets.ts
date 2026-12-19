import { type Layer, layerIssue, layerSchema } from "../video/layers.ts";

export function canSavePreset(layer: Layer) {
  return (
    ["face", "player", "record"].includes(layer.kind) && !layerIssue([layer])
  );
}
export function copyPreset(layer: Layer, name = layer.name): Layer {
  const { locked, hidden, group, ...props } = layer;
  return {
    ...props,
    name,
    id: crypto.randomUUID(),
    x: (100 - layer.width) / 2,
    y: (100 - layer.height) / 2,
  };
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
