import { z } from "zod";
import { type Layer, layerIssue, layerSchema } from "../video/layers.ts";

const partSchema = z.strictObject({
  layer: layerSchema,
  text: z.boolean(),
  color: z.boolean(),
});
export const componentSchema = z
  .strictObject({
    id: z.uuid(),
    name: z.string().trim().min(1).max(80),
    parts: z.array(partSchema).min(2).max(30),
  })
  .refine(
    ({ parts }) =>
      parts.every(
        ({ layer }) => !layer.assetId && !layer.hidden && !layer.locked,
      ) && !layerIssue(parts.map((p) => p.layer)),
  );
export type ComponentPreset = z.infer<typeof componentSchema>;
export function readComponents(key: string): ComponentPreset[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(data)) return [];
    return data.flatMap((value) => {
      const parsed = componentSchema.safeParse(value);
      return parsed.success ? [parsed.data] : [];
    });
  } catch {
    return [];
  }
}
export function instantiate(
  component: ComponentPreset,
  fields: FormData,
  used: number,
): Layer[] {
  if (used + component.parts.length > 30)
    throw new Error("В сцене не хватит места. Максимум 30 слоёв.");
  const group = crypto.randomUUID();
  return component.parts.map(({ layer, text, color }) => {
    const next = structuredClone(layer);
    next.id = crypto.randomUUID();
    next.group = group;
    const label = fields.get(`text-${layer.id}`);
    const tint = fields.get(`color-${layer.id}`);
    if (text && typeof label === "string") next.text = label;
    if (color && typeof tint === "string" && tint !== layer.color) {
      next.color = tint;
      if (next.keys) for (const key of next.keys) key.color = tint;
    }
    return layerSchema.parse(next);
  });
}

export const componentLimit = 512 * 1024;
const fileSchema = z.strictObject({
  format: z.literal("cutroom.component"),
  version: z.literal(1),
  component: componentSchema,
});
function checkSize(raw: string) {
  if (new TextEncoder().encode(raw).length > componentLimit)
    throw new Error("Максимальный размер компонента — 512 КБ.");
}
export function exportComponent(component: ComponentPreset) {
  const raw = JSON.stringify(
    fileSchema.parse({ format: "cutroom.component", version: 1, component }),
  );
  checkSize(raw);
  return raw;
}
export function importComponent(raw: string) {
  checkSize(raw);
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error("Не удалось прочитать JSON.");
  }
  const file = fileSchema.safeParse(value);
  if (!file.success)
    throw new Error(
      "Нужен файл компонента Cutroom версии 1 без внешних изображений.",
    );
  return { ...file.data.component, id: crypto.randomUUID() };
}
export function downloadComponent(item: ComponentPreset) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([exportComponent(item)], { type: "application/json" }),
  );
  link.download = `${item.name.replace(/[^\p{L}\p{N} _-]/gu, "_")}.component.cutroom.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
