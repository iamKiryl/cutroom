import "@fontsource/noto-serif/cyrillic-400.css";
import "@fontsource/noto-serif/latin-400.css";
import "@fontsource/roboto-mono/cyrillic-400.css";
import "@fontsource/roboto-mono/latin-400.css";
import "@fontsource/roboto/cyrillic-400.css";
import "@fontsource/roboto/latin-400.css";
import type { CSSProperties, PointerEvent } from "react";
import { useRef, useState } from "react";
import { AbsoluteFill, interpolate } from "remotion";
import { cursorLeadIn, cursorPosition } from "./cursor-path";
import { cursorPointLimit, defaultCursorColor } from "./project-effects";
import type { Action, Area, CursorPoint } from "./project-plan";
import { textContrast, typingFonts } from "./typing-style";

export const isActive = (action: Action, frame: number) =>
  action.enabled && frame >= action.startFrame && frame < action.endFrame;

export function progress(action: Action, frame: number) {
  return interpolate(
    frame,
    [action.startFrame, Math.max(action.startFrame + 1, action.endFrame - 1)],
    [0, 1],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    },
  );
}

function areaStyle(area: Area): CSSProperties {
  return {
    position: "absolute",
    left: `${area.x * 100}%`,
    top: `${area.y * 100}%`,
    width: `${area.width * 100}%`,
    height: `${area.height * 100}%`,
  };
}

export function SceneEffect({
  action,
  actions,
  frame,
  imageHeight,
  imageWidth,
  sampled,
}: {
  action: Action;
  actions: readonly Action[];
  frame: number;
  imageHeight: number;
  imageWidth: number;
  sampled?: string;
}) {
  const { kind, area, startFrame, enabled } = action;
  if (!enabled || frame < startFrame || kind === "zoom" || kind === "fade_in")
    return null;
  const active = isActive(action, frame);
  if (!active && kind !== "type_text" && kind !== "reveal") return null;
  const amount = progress(action, frame);
  if (kind === "move_cursor") {
    const position = cursorPosition(
      action.path ?? [],
      amount,
      imageWidth / imageHeight,
    );
    if (!position) return null;
    return (
      <div
        data-effect={kind}
        style={{
          position: "absolute",
          left: `${position.x * 100}%`,
          top: `${position.y * 100}%`,
          filter: "drop-shadow(0 0 3px #16251c)",
          pointerEvents: "none",
        }}
      >
        <CursorArrow color={action.cursorColor} />
      </div>
    );
  }
  if (!area) return null;
  const style = areaStyle(area);

  if (kind === "outline") {
    return (
      <div
        data-effect={kind}
        style={{
          ...style,
          border: "8px solid #ff6842",
          borderRadius: 12,
          boxShadow: "0 0 0 5px #191c1b",
          pointerEvents: "none",
        }}
      />
    );
  }
  if (kind === "type_text") {
    const appearance = action.typingStyle;
    const background = appearance?.background ?? sampled ?? "#f8faf9";
    const contrastBase =
      background === "transparent" ? (sampled ?? "#f8faf9") : background;
    const letters = Array.from(action.text ?? "");
    const text = letters.slice(0, Math.floor(letters.length * amount)).join("");
    return (
      <div
        data-effect={kind}
        style={{
          ...style,
          overflow: "hidden",
          background,
          boxSizing: appearance ? "border-box" : undefined,
          color: appearance
            ? (appearance.foreground ?? textContrast(contrastBase))
            : "#202824",
          fontFamily: appearance
            ? typingFonts[appearance.font ?? "sans"]
            : undefined,
          fontWeight: appearance ? 400 : undefined,
          padding: "0.12em 0.20em",
          borderRadius: 6,
          fontSize:
            Math.max(12, imageHeight * area.height * 0.34) *
            ((appearance?.scale ?? 100) / 100),
          lineHeight: 1.15,
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
        }}
      >
        {text}
        {active && (
          <span style={{ opacity: frame % 24 < 16 ? 1 : 0 }} aria-hidden="true">
            ▏
          </span>
        )}
      </div>
    );
  }
  if (kind === "click") {
    const travel = Math.min(1, amount / 0.68);
    const x = area.x + area.width / 2;
    const y = area.y + area.height / 2;
    const leadIn = cursorLeadIn(actions, startFrame);
    const from = leadIn?.position ?? {
      x: Math.max(0, x - 0.1),
      y: Math.min(1, y + 0.12),
    };
    return (
      <div
        data-effect={kind}
        style={{
          position: "absolute",
          left: `${(from.x + (x - from.x) * travel) * 100}%`,
          top: `${(from.y + (y - from.y) * travel) * 100}%`,
          filter: "drop-shadow(0 0 3px #16251c)",
          pointerEvents: "none",
        }}
      >
        {amount >= 0.68 && (
          <div
            style={{
              position: "absolute",
              width: 64,
              height: 64,
              top: -32,
              left: -32,
              borderRadius: "50%",
              border: "7px solid #ff6842",
              transform: `scale(${0.65 + (amount - 0.68) * 2})`,
              opacity: 1 - (amount - 0.68),
            }}
          />
        )}
        <CursorArrow color={action.cursorColor ?? leadIn?.color} />
      </div>
    );
  }
  const count = action.count ?? 2;
  const revealed = amount * count;
  let row = 0;
  const bands = Array.from({ length: count }, () => {
    const top = (100 * row) / count;
    const strength = Math.min(1, Math.max(0, revealed - row));
    row++;
    return (
      <div
        key={top}
        style={{
          position: "absolute",
          top: `${top}%`,
          height: `${100 / count}%`,
          width: "100%",
          background: strength
            ? `rgba(25, 190, 100, ${0.24 + strength * 0.12})`
            : "rgba(13, 20, 17, 0.72)",
          borderBottom: strength ? "2px solid #31c76c" : undefined,
        }}
      />
    );
  });
  return (
    <div data-effect={kind} style={style}>
      {bands}
    </div>
  );
}

