import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { type Layer, layerSchema } from "../video/layers.ts";
export const componentKinds = ["player", "record", "face", "chat"] as const;
export type ComponentKind = (typeof componentKinds)[number];
export type Focus = { sceneId: string; objectId: string };
export type ComponentEdit = Focus & { layer: Layer; kind: ComponentKind };

export const guides = {
  player:
    'Retro music player with built-in equalizer and progress. text is the track title (preserve exact spelling), color the accent, skin silver/night/berry, bars 6–48, playAt playback start in percent of layer time, speed 0.25–3 controls equalizer. Example: {"text":"Night Drive","skin":"night","bars":24,"playAt":10}.',
  record:
    'Vinyl disc. color is the center label. For spinning use motion rotate and repeat 1–20 (integer complete turns over layer duration, default 2). To spin faster increase repeat, to stop use motion none. speed affects surrounding accents only. Example: {"color":"#ff7967","motion":"rotate","repeat":4}.',
  face: 'Animated face or one Unicode emoji. Use expression for built-in animated eyes and mouth, or emoji for a literal single emoji. Never send both. Setting expression replaces a previous literal emoji. color changes the drawn face, speed 0.25–3 changes expression animation. Use motion float/swing/pulse for movement. Example: {"expression":"wink","motion":"float"}.',
  chat: "Messenger. dialogue is one Name: message per line, up to two speakers. Keep inline emoji in dialogue. statusLanguage en/ru/pl controls status. typing and emojiMotion are booleans. For edits keep all unrelated messages and speakers unchanged.",
};
const shared = layerSchema
  .pick({
    x: true,
    y: true,
    width: true,
    height: true,
    angle: true,
    color: true,
    opacity: true,
    motion: true,
    repeat: true,
    dx: true,
    dy: true,
    speed: true,
    accent: true,
    accentColor: true,
    intensity: true,
    rhythm: true,
    entrance: true,
    exit: true,
    fadeIn: true,
    fadeOut: true,
    start: true,
    end: true,
  })
  .partial();
const specific = {
  player: layerSchema
    .pick({ text: true, skin: true, bars: true, playAt: true })
    .partial(),
  record: z.object({}),
  face: layerSchema.pick({ emoji: true, expression: true }),
  chat: layerSchema.pick({
    dialogue: true,
    statusLanguage: true,
    typing: true,
    emojiMotion: true,
    theme: true,
    flip: true,
    incoming: true,
  }),
};
// Keep forced multi-layer calls small enough for Gemini's constrained decoder.
// The server still applies the full per-layer validation in edit_object.
export function newLayerSchema(kinds: ComponentKind[]) {
  const fields = Object.assign(
    {},
    ...kinds.map((kind) => specific[kind].shape),
  );
  return z.strictObject({
    sceneId: z.string(),
    operation: z.enum(["add"]),
    kind: z.enum([...kinds, "text", "rect", "circle", "icon", "line"]),
    changes: z.strictObject({
      ...shared.shape,
      ...fields,
      text: z.string().optional(),
      size: z.number().optional(),
      radius: z.number().optional(),
    }),
  });
}
export function componentChanges(kind: ComponentKind) {
  return z.strictObject({ ...shared.shape, ...specific[kind].shape });
}
export function componentSchema(kind: ComponentKind, target?: ComponentEdit) {
  const changes = componentChanges(kind);
  if (target)
    return z.strictObject({
      sceneId: z.enum([target.sceneId]),
      objectId: z.enum([target.objectId]),
      operation: z.enum(["update"]),
      changes,
    });
  return z.strictObject({
    sceneId: z.string(),
    operation: z.enum(["add"]),
    kind: z.enum([kind]),
    changes:
      kind === "player"
        ? changes.extend({ text: z.string().trim().min(1) })
        : changes,
  });
}

