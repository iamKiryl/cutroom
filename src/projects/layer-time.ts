import type { Layer } from "../video/layers.ts";
import type { DragMode } from "./timeline-edit.ts";

// A layer uses inclusive percentages. The timeline displays an exclusive end.
export function layerRange(layer: Layer, frames: number) {
  const last = frames - 1;
  const start = Math.max(
    0,
    Math.ceil(((layer.start ?? 0) * last) / 100 - 1e-8),
  );
  const end = Math.floor(((layer.end ?? 100) * last) / 100 + 1e-8) + 1;
  return { start, end };
}

export function retimeLayer(
  layer: Layer,
  frames: number,
  mode: DragMode,
  delta: number,
) {
  if (layer.locked || frames < 2 || !Number.isSafeInteger(delta) || !delta)
    return layer;
  const { start, end } = layerRange(layer, frames);
  const shift =
    mode === "move" ? Math.max(-start, Math.min(frames - end, delta)) : 0;
  const from =
    mode === "start"
      ? Math.max(0, Math.min(end - 2, start + delta))
      : start + shift;
  const until =
    mode === "end"
      ? Math.min(frames, Math.max(start + 2, end + delta))
      : end + shift;
  if (until - from < 2 || (from === start && until === end)) return layer;
  return {
    ...layer,
    start: (from * 100) / (frames - 1),
    end: ((until - 1) * 100) / (frames - 1),
  };
}
