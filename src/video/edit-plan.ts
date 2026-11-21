export type SceneId = "cover" | "playback" | "cta";
export type Scene = { readonly id: SceneId; readonly durationInFrames: number };

export const editPlan: readonly Scene[] = [
  { id: "cover", durationInFrames: 90 },
  { id: "playback", durationInFrames: 120 },
  { id: "cta", durationInFrames: 90 },
];

export function durationOf(plan: readonly Scene[]) {
  return plan.reduce((total, scene) => total + scene.durationInFrames, 0);
}

export const video = {
  width: 1080,
  height: 1920,
  fps: 30,
  durationInFrames: durationOf(editPlan),
};
