import type { z } from "zod";
import { defaultValidation, type Validation } from "../i18n/validation.ts";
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
  translate: Validation = defaultValidation,
) {
  const used = new Set(planMaterials(plan));
  const ids = new Set<string>();
  if (plan.scenes.length < 1 || plan.scenes.length > 10)
    return translate("scenes");
  for (const scene of plan.scenes) {
    if (scene.id && ids.has(scene.id)) return translate("unique");
    if (scene.id) ids.add(scene.id);
    if (scene.materialId === null) {
      if (materialIds.length) return translate("graphics");
      if (
        !scene.id ||
        !scene.graphic ||
        (scene.graphic.template !== "blank" && !scene.graphic.title.trim())
      )
        return translate("title");
      const issue = layerIssue(scene.graphic.layers ?? [], translate);
      if (issue) return issue;
    } else if (scene.graphic) return translate("source");
  }
  if (
    used.size !== materialIds.length ||
    materialIds.some((id) => !used.has(id))
  )
    return translate("both");
  const duration = planDuration(plan);
  if (plan.audio && duration > projectVideo.fps * maxBeatSeconds)
    return translate("duration");
  if (
    !Number.isSafeInteger(duration) ||
    (generated && duration !== projectVideo.durationInFrames)
  )
    return translate("total");
  for (const [index, scene] of plan.scenes.entries()) {
    if (
      !Number.isSafeInteger(scene.durationInFrames) ||
      scene.durationInFrames < 1
    )
      return translate("sceneLength", { number: index + 1 });
    for (const action of scene.actions) {
      const issue = actionIssue(
        action,
        scene.durationInFrames,
        index,
        translate,
      );
      if (issue) return issue;
    }
  }
  return null;
}

export function actionIssue(
  action: Action,
  durationInFrames: number,
  index = 0,
  translate: Validation = defaultValidation,
) {
  if (!action.enabled) return null;
  if (
    action.endFrame <= action.startFrame ||
    action.endFrame > durationInFrames
  )
    return translate("effectTime", { number: index + 1 });
  const { area, kind, text, count, path } = action;
  if (kind === "move_cursor") {
    if (!path || path.length < 2 || action.endFrame - action.startFrame < 2)
      return translate("path", { number: index + 1 });
    if (path.every(({ x, y }) => x === path[0].x && y === path[0].y))
      return translate("different", { number: index + 1 });
    return null;
  }
  if (
    area &&
    (area.width <= 0 ||
      area.height <= 0 ||
      area.x + area.width > 1 + Number.EPSILON ||
      area.y + area.height > 1 + Number.EPSILON)
  )
    return translate("target", { number: index + 1 });
  if (
    (kind !== "fade_in" && kind !== "zoom" && !area) ||
    (kind === "type_text" && !text) ||
    (kind === "reveal" && count === null)
  )
    return translate("effect", { number: index + 1 });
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
