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
