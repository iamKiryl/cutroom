import { z } from "zod";
import { layerSchema } from "./layers.ts";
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

export const actionSchema = z.strictObject({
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
export const frameFormat = z.enum(["9:16", "16:9", "1:1"]);
export const graphicSchema = z.strictObject({
  template: z.enum(["title", "statement", "cta", "blank"]),
  layers: z.array(layerSchema).max(30).optional(),
  title: z.string().max(120),
  subtitle: z.string().max(220),
  background: z.string().regex(/^#[0-9a-f]{6}$/i),
  placement: z.enum(["start", "center", "end"]),
});

export const timedScene = z.strictObject({
  materialId: z.string().nullable(),
  id: z.uuid().optional(),
  graphic: graphicSchema.optional(),
  durationInFrames: z.number().int().min(1),
  actions: z.array(actionSchema).max(20),
});

const audioSettings = {
  bpm: z.number().int().min(60).max(200),
  volume: z.number().int().min(0).max(100),
  sync: z.boolean(),
};
export const audioSchema = z
  .discriminatedUnion("style", [
    z.strictObject({ style: z.enum(["neon", "drums"]), ...audioSettings }),
    z.strictObject({
      style: z.literal("upload"),
      ...audioSettings,
      assetId: z.uuid(),
      durationFrames: z.number().int().min(1).max(9000),
      startFrame: z.number().int().min(0).max(8999),
      firstBeatFrame: z.number().int().min(0).max(8999),
    }),
  ])
  .refine(
    (audio) =>
      audio.style !== "upload" ||
      (audio.startFrame < audio.durationFrames &&
        audio.firstBeatFrame < audio.durationFrames),
  );
export const editablePlanSchema = z.strictObject({
  format: frameFormat.optional(),
  audio: audioSchema.optional(),
  scenes: z.array(timedScene).min(1).max(10),
});
export const videoPlanSchema = z.strictObject({
  format: frameFormat.optional(),
  audio: audioSchema.optional(),
  scenes: z
    .array(z.union([timedScene, legacyScene]))
    .min(1)
    .max(10),
});
