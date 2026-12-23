import {
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
  useRef,
} from "react";
import { useTranslation } from "react-i18next";
import type { DragMode } from "./timeline-edit";

export function TimelineBlock({
  label,
  kind,
  style,
  selected,
  enabled = true,
  disabled,
  children,
  select,
  drag,
}: {
  label: string;
  kind: "scene" | "effect";
  style: CSSProperties;
  selected: boolean;
  enabled?: boolean;
  disabled: boolean;
  children: ReactNode;
  select: () => void;
  drag: (
    mode: DragMode,
    delta: number,
    width: number,
    done: boolean,
    cancelled: boolean,
  ) => void;
}) {
  const { t } = useTranslation("timeline");
  const pointer = useRef<{
    origin: number;
    width: number;
    mode: DragMode;
    moved: boolean;
  }>(null);
  const ignoreClick = useRef(false);
  function start(event: PointerEvent<HTMLButtonElement>, mode: DragMode) {
    if (event.button !== 0 || pointer.current) return;
    const track = event.currentTarget.closest(
      ".timeline-track, .timeline-effects",
    );
    if (!track) return;
    ignoreClick.current = false;
    pointer.current = {
      origin: event.clientX,
      width: track.getBoundingClientRect().width,
      mode,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    drag(mode, 0, pointer.current.width, false, false);
  }
  function move(event: PointerEvent<HTMLButtonElement>) {
    const current = pointer.current;
    if (!current) return;
    const delta = event.clientX - current.origin;
    if (Math.abs(delta) >= 3) current.moved = true;
    if (current.moved) drag(current.mode, delta, current.width, false, false);
  }
  function end(event: PointerEvent<HTMLButtonElement>, cancelled: boolean) {
    const current = pointer.current;
    if (!current) return;
    pointer.current = null;
    ignoreClick.current = current.moved || cancelled;
    drag(
      current.mode,
      current.moved ? event.clientX - current.origin : 0,
      current.width,
      true,
      cancelled,
    );
  }
  const handlers = {
    onPointerMove: move,
    onPointerUp: (event: PointerEvent<HTMLButtonElement>) => end(event, false),
    onLostPointerCapture: (event: PointerEvent<HTMLButtonElement>) =>
      end(event, true),
  };
  return (
    <div
      className={`timeline-block ${kind}-block${enabled ? "" : " effect-off"}`}
      style={style}
      data-selected={selected}
    >
      <button
        type="button"
        disabled={disabled}
        className={`timeline-item ${kind}-item`}
        aria-label={label}
        title={label}
        aria-pressed={selected}
        onPointerDown={(event) => start(event, "move")}
        {...handlers}
        onClick={() => {
          if (!ignoreClick.current) select();
          ignoreClick.current = false;
        }}
      >
        {children}
      </button>
      <button
        type="button"
        disabled={disabled}
        className="timeline-handle start-handle"
        aria-label={t("start", { label })}
        tabIndex={-1}
        onPointerDown={(event) => start(event, "start")}
        {...handlers}
      />
      <button
        type="button"
        disabled={disabled}
        className="timeline-handle end-handle"
        aria-label={t("end", { label })}
        tabIndex={-1}
        onPointerDown={(event) => start(event, "end")}
        {...handlers}
      />
    </div>
  );
}
