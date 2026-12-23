import { useLayoutEffect, useMemo, useRef } from "react";
import { useCurrentFrame, useVideoConfig } from "remotion";
import { en, ru } from "../i18n/content";
import { parseDialogue } from "./dialogue";
import type { Layer } from "./layers";

function ink(color: string) {
  const n = Number.parseInt(color.slice(1), 16);
  return (n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114 > 155000
    ? "#151824"
    : "#fff";
}
const unit = (t: number) => Math.min(1, Math.max(0, t));
const ease = (t: number) => 1 - (1 - unit(t)) ** 3;
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
function EmojiText({ text, phase }: { text: string; phase: number }) {
  const segments = useMemo(() => Array.from(segmenter.segment(text)), [text]);
  return Array.from(segments, ({ segment, index }) =>
    /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(segment) ? (
      <span
        key={index}
        style={{
          display: "inline-block",
          rotate: `${Math.sin(phase) * 8}deg`,
          scale: 1 + Math.sin(phase) * 0.07,
        }}
      >
        {segment}
      </span>
    ) : (
      segment
    ),
  );
}
export function Dialogue({
  layer,
  progress,
}: {
  layer: Layer;
  progress: number;
}) {
  const { width, height, fps } = useVideoConfig(),
    frame = useCurrentFrame();
  const { messages, total } = useMemo(
    () => parseDialogue(layer.dialogue ?? ""),
    [layer.dialogue],
  );
  const time = progress * total;
  const light = layer.theme === "light",
    glass = layer.theme === "glass";
  const size = Math.min(
    (width * layer.width) / 100 / 18,
    (height * layer.height) / 100 / 12,
  );
  const phase = (frame / fps) * 6;
  const viewport = useRef<HTMLDivElement>(null),
    list = useRef<HTMLDivElement>(null);
  const active = Math.max(
    0,
    messages.filter((m) => m.start <= time).length - 1,
  );
  const current = messages[active];
  const local = current ? (time - current.start) / current.weight : 0;
  const typing = layer.typing !== false && active > 0;
  const waiting = typing && local < 0.23;
  const reveal = active === 0 ? 1 : ease((local - (typing ? 0.23 : 0)) / 0.19);
  // Offset from absolute scene time, so seeking and offline rendering agree.
  useLayoutEffect(() => {
    const box = viewport.current,
      stack = list.current;
    if (!box || !stack) return;
    const bottom = (i: number) => {
      const el = stack.children[i] as HTMLElement | undefined;
      return el ? el.offsetTop + el.offsetHeight : 0;
    };
    const room = box.clientHeight;
    const prev = Math.max(0, bottom(active - 1) - room);
    const next = Math.max(0, bottom(active) - room);
    const dots = typing
      ? Math.min(next, Math.max(prev, bottom(active - 1) + size * 2.35 - room))
      : prev;
    // Reveal the beginning of a tall message before scrolling through its lines.
    const top = stack.children[active] as HTMLElement | undefined;
    const firstLine = Math.min(next, top?.offsetTop ?? next);
    const read = ease((local - (typing ? 0.42 : 0.2)) / (typing ? 0.52 : 0.74));
    const offset =
      prev +
      (dots - prev) * ease(local / 0.14) +
      (firstLine - dots) * reveal +
      (next - firstLine) * read;
    stack.style.transform = `translateY(-${offset}px)`;
  });
  const right = (side: boolean) => side !== !!layer.flip;
  const title =
    messages.find((m) => !right(m.right))?.author ?? messages[0]?.author;
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        boxSizing: "border-box",
        padding: ".7em",
        borderRadius: "1.05em",
        fontSize: size,
        fontFamily: "Roboto, sans-serif",
        lineHeight: 1.26,
        textAlign: "left",
        fontWeight: 400,
        background: glass ? "transparent" : light ? "#eff2f8" : "#151b29",
        color: light ? "#1a2030" : "#f5f7ff",
      }}
    >
      {!glass && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: ".55em",
            paddingBottom: ".6em",
          }}
        >
          <span
            style={{
              display: "grid",
              placeItems: "center",
              width: "2em",
              height: "2em",
              flexShrink: 0,
              borderRadius: "50%",
              background: layer.color,
              color: ink(layer.color),
            }}
          >
            {Array.from(title ?? "")[0]}
          </span>
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontWeight: 600,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {title}
            </div>
            <div style={{ fontSize: ".7em", opacity: 0.68 }}>
              {waiting && current && !right(current.right)
                ? (layer.statusLanguage === "en" ? en : ru).typing
                : (layer.statusLanguage === "en" ? en : ru).online}
            </div>
          </div>
        </div>
      )}
      <div ref={viewport} style={{ overflow: "hidden", flex: 1, minHeight: 0 }}>
        <div
          ref={list}
          style={{
            position: "relative",
            display: "flex",
            flexDirection: "column",
            gap: ".36em",
          }}
        >
          {messages.slice(0, active + 1).map((m, i) => {
            const mine = right(m.right);
            const color = mine
              ? layer.color
              : (layer.incoming ?? (light ? "#ffffff" : "#30394d"));
            const show = i === active ? reveal : 1;
            return (
              <div
                key={m.start}
                style={{
                  alignSelf: mine ? "flex-end" : "flex-start",
                  maxWidth: "84%",
                  padding: ".36em .64em",
                  boxSizing: "border-box",
                  borderRadius: mine
                    ? ".88em .88em .2em .88em"
                    : ".88em .88em .88em .2em",
                  background: color,
                  color: ink(color),
                  whiteSpace: "pre-wrap",
                  overflowWrap: "anywhere",
                  transformOrigin: mine ? "bottom right" : "bottom left",
                  scale: waiting && i === active ? 1 : 0.86 + 0.14 * show,
                  opacity: waiting && i === active ? 1 : show,
                }}
              >
                {waiting && i === active ? (
                  <span
                    style={{
                      display: "flex",
                      alignItems: "center",
                      height: "1.26em",
                      gap: ".14em",
                    }}
                  >
                    {[0, 1, 2].map((n) => (
                      <span
                        key={n}
                        style={{
                          width: ".22em",
                          height: ".22em",
                          borderRadius: "50%",
                          background: "currentColor",
                          opacity: 0.6 + 0.4 * Math.sin(phase * 2 - n),
                        }}
                      />
                    ))}
                  </span>
                ) : layer.emojiMotion === false ? (
                  m.body
                ) : (
                  <EmojiText text={m.body} phase={phase + i} />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
