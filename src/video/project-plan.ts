import type { z } from "zod";
import { maxBeatSeconds } from "./beat.ts";
import { keepInFrame, layerIssue } from "./layers.ts";
import type { editablePlanSchema, videoPlanSchema } from "./project-schema.ts";

export const projectVideo = {
  width: 1080,
  height: 1920,
  fps: 30,
  durationInFrames: 300,
};
export type VideoPlan = z.infer<typeof videoPlanSchema>;
export type EditablePlan = z.infer<typeof editablePlanSchema>;
export type FrameFormat = NonNullable<EditablePlan["format"]>;
export const frameDimensions = {
  "9:16": { width: 1080, height: 1920 },
  "16:9": { width: 1920, height: 1080 },
  "1:1": { width: 1080, height: 1080 },
} satisfies Record<FrameFormat, { width: number; height: number }>;

export function planMaterials(plan: EditablePlan) {
  return [
    ...new Set(
      plan.scenes.flatMap(({ materialId }) =>
        materialId === null ? [] : [materialId],
      ),
    ),
  ];
}

export type Scene = EditablePlan["scenes"][number];
export type Action = Scene["actions"][number];
export type CursorPoint = NonNullable<Action["path"]>[number];
export type Area = NonNullable<Action["area"]>;
export type ProjectVideo = { id: string; plan: VideoPlan; revision: number };

export function editPlan(plan: VideoPlan): EditablePlan {
  return {
    ...(plan.audio ? { audio: plan.audio } : {}),
    ...(plan.format ? { format: plan.format } : {}),
    scenes: plan.scenes.map((scene, index) => {
      if ("actions" in scene) return scene;
      const { materialId, durationInFrames, zoom, highlight, fadeIn } = scene;
      const actions: Action[] = [];
      const full = {
        startFrame: 0,
        endFrame: durationInFrames,
        enabled: true,
        text: null,
        count: null,
      };
      if (highlight)
        actions.push({ ...full, kind: "outline", area: highlight });
      if (zoom) actions.push({ ...full, kind: "zoom", area: highlight });
      if (fadeIn && index > 0)
        actions.push({
          ...full,
          kind: "fade_in",
          area: null,
          endFrame: Math.min(12, durationInFrames),
        });
      return { materialId, durationInFrames, actions };
    }),
  };
}

// Old saved plans allowed the top-left corner at 100%. Repair the working
// copy only. Incoming edits still pass through strict planIssue validation.
export function openSavedPlan(plan: VideoPlan): EditablePlan {
  const draft = editPlan(plan);
  draft.scenes = draft.scenes.map((scene) => {
    const graphic = scene.graphic;
    if (!graphic?.layers) return scene;
    return {
      ...scene,
      graphic: { ...graphic, layers: graphic.layers.map(keepInFrame) },
    };
  });
  return draft;
}

export function planDuration(plan: VideoPlan) {
  return plan.scenes.reduce(
    (total, scene) => total + scene.durationInFrames,
    0,
  );
}

export function planIssue(
  plan: EditablePlan,
  materialIds: readonly string[],
  generated = false,
) {
  const used = new Set(planMaterials(plan));
  const ids = new Set<string>();
  if (plan.scenes.length < 1 || plan.scenes.length > 10)
    return "Добавьте от одной до десяти сцен.";
  for (const scene of plan.scenes) {
    if (scene.id && ids.has(scene.id))
      return "ID сцен должны быть уникальными.";
    if (scene.id) ids.add(scene.id);
    if (scene.materialId === null) {
      if (materialIds.length)
        return "Графические сцены доступны в ролике без материалов.";
      if (
        !scene.id ||
        !scene.graphic ||
        (scene.graphic.template !== "blank" && !scene.graphic.title.trim())
      )
        return "Укажите заголовок графической сцены.";
      const issue = layerIssue(scene.graphic.layers ?? []);
      if (issue) return issue;
    } else if (scene.graphic) return "У сцены может быть только один источник.";
  }
  if (
    used.size !== materialIds.length ||
    materialIds.some((id) => !used.has(id))
  )
    return "В плане должны использоваться оба выбранных изображения.";
  const duration = planDuration(plan);
  if (plan.audio && duration > projectVideo.fps * maxBeatSeconds)
    return "Аудиодорожка доступна для роликов до 5 минут.";
  if (
    !Number.isSafeInteger(duration) ||
    (generated && duration !== projectVideo.durationInFrames)
  )
    return "Неверная общая длительность ролика.";
  for (const [index, scene] of plan.scenes.entries()) {
    if (
      !Number.isSafeInteger(scene.durationInFrames) ||
      scene.durationInFrames < 1
    )
      return `Укажите длительность сцены ${index + 1}.`;
    for (const action of scene.actions) {
      const issue = actionIssue(action, scene.durationInFrames, index);
      if (issue) return issue;
    }
  }
  return null;
}

export function actionIssue(
  action: Action,
  durationInFrames: number,
  index = 0,
) {
  if (!action.enabled) return null;
  if (
    action.endFrame <= action.startFrame ||
    action.endFrame > durationInFrames
  )
    return `Поправьте время эффекта в сцене ${index + 1} или отключите его.`;
  const { area, kind, text, count, path } = action;
  if (kind === "move_cursor") {
    if (!path || path.length < 2 || action.endFrame - action.startFrame < 2)
      return `Укажите минимум две точки и два кадра для маршрута в сцене ${index + 1}.`;
    if (path.every(({ x, y }) => x === path[0].x && y === path[0].y))
      return `Укажите разные точки маршрута в сцене ${index + 1}.`;
    return null;
  }
  if (
    area &&
    (area.width <= 0 ||
      area.height <= 0 ||
      area.x + area.width > 1 + Number.EPSILON ||
      area.y + area.height > 1 + Number.EPSILON)
  )
    return `Цель эффекта выходит за границы кадра в сцене ${index + 1}.`;
  if (
    (kind !== "fade_in" && kind !== "zoom" && !area) ||
    (kind === "type_text" && !text) ||
    (kind === "reveal" && count === null)
  )
    return `Не заполнены параметры эффекта в сцене ${index + 1}.`;
  return null;
}

export function sceneActions(scene: Scene) {
  const occurrences = new Map<Action["kind"], number>();
  return scene.actions.map((effect) => {
    const occurrence = (occurrences.get(effect.kind) ?? 0) + 1;
    occurrences.set(effect.kind, occurrence);
    return { effect, key: `${effect.kind}-${occurrence}` };
  });
}
