import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { positionTour } from "./tour-position";

const targets = [
  ["Blocks", ".insert-grid .block-card"],
  ["Locate", ".locate-layer:not(:disabled)"],
  ["Canvas", ".editor-preview .preview > div"],
  ["Layers", ".layer-list"],
  ["Properties", '[data-tab="properties"]'],
  ["Keys", ".key-editor > summary"],
  ["Time", ".timeline-toolbar"],
  ["Scenes", ".scenes-track"],
  ["Track", ".layer-track .timeline-block"],
  ["Mode", ".mode-switch"],
  ["Save", ".save-strip button.primary"],
] as const;
type Step = { key: (typeof targets)[number][0]; element: HTMLElement };

export function EditorTour({ close }: { close: () => void }) {
  const { t } = useTranslation("common");
  const dialog = useRef<HTMLDialogElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [index, setIndex] = useState(0);
  const step = steps[index];
  useLayoutEffect(() => {
    const modal = dialog.current;
    const editor = modal?.closest(".studio");
    if (!modal || !editor) return;
    const items: Step[] = [];
    for (const [key, selector] of targets) {
      const element = editor.querySelector<HTMLElement>(selector);
      if (!element?.getClientRects().length) continue;
      if (
        key === "Properties" &&
        items.some((s) => s.key === "Layers" || s.key === "Blocks")
      )
        continue;
      if (
        key === "Canvas" &&
        items.some((s) => s.key === "Locate" || s.key === "Blocks")
      )
        continue;
      items.push({ key, element });
    }
    setSteps(items);
    const offsets = Array.from(
      editor.querySelectorAll<HTMLElement>(
        ".inspector-scroll,.timeline-dock,.timeline-tracks,.timeline-scroll,.studio-tabs",
      ),
      (el) => ({ el, top: el.scrollTop, left: el.scrollLeft }),
    );
    modal.showModal();
    return () => {
      modal.close();
      for (const { el, top, left } of offsets)
        el.scrollTo({ top, left, behavior: "instant" });
    };
  }, []);
  useLayoutEffect(() => {
    const modal = dialog.current;
    const tooltip = card.current;
    const highlight = ring.current;
    if (!step || !modal || !tooltip || !highlight) return;
    const target = step.element;
    function layout() {
      if (!modal || !tooltip || !highlight) return;
      target.scrollIntoView({
        block: "nearest",
        inline: "nearest",
        behavior: "instant",
      });
      const viewport = modal.getBoundingClientRect();
      const rect = target.getBoundingClientRect();
      let left = rect.left,
        top = rect.top,
        right = rect.right,
        bottom = rect.bottom;
      for (let el = target.parentElement; el; el = el.parentElement) {
        if (getComputedStyle(el).overflow === "visible") continue;
        const bounds = el.getBoundingClientRect();
        left = Math.max(left, bounds.left);
        top = Math.max(top, bounds.top);
        right = Math.min(right, bounds.right);
        bottom = Math.min(bottom, bounds.bottom);
      }
      const box = {
        left,
        top,
        width: Math.max(0, right - left),
        height: Math.max(0, bottom - top),
      };
      Object.assign(highlight.style, {
        left: `${left}px`,
        top: `${top}px`,
        width: `${box.width}px`,
        height: `${box.height}px`,
      });
      const pos = positionTour(box, viewport, {
        width: tooltip.offsetWidth,
        height: tooltip.scrollHeight + 2,
      });
      Object.assign(tooltip.style, {
        left: `${pos.left}px`,
        top: `${pos.top}px`,
        maxHeight: `${pos.maxHeight}px`,
      });
    }
    tooltip.scrollTop = 0;
    layout();
    const observer = new ResizeObserver(layout);
    observer.observe(modal);
    observer.observe(target);
    observer.observe(tooltip);
    return () => observer.disconnect();
  }, [step]);
  const last = index === steps.length - 1;
  function move(delta: number) {
    setIndex((n) => Math.max(0, Math.min(steps.length - 1, n + delta)));
  }
  return (
    <dialog
      className="editor-tour"
      ref={dialog}
      aria-label={t("help")}
      onCancel={close}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          move(e.key === "ArrowLeft" ? -1 : 1);
        }
      }}
    >
      <div className="tour-highlight" ref={ring} />
      <div className="tour-card" ref={card}>
        <div className="layer-heading">
          <span>
            {t("help")} · {index + 1} / {steps.length}
          </span>
          <button type="button" aria-label={t("closeHelp")} onClick={close}>
            ✕
          </button>
        </div>
        {step && (
          <div aria-live="polite" aria-atomic="true">
            <h2>{t(`tour${step.key}`)}</h2>
            <p>{t(`tip${step.key}`)}</p>
          </div>
        )}
        <div className="layer-heading">
          <button type="button" disabled={!index} onClick={() => move(-1)}>
            ‹ {t("tourBack")}
          </button>
          <button
            className="primary"
            type="button"
            onClick={() => (last ? close() : move(1))}
          >
            {t(last ? "tourDone" : "tourNext")} {last ? "" : "›"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
