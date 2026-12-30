import type { EditablePlan, Scene } from "../video/project-plan.ts";

export type TimelineSelection = { scene: number; effect: number | null };
export type DragMode = "move" | "start" | "end";

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));
export const sceneOffset = (plan: EditablePlan, index: number) =>
  plan.scenes
    .slice(0, index)
    .reduce((offset, scene) => offset + scene.durationInFrames, 0);

export function sceneAtFrame(plan: EditablePlan, frame: number) {
  if (frame < 0) return -1;
  let end = 0;
  return plan.scenes.findIndex((scene) => {
    end += scene.durationInFrames;
    return frame < end;
  });
}

function snapFrame(frame: number, targets: number[], radius: number) {
  let best = frame;
  let distance = radius + 1;
  for (const target of targets) {
    const candidate = Math.abs(target - frame);
    if (candidate <= radius && candidate < distance) {
      best = target;
      distance = candidate;
    }
  }
  return best;
}

export function changeTimeline(
  plan: EditablePlan,
  selection: TimelineSelection,
  mode: DragMode,
  delta: number,
  playhead: number,
  snapRadius: number,
) {
  const scene = plan.scenes[selection.scene];
  const offset = sceneOffset(plan, selection.scene);
  if (!delta) return { plan, selection };
  if (selection.effect === null && mode === "move") {
    const center = offset + scene.durationInFrames / 2 + delta;
    let destination = 0;
    let position = 0;
    for (const [index, other] of plan.scenes.entries()) {
      if (
        index !== selection.scene &&
        center >= position + other.durationInFrames / 2
      )
        destination++;
      position += other.durationInFrames;
    }
    if (destination === selection.scene) return { plan, selection };
    const scenes = [...plan.scenes];
    scenes.splice(selection.scene, 1);
    scenes.splice(destination, 0, scene);
    return {
      plan: { ...plan, scenes },
      selection: { scene: destination, effect: null },
    };
  }

  const snapped = (frame: number) =>
    snapFrame(
      frame,
      [0, scene.durationInFrames, playhead - offset],
      snapRadius,
    );
  let edited: Scene;
  if (selection.effect === null) {
    const active = scene.actions.filter((action) => action.enabled);
    if (mode === "start") {
      const start = Math.min(
        snapped(delta),
        scene.durationInFrames - 1,
        ...active.map((action) => action.startFrame),
      );
      if (!start) return { plan, selection };
      edited = {
        ...scene,
        durationInFrames: scene.durationInFrames - start,
        actions: scene.actions.map((action) => ({
          ...action,
          startFrame: Math.max(0, action.startFrame - start),
          endFrame: Math.max(1, action.endFrame - start),
        })),
      };
    } else {
      const end = Math.max(
        1,
        snapped(scene.durationInFrames + delta),
        ...active.map((action) => action.endFrame),
      );
      if (end === scene.durationInFrames) return { plan, selection };
      edited = { ...scene, durationInFrames: end };
    }
  } else {
    const action = scene.actions[selection.effect];
    const minimum =
      action.kind === "move_cursor" && scene.durationInFrames >= 2 ? 2 : 1;
    let start = Math.min(action.startFrame, scene.durationInFrames - minimum);
    let end = clamp(action.endFrame, start + minimum, scene.durationInFrames);
    if (mode === "move") {
      const duration = end - start;
      start = clamp(
        snapped(start + delta),
        0,
        scene.durationInFrames - duration,
      );
      end = start + duration;
    } else if (mode === "start") {
      start = clamp(snapped(start + delta), 0, end - minimum);
    } else {
      end = clamp(
        snapped(end + delta),
        start + minimum,
        scene.durationInFrames,
      );
    }
    if (start === action.startFrame && end === action.endFrame)
      return { plan, selection };
    edited = {
      ...scene,
      actions: scene.actions.map((item, index) =>
        index === selection.effect
          ? { ...item, startFrame: start, endFrame: end }
          : item,
      ),
    };
  }
  return {
    plan: {
      ...plan,
      scenes: plan.scenes.map((item, index) =>
        index === selection.scene ? edited : item,
      ),
    },
    selection,
  };
}
