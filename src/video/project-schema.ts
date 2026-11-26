import { z } from "zod";
import { cursorPointLimit, effectKinds } from "./project-effects.ts";

const coordinate = z.number().min(0).max(1);
const area = z.strictObject({
  x: coordinate,
  y: coordinate,
  width: coordinate,
  height: coordinate,
});
const legacyScene = z.strictObject({
  materialId: z.string(),
  durationInFrames: z.number().int().min(1).max(300),
  zoom: z.boolean(),
  highlight: area.nullable(),
  fadeIn: z.boolean(),
});

const action = z.strictObject({
  kind: z.enum(effectKinds),
  startFrame: z.number().int().min(0),
  endFrame: z.number().int().min(1),
  area: area.nullable(),
  text: z.string().trim().min(1).max(160).nullable(),
  count: z.number().int().min(2).max(24).nullable(),
  enabled: z.boolean(),
  typingStyle: z
    .strictObject({
      background: z
        .union([z.literal("transparent"), z.string().regex(/^#[0-9a-f]{6}$/i)])
        .optional(),
      foreground: z
        .string()
        .regex(/^#[0-9a-f]{6}$/i)
        .optional(),
      font: z.enum(["sans", "serif", "mono"]).optional(),
      scale: z.number().int().min(50).max(200).optional(),
    })
    .optional(),
  cursorColor: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .optional(),
  path: z
    .array(z.strictObject({ x: coordinate, y: coordinate }))
    .max(cursorPointLimit)
    .optional(),
});
const timedScene = z.strictObject({
  materialId: z.string(),
  durationInFrames: z.number().int().min(1),
  actions: z.array(action).max(20),
});

export const editablePlanSchema = z.strictObject({
  scenes: z.array(timedScene).min(2).max(10),
});
export const videoPlanSchema = z.strictObject({
  scenes: z
    .array(z.union([timedScene, legacyScene]))
    .min(2)
    .max(10),
});
