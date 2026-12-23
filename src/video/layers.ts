import { z } from "zod";
import { parseDialogue, sampleDialogue } from "./dialogue.ts";
import { keyLimit, keySchema, pointFields, typeText } from "./keyframes.ts";

export const layerNames = {
  text: "Текст",
  rect: "Прямоугольник",
  circle: "Круг",
  line: "Линия",
  icon: "Значок",
  image: "Изображение",
  chat: "Переписка",
  player: "Ретроплеер",
  face: "Смайлик",
  record: "Пластинка",
} as const;
export type LayerKind = keyof typeof layerNames;
export const motions = {
  none: "Без движения",
  move: "Движение",
  grow: "Масштаб",
  rotate: "Вращение",
  pulse: "Пульсация",
  type: "Печать",
  float: "Парение",
  swing: "Покачивание",
} as const;
export const transitionStyle = z.enum([
  "fade",
  "zoom",
  "pop",
  "left",
  "right",
  "top",
  "bottom",
  "blur",
]);
export const transitionCurves = {
  linear: "Равномерно",
  smooth: "Плавно",
  soft: "С замедлением",
};
export const expressions = {
  smile: "Улыбка",
  wink: "Подмигивание",
  love: "Сердечки",
  wow: "Удивление",
  cool: "В очках",
  laugh: "Смех",
  sad: "Грусть",
  sleep: "Сонный",
};
export const accents = {
  none: "Без эффекта",
  sparkles: "Искры",
  rays: "Лучи",
  halo: "Волны",
};
export const skins = { silver: "Серебро", night: "Графит", berry: "Сирень" };

const percent = z.number().min(0).max(100);
export const layerSchema = z.strictObject({
  id: z.uuid(),
  kind: z.enum([
    "text",
    "rect",
    "circle",
    "line",
    "icon",
    "image",
    "chat",
    "player",
    "face",
    "record",
  ]),
  name: z.string().max(80),
  text: z.string().max(220),
  ...pointFields,
  keys: z.array(keySchema).min(1).max(keyLimit).optional(),
  keyCurve: z.enum(["linear", "smooth"]).optional(),
  rhythm: z.enum(["none", "bounce", "shake", "glow"]).optional(),
  radius: percent,
  font: z.enum(["sans", "serif", "mono"]).optional(),
  assetId: z.uuid().optional(),
  fit: z.enum(["contain", "cover"]).optional(),
  hidden: z.boolean().optional(),
  locked: z.boolean().optional(),
  group: z.uuid().optional(),
  motion: z
    .enum(["none", "move", "grow", "rotate", "pulse", "type", "float", "swing"])
    .optional(),
  start: percent.optional(),
  end: percent.optional(),
  entrance: transitionStyle.optional(),
  exit: transitionStyle.optional(),
  curve: z.enum(["linear", "smooth", "soft"]).optional(),
  fadeIn: percent.optional(),
  fadeOut: percent.optional(),
  dx: z.number().min(-100).max(100).optional(),
  dy: z.number().min(-100).max(100).optional(),
  repeat: z.number().int().min(1).max(20).optional(),
  playAt: percent.optional(),
  dialogue: z.string().max(4000).optional(),
  theme: z.enum(["light", "dark", "glass"]).optional(),
  typing: z.boolean().optional(),
  emojiMotion: z.boolean().optional(),
  flip: z.boolean().optional(),
  incoming: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .optional(),

  skin: z.enum(["silver", "night", "berry"]).optional(),
  bars: z.number().int().min(6).max(48).optional(),
  speed: z.number().min(0.25).max(3).optional(),
  accent: z.enum(["none", "sparkles", "rays", "halo"]).optional(),
  accentColor: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .optional(),
  intensity: percent.optional(),
});
export type Layer = z.infer<typeof layerSchema>;
export function createLayer(kind: LayerKind, assetId?: string): Layer {
  const width =
    kind === "chat"
      ? 80
      : kind === "player"
        ? 84
        : kind === "text"
          ? 76
          : ["circle", "icon", "face", "record"].includes(kind)
            ? 28
            : 54;
  const height =
    kind === "chat"
      ? 76
      : kind === "line"
        ? 1
        : kind === "text"
          ? 18
          : kind === "player"
            ? 42
            : 28;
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
    ...(kind === "chat"
      ? { dialogue: sampleDialogue, theme: "dark" as const, color: "#3968df" }
      : {}),
    ...(kind === "face"
      ? {
          color: "#ffca44",
          expression: "smile" as const,
          motion: "float" as const,
          repeat: 2,
        }
      : {}),
    ...(kind === "record"
      ? { color: "#ff7967", motion: "rotate" as const, repeat: 2 }
      : {}),
    ...(kind === "image" && assetId ? { assetId } : {}),
  };
}
// Limit the layer box on both axes, including during translation and scaling.
export function axisLimits(size: number) {
  return { min: -0.9 * size, max: 100 - 0.1 * size };
}
export function keepInFrame(layer: Layer): Layer {
  const x = axisLimits(layer.width),
    y = axisLimits(layer.height);
  return {
    ...layer,
    x: Math.min(x.max, Math.max(x.min, layer.x)),
    y: Math.min(y.max, Math.max(y.min, layer.y)),
  };
}

