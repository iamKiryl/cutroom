import { z } from "zod";

export const layerNames = {
  text: "Текст",
  rect: "Прямоугольник",
  circle: "Круг",
  line: "Линия",
  icon: "Значок",
  image: "Изображение",
  player: "Ретроплеер",
} as const;
export type LayerKind = keyof typeof layerNames;
export const motions = {
  none: "Без движения",
  move: "Движение",
  grow: "Масштаб",
  rotate: "Вращение",
  pulse: "Пульсация",
  type: "Печать",
} as const;
const percent = z.number().min(0).max(100);
export const layerSchema = z.strictObject({
  id: z.uuid(),
  kind: z.enum(["text", "rect", "circle", "line", "icon", "image", "player"]),
  name: z.string().max(80),
  text: z.string().max(220),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  x: percent,
  y: percent,
  width: percent.min(1),
  height: percent.min(1),
  angle: z.number().min(-360).max(360),
  opacity: percent,
  size: z.number().min(1).max(30),
  radius: percent,
  font: z.enum(["sans", "serif", "mono"]).optional(),
  assetId: z.uuid().optional(),
  fit: z.enum(["contain", "cover"]).optional(),
  hidden: z.boolean().optional(),
  locked: z.boolean().optional(),
  group: z.uuid().optional(),
  motion: z
    .enum(["none", "move", "grow", "rotate", "pulse", "type"])
    .optional(),
  start: percent.optional(),
  end: percent.optional(),
  fadeIn: percent.optional(),
  fadeOut: percent.optional(),
  dx: z.number().min(-100).max(100).optional(),
  dy: z.number().min(-100).max(100).optional(),
  repeat: z.number().int().min(1).max(20).optional(),
  playAt: percent.optional(),
});
export type Layer = z.infer<typeof layerSchema>;
export function createLayer(kind: LayerKind, assetId?: string): Layer {
  const width =
    kind === "player"
      ? 84
      : kind === "text"
        ? 76
        : kind === "circle" || kind === "icon"
          ? 28
          : 54;
  const height =
    kind === "line" ? 1 : kind === "text" ? 18 : kind === "player" ? 42 : 28;
  return {
    id: crypto.randomUUID(),
    kind,
    name: layerNames[kind],
    text:
      kind === "icon"
        ? "★"
        : kind === "player"
          ? "Night Drive"
          : kind === "text"
            ? "Ваш текст"
            : "",
    x: (100 - width) / 2,
    y: (100 - height) / 2,
    width,
    height,
    angle: 0,
    opacity: 100,
    color:
      kind === "player" ? "#83f5a6" : kind === "text" ? "#ffffff" : "#b6adff",
    radius: kind === "rect" ? 8 : 0,
    size: kind === "icon" ? 18 : 7,
    ...(kind === "image" && assetId ? { assetId } : {}),
  };
}
export function layerIssue(layers: Layer[]) {
  if (new Set(layers.map((l) => l.id)).size !== layers.length)
    return "Повторяется ID объекта.";
  for (const l of layers) {
    if ((l.kind === "image") !== !!l.assetId)
      return "Выберите изображение проекта.";
    if ((l.start ?? 0) >= (l.end ?? 100))
      return "Начало объекта должно быть раньше конца.";
    if ((l.fadeIn ?? 0) + (l.fadeOut ?? 0) > 100)
      return "Сократите появление или затухание.";
    if (l.motion === "type" && l.kind !== "text")
      return "Печать доступна для текста.";
  }
  return null;
}
export function layerAssets(plan: {
  scenes: Array<{ graphic?: { layers?: Layer[] } } | { materialId: string }>;
}) {
  const assets = new Set<string>();
  for (const scene of plan.scenes)
    if ("graphic" in scene)
      for (const layer of scene.graphic?.layers ?? [])
        if (layer.assetId) assets.add(layer.assetId);
  return [...assets];
}
export function layerPose(l: Layer, time: number) {
  const start = l.start ?? 0,
    end = l.end ?? 100;
  const t = Math.max(
    0,
    Math.min(1, (time - start) / Math.max(0.001, end - start)),
  );
  const cycles = t * (l.repeat ?? 1);
  const phase = t === 1 ? 1 : cycles % 1;
  const fade = Math.min(
    1,
    l.fadeIn ? (t * 100) / l.fadeIn : 1,
    l.fadeOut ? ((1 - t) * 100) / l.fadeOut : 1,
  );
  return {
    visible: !l.hidden && time >= start && time <= end,
    opacity: (fade * l.opacity) / 100,
    x: l.x + (l.motion === "move" ? (l.dx ?? 15) * phase : 0),
    y: l.y + (l.motion === "move" ? (l.dy ?? 0) * phase : 0),
    angle: l.angle + (l.motion === "rotate" ? 360 * phase : 0),
    scale:
      l.motion === "grow"
        ? 0.2 + phase * 0.8
        : l.motion === "pulse"
          ? 1 + 0.12 * Math.sin(phase * Math.PI * 2)
          : 1,
    text:
      l.motion === "type"
        ? Array.from(l.text)
            .slice(0, Math.ceil(Array.from(l.text).length * phase))
            .join("")
        : l.text,
    progress: t,
  };
}