const patterns = {
  player:
    /пле[йе]?р|проигрывател|\b(?:(?:retro|audio|music|media)[ -]?)?player\b|winamp/i,
  record:
    /пластинк|винил|\bvinyl\b|\b(?:spinning|music|vinyl|rotating) record\b|\brecord (?:disc|disk|label)\b/i,
  face: /смайл|эмодз|эмодж|\b(?:smileys?|emojis?|emoticons?|smiley face|animated face)\b/i,
  chat: /переписк|диалог|мессенджер|(?:^|[^а-яё])чат(?:а|е|ом|ы)?(?![а-яё])|\b(chat|conversation|messenger|dialogue|dialog|text messages)\b/i,
};
export function mentionedComponents(brief: string) {
  const kinds = componentKinds.filter((k) => patterns[k].test(brief));
  return kinds.filter(
    (k) =>
      k !== "face" ||
      !kinds.includes("chat") ||
      /отдельн|separate/i.test(brief),
  );
}
export function compositionRequest(brief: string) {
  return /сцен|(?:^|[^а-яё])фон(?:а|е|ом|ы)?(?![а-яё])|заголов|переход|затемнен|печатал|надпис|ключев|смен[аяу] смайл|менял|по очереди|(?:два|несколько|три|\d+)\s+(?:смайл|пластин|плеер|эмодз)|в конце|добавь текст|effect_|\b(scenes?|background|transition|keyframes?|alternating|sequence|intro|outro|add text|at the end|(?:multiple|several|two|three|\d+) (?:emojis|faces|players|records))\b/i.test(
    brief,
  );
}
export function componentTarget(
  brief: string,
  scenes: Map<string, Layer[]>,
  focus?: Focus,
): ComponentEdit | undefined {
  if (
    compositionRequest(brief) ||
    /удал|убери|скрой|дублируй|замени на|создай|добавь (?:ещё |еще )?(?:плеер|ретро|винил|пластинк|слой|объект|фигур|круг|переписк)|\b(remove|delete|hide|create|duplicate|add (?:a |an |another )?(?:retro|layer|object|record|vinyl|player|conversation|circle))\b/i.test(
      brief,
    )
  )
    return;
  const kinds = mentionedComponents(brief);
  if (kinds.length > 1) return;
  const all = [...scenes].flatMap(([sceneId, layers]) =>
    layers.map((layer) => ({ sceneId, objectId: layer.id, layer })),
  );
  const candidates = all.filter(({ sceneId, objectId, layer }) =>
    focus
      ? focus.sceneId === sceneId && focus.objectId === objectId
      : kinds.length === 1
        ? kinds[0] === layer.kind
        : !kinds.length && all.length === 1,
  );
  if (candidates.length !== 1) return;
  const target = candidates[0];
  const kind = componentKinds.find((k) => k === target.layer.kind);
  if (!kind) return;
  if (
    kinds.length &&
    kinds[0] !== kind &&
    !(kind === "chat" && kinds[0] === "face")
  )
    return;
  if (
    kind !== "chat" &&
    /добавь (?:ещё )?(?:смайл|эмодз|эмодж)|add (?:an? )?(?:emoji|smiley)/i.test(
      brief,
    )
  )
    return;
  if (
    !focus &&
    !kinds.length &&
    !/цвет|увелич|уменьш|сделай|измени|поменяй|вращ|ускор|замедл|размер|перемест|назван|двига|анимац|move|change|make it|resize|spin|color|rename|set |faster|slower/i.test(
      brief,
    )
  )
    return;
  return { ...target, kind };
}

// Only accept fields exposed by this component. The MCP server still enforces
// geometry, layer ownership, locks, and the complete project schema.
export function componentProblem(
  kind: ComponentKind,
  changes: unknown,
  target?: ComponentEdit,
) {
  const parsed = componentChanges(kind).safeParse(changes);
  if (!parsed.success)
    return parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join(", ");
  const patch = parsed.data;
  if (!target && patch.opacity === 0) return "Set a visible opacity.";
  if (
    !target &&
    kind === "player" &&
    (!("text" in patch) || !String(patch.text ?? "").trim())
  )
    return "Provide a track name in text.";
  if (
    target &&
    Object.entries(patch).every(([key, value]) =>
      isDeepStrictEqual(target.layer[key as keyof Layer], value),
    ) &&
    !(kind === "face" && target.layer.emoji && "expression" in patch)
  )
    return "No change. Edit the requested fields of the current layer.";
}