function CursorArrow({ color = defaultCursorColor }: { color?: string }) {
  return (
    <div
      style={{
        width: 40,
        height: 50,
        background: color,
        clipPath:
          "polygon(0 0, 96% 64%, 62% 67%, 75% 95%, 53% 100%, 42% 72%, 12% 89%)",
      }}
    />
  );
}

export function PathPicker({
  points,
  color,
  add,
  move,
  width,
  height,
}: {
  points: readonly CursorPoint[];
  color: string;
  add: (point: CursorPoint) => void;
  move: (index: number, point: CursorPoint) => void;
  width: number;
  height: number;
}) {
  const pointer = useRef<{ id: number; start: CursorPoint; index: number }>(
    null,
  );
  const [dragged, setDragged] = useState<{
    index: number;
    point: CursorPoint;
  }>();
  let markerNumber = 0;

  function draggedPoint(
    event: PointerEvent<HTMLButtonElement>,
    start: CursorPoint,
    original: CursorPoint,
  ): CursorPoint {
    const next = point(event);
    const clamp = (value: number) => Math.max(0, Math.min(1, value));
    return {
      x: clamp(original.x + next.x - start.x),
      y: clamp(original.y + next.y - start.y),
    };
  }

  const preview = dragged
    ? points.map((item, index) =>
        index === dragged.index ? dragged.point : item,
      )
    : points;
  return (
    <button
      type="button"
      className="target-picker"
      aria-label="Добавить или переместить точку маршрута на изображении"
      style={{ cursor: dragged ? "grabbing" : undefined }}
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => {
        if (event.button !== 0 || pointer.current) return;
        const start = point(event);
        const bounds = event.currentTarget.getBoundingClientRect();
        const nearest = points.reduce(
          (match, item, index) => {
            const distance = Math.hypot(
              (item.x - start.x) * bounds.width,
              (item.y - start.y) * bounds.height,
            );
            return distance <= match.distance ? { index, distance } : match;
          },
          { index: -1, distance: 12 },
        );
        pointer.current = { id: event.pointerId, start, index: nearest.index };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const current = pointer.current;
        if (!current || current.id !== event.pointerId || current.index < 0)
          return;
        setDragged({
          index: current.index,
          point: draggedPoint(event, current.start, points[current.index]),
        });
      }}
      onPointerUp={(event) => {
        const current = pointer.current;
        if (!current || current.id !== event.pointerId) return;
        pointer.current = null;
        setDragged(undefined);
        if (current.index >= 0) {
          const original = points[current.index];
          const next = draggedPoint(event, current.start, original);
          if (next.x !== original.x || next.y !== original.y)
            move(current.index, next);
        } else if (points.length < cursorPointLimit) {
          const end = point(event);
          const bounds = event.currentTarget.getBoundingClientRect();
          if (
            Math.hypot(
              (end.x - current.start.x) * bounds.width,
              (end.y - current.start.y) * bounds.height,
            ) <= 8
          )
            add(end);
        }
      }}
      onLostPointerCapture={(event) => {
        if (pointer.current?.id !== event.pointerId) return;
        pointer.current = null;
        setDragged(undefined);
      }}
    >
      {preview.map((item, index) => {
        const previous = preview[index - 1];
        const dx = previous ? (item.x - previous.x) * width : 0;
        const dy = previous ? (item.y - previous.y) * height : 0;
        return (
          <span
            className="path-marker-group"
            aria-hidden="true"
            key={++markerNumber}
          >
            {previous && (
              <span
                className="path-segment"
                style={{
                  left: `${previous.x * 100}%`,
                  top: `${previous.y * 100}%`,
                  width: Math.hypot(dx, dy),
                  transform: `rotate(${Math.atan2(dy, dx)}rad)`,
                  backgroundColor: color,
                }}
              />
            )}
            <span
              className="path-marker"
              style={{
                left: `${item.x * 100}%`,
                top: `${item.y * 100}%`,
                borderColor: color,
              }}
            >
              {markerNumber}
            </span>
          </span>
        );
      })}
    </button>
  );
}

