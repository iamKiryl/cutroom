import { z } from "zod";
import type { Layer } from "./layers.ts";

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
export function typeText(text: string, progress: number) {
  const symbols = Array.from(segmenter.segment(text), (part) => part.segment);
  return symbols.slice(0, Math.ceil(symbols.length * progress)).join("");
}
export function isEmoji(value: string) {
  return (
    value.length <= 48 &&
    Array.from(segmenter.segment(value)).length === 1 &&
    /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(value)
  );
}
export const emojiSchema = z.string().max(48).refine(isEmoji);
export const expressionSchema = z.enum([
  "smile",
  "wink",
  "love",
  "wow",
  "cool",
  "laugh",
  "sad",
  "sleep",
]);
export const pointFields = {
  x: z.number().min(-100).max(100),
  y: z.number().min(-100).max(100),
  width: z.number().min(1).max(100),
  height: z.number().min(1).max(100),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  opacity: z.number().min(0).max(100),
  angle: z.number().min(-360).max(360),
  size: z.number().min(1).max(30),
  emoji: emojiSchema.optional(),
  expression: expressionSchema.optional(),
};
export const keyLimit = 32;
export const keySchema = z.strictObject({
  ...pointFields,
  at: z.number().min(0).max(100),
});
export type KeyPoint = z.infer<typeof keySchema>;
export const animatedFields = Object.keys(
  pointFields,
) as (keyof typeof pointFields)[];
export function snapshot(layer: Layer, at: number): KeyPoint {
  const {
    x,
    y,
    width,
    height,
    color,
    opacity,
    angle,
    size,
    emoji,
    expression,
  } = layer;
  return {
    at,
    x,
    y,
    width,
    height,
    color,
    opacity,
    angle,
    size,
    emoji,
    expression,
  };
}
export function localTime(layer: Layer, time: number) {
  const start = layer.start ?? 0;
  return Math.min(
    100,
    Math.max(
      0,
      ((time - start) * 100) / Math.max(0.001, (layer.end ?? 100) - start),
    ),
  );
}
export function frameOf(layer: Layer, at: number, frames: number) {
  const start = layer.start ?? 0;
  return Math.round(
    ((start + (at * ((layer.end ?? 100) - start)) / 100) * (frames - 1)) / 100,
  );
}
export function keyAtFrame(layer: Layer, frame: number, frames: number) {
  return (
    layer.keys?.find((k) => frameOf(layer, k.at, frames) === frame)?.at ??
    Number(localTime(layer, (frame * 100) / Math.max(1, frames - 1)).toFixed(6))
  );
}
function mixColor(from: string, to: string, t: number) {
  const a = Number.parseInt(from.slice(1), 16),
    b = Number.parseInt(to.slice(1), 16);
  return (
    "#" +
    [16, 8, 0]
      .map((shift) =>
        Math.round(((a >> shift) & 255) * (1 - t) + ((b >> shift) & 255) * t)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}
export function sample(layer: Layer, at: number): Layer {
  const points = layer.keys;
  if (!points?.length) return layer;
  const end = points.findIndex((k) => k.at > at + 1e-6);
  const a = points[end < 0 ? points.length - 1 : Math.max(0, end - 1)];
  const b = end > 0 ? points[end] : a;
  const u = b === a ? 0 : Math.max(0, (at - a.at) / (b.at - a.at));
  const t = layer.keyCurve === "smooth" ? u * u * (3 - 2 * u) : u;
  const mix = (l: number, r: number) => l + (r - l) * t;
  return {
    ...layer,
    x: mix(a.x, b.x),
    y: mix(a.y, b.y),
    width: mix(a.width, b.width),
    height: mix(a.height, b.height),
    angle: mix(a.angle, b.angle),
    size: mix(a.size, b.size),
    opacity: mix(a.opacity, b.opacity),
    color: mixColor(a.color, b.color, t),
    expression: a.expression,
    emoji: a.emoji,
  };
}
export function putKey(layer: Layer, at: number, values: Layer) {
  const keys = (layer.keys ?? []).filter((k) => k.at !== at);
  if (keys.length >= keyLimit) return layer;
  keys.push(snapshot(values, at));
  keys.sort((a, b) => a.at - b.at);
  return { ...layer, keys };
}
export function removeKey(layer: Layer, at: number) {
  const keys = layer.keys?.filter((k) => k.at !== at);
  return keys?.length
    ? { ...layer, keys }
    : { ...sample(layer, at), keys: undefined };
}
export function offsetKeys(layer: Layer, dx: number, dy: number) {
  const keys = layer.keys;
  if (!keys?.length) return layer;
  const x = Math.max(
    ...keys.map((k) => -0.9 * k.width - k.x),
    Math.min(dx, ...keys.map((k) => 100 - 0.1 * k.width - k.x)),
  );
  const y = Math.max(
    ...keys.map((k) => -0.9 * k.height - k.y),
    Math.min(dy, ...keys.map((k) => 100 - 0.1 * k.height - k.y)),
  );
  return {
    ...layer,
    keys: keys.map((k) => ({ ...k, x: k.x + x, y: k.y + y })),
  };
}