// A duration without a style is the original linear opacity transition.
export function transitionTimes(layer: Layer) {
  return {
    entry: layer.fadeIn ?? (layer.entrance ? 15 : 0),
    leave: layer.fadeOut ?? (layer.exit ? 15 : 0),
  };
}
export function layerIssue(layers: Layer[]) {
  if (new Set(layers.map((l) => l.id)).size !== layers.length)
    return "Повторяется ID объекта.";
  for (const l of layers) {
    if (l.kind === "chat") {
      const { error } = parseDialogue(l.dialogue ?? "");
      if (error) return error;
    } else if (l.dialogue !== undefined)
      return "Текст переписки доступен только в блоке «Переписка».";
    if (l.kind !== "face" && (l.emoji || l.keys?.some((k) => k.emoji)))
      return "Эмодзи доступны в слое «Смайлик».";
    let last = -1;
    for (const k of l.keys ?? []) {
      if (k.at <= last)
        return "Расположите ключевые кадры по времени без повторов.";
      last = k.at;
      const x = axisLimits(k.width),
        y = axisLimits(k.height);
      if (
        k.x < x.min - 1e-6 ||
        k.x > x.max + 1e-6 ||
        k.y < y.min - 1e-6 ||
        k.y > y.max + 1e-6
      )
        return "В ключевом кадре объект выходит за границы.";
    }
    const clamped = keepInFrame(l);
    if (Math.abs(l.x - clamped.x) > 1e-6 || Math.abs(l.y - clamped.y) > 1e-6)
      return "Оставьте в кадре часть объекта или нажмите «В центр».";
    if ((l.kind === "image") !== !!l.assetId)
      return "Выберите изображение проекта.";
    if ((l.start ?? 0) >= (l.end ?? 100))
      return "Начало объекта должно быть раньше конца.";
    const { entry, leave } = transitionTimes(l);
    if (entry + leave > 100) return "Сократите появление или затухание.";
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
export function transitionCurve(layer: Layer) {
  return layer.curve ?? (layer.entrance || layer.exit ? "smooth" : "linear");
}
export function transitionFrame(
  layer: Layer,
  frames: number,
  part: "entry" | "middle" | "leave",
) {
  const { entry, leave } = transitionTimes(layer);
  const local =
    part === "entry"
      ? entry / 2
      : part === "leave"
        ? 100 - leave / 2
        : (entry + 100 - leave) / 2;
  const start = layer.start ?? 0;
  return Math.round(
    ((frames - 1) * (start + (((layer.end ?? 100) - start) * local) / 100)) /
      100,
  );
}
function transitionAt(layer: Layer, t: number) {
  const { entry, leave } = transitionTimes(layer);
  const incoming = entry > 0 && t * 100 < entry;
  const style = incoming ? layer.entrance : layer.exit;
  const raw = incoming
    ? (t * 100) / entry
    : leave
      ? Math.min(1, ((1 - t) * 100) / leave)
      : 1;
  const curve = transitionCurve(layer);
  const opacity =
    curve === "smooth"
      ? raw * raw * (3 - 2 * raw)
      : curve === "soft"
        ? 1 - (1 - raw) ** 3
        : raw;
  const remaining = 1 - opacity;
  const distance = remaining * 0.36;
  // Back easing overshoots once before settling at the authored scale.
  const scale =
    style === "pop"
      ? 1 + 0.65 * remaining ** 2 * (1.7 - 2.7 * remaining)
      : style === "zoom"
        ? 1 - 0.55 * remaining
        : 1;
  return {
    opacity,
    scale,
    x:
      layer.width *
      distance *
      (style === "left" ? -1 : style === "right" ? 1 : 0),
    y:
      layer.height *
      distance *
      (style === "top" ? -1 : style === "bottom" ? 1 : 0),
    blur: style === "blur" ? remaining : 0,
  };
}

export function layerPose(
  l: Layer,
  time: number,
  aspect = 1,
  imageAspect?: number,
  beatTime?: number,
) {
  const start = l.start ?? 0,
    end = l.end ?? 100;
  const t = Math.max(
    0,
    Math.min(1, (time - start) / Math.max(0.001, end - start)),
  );
  const cycles = t * (l.repeat ?? 1);
  const phase = t === 1 ? 1 : cycles % 1;
  const transition = transitionAt(l, t);
  const wave = Math.sin(phase * Math.PI * 2);
  const beat =
    beatTime === undefined
      ? Math.sin(Math.PI * phase) ** 2
      : Math.exp(-6 * beatTime);
  const bounce = l.rhythm === "bounce" ? beat : 0;
  const shake =
    l.rhythm === "shake"
      ? Math.sin((beatTime ?? phase) * Math.PI * 8) * beat
      : 0;
  const scale =
    transition.scale *
    (1 + 0.07 * bounce) *
    (l.motion === "grow"
      ? 0.2 + phase * 0.8
      : l.motion === "pulse"
        ? 1 + 0.12 * wave
        : 1);
  const angle =
    l.angle +
    shake * 5 +
    (l.motion === "rotate" ? 360 * phase : l.motion === "swing" ? wave * 9 : 0);
  const x =
    l.x + transition.x + (l.motion === "move" ? (l.dx ?? 15) * phase : 0);
  const y =
    l.y -
    bounce * Math.min(9, l.height * 0.25) +
    transition.y +
    (l.motion === "move"
      ? (l.dy ?? 0) * phase
      : l.motion === "float"
        ? wave * 3
        : 0);
  // A rotated or circular shape has empty corners. Keep an interior point on screen.
  const boxW = l.width * aspect,
    boxH = l.height;
  const round = ["face", "record", "circle"].includes(l.kind);
  const fit = l.kind === "image" && l.fit !== "cover" ? imageAspect : undefined;
  const w = round
    ? Math.min(boxW, boxH)
    : fit
      ? Math.min(boxW, boxH * fit)
      : boxW;
  const h = round ? w : fit ? Math.min(boxH, boxW / fit) : boxH;
  const outside = (position: number, limit: number) =>
    position - Math.max(0, Math.min(position, limit));
  const dx = outside(x * aspect + boxW / 2, 100 * aspect);
  const dy = outside(y + boxH / 2, 100);
  const radians = (angle * Math.PI) / 180;
  const cosine = Math.cos(radians),
    sine = Math.sin(radians);
  // Project the shortest vector to the frame into local object coordinates.
  const distance =
    round || (l.kind === "rect" && l.radius > 0)
      ? Math.hypot(dx / w, dy / h)
      : Math.max(
          Math.abs(dx * cosine + dy * sine) / w,
          Math.abs(dy * cosine - dx * sine) / h,
        );
  const reach = ["icon", "text"].includes(l.kind)
    ? 0
    : 0.4 * Math.min(scale, 1);
  const correction = distance > reach ? 1 - reach / distance : 0;
  const adjustX = (-dx * correction) / aspect,
    adjustY = -dy * correction;
  return {
    visible: !l.hidden && time >= start && time <= end,
    opacity: (transition.opacity * l.opacity) / 100,
    glow: l.rhythm === "glow" ? beat : 0,
    blur: transition.blur,
    x: x + adjustX,
    y: y + adjustY,
    adjustX,
    adjustY,
    contentWidth: w / aspect,
    contentHeight: h,
    angle,
    scale,
    text: l.motion === "type" ? typeText(l.text, phase) : l.text,
    progress: t,
  };
}
