import type { Action, CursorPoint } from "./project-plan.ts";

export function cursorLeadIn(actions: readonly Action[], clickFrame: number) {
  for (let index = actions.length - 1; index >= 0; index--) {
    const action = actions[index];
    if (
      action.kind === "move_cursor" &&
      action.enabled &&
      action.endFrame === clickFrame &&
      action.path &&
      action.path.length >= 2
    ) {
      return {
        position: action.path[action.path.length - 1],
        color: action.cursorColor,
      };
    }
  }
  return undefined;
}

export function cursorPosition(
  points: readonly CursorPoint[],
  progress: number,
  aspectRatio: number,
): CursorPoint | undefined {
  const first = points[0];
  if (!first) return undefined;
  const segments = points.slice(1).map((end, index) => {
    const start = points[index];
    return {
      start,
      end,
      length: Math.hypot((end.x - start.x) * aspectRatio, end.y - start.y),
    };
  });
  let remaining =
    Math.max(0, Math.min(1, progress)) *
    segments.reduce((sum, segment) => sum + segment.length, 0);
  for (const { start, end, length } of segments) {
    if (!length) continue;
    if (remaining <= length) {
      const fraction = remaining / length;
      return {
        x: start.x + (end.x - start.x) * fraction,
        y: start.y + (end.y - start.y) * fraction,
      };
    }
    remaining -= length;
  }
  return points.at(-1) ?? first;
}