function point(event: PointerEvent<HTMLButtonElement>) {
  const rect = event.currentTarget.getBoundingClientRect();
  const limit = (value: number) => Math.max(0, Math.min(1, value));
  return {
    x: limit((event.clientX - rect.left) / rect.width),
    y: limit((event.clientY - rect.top) / rect.height),
  };
}

export function TargetPicker({
  action,
  apply,
}: {
  action: Action;
  apply: (area: Area) => void;
}) {
  const start = useRef<{ x: number; y: number }>(null);
  return (
    <button
      type="button"
      className="target-picker"
      aria-label="Выберите цель эффекта на изображении"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        start.current = point(event);
      }}
      onPointerCancel={() => {
        start.current = null;
      }}
      onPointerUp={(event) => {
        const first = start.current;
        start.current = null;
        if (!first) return;
        const last = point(event);
        if (action.kind === "click") {
          apply({
            x: Math.min(0.98, Math.max(0, last.x - 0.01)),
            y: Math.min(0.98, Math.max(0, last.y - 0.01)),
            width: 0.02,
            height: 0.02,
          });
          return;
        }
        const width = Math.abs(last.x - first.x);
        const height = Math.abs(last.y - first.y);
        if (width > 0.008 && height > 0.008)
          apply({
            x: Math.min(first.x, last.x),
            y: Math.min(first.y, last.y),
            width,
            height,
          });
      }}
    />
  );
}

export function FadeOverlay({
  action,
  frame,
}: {
  action: Action;
  frame: number;
}) {
  return (
    <AbsoluteFill
      data-transition=""
      style={{
        background: "black",
        opacity: 0.85 * (1 - progress(action, frame)),
        pointerEvents: "none",
      }}
    />
  );
}
