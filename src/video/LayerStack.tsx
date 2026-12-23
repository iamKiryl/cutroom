import { type PointerEvent, useRef, useState } from "react";
import { AbsoluteFill, Img, useCurrentFrame, useVideoConfig } from "remotion";
import { Face, RecordDisc, Surround } from "./AnimatedObjects";
import { Dialogue } from "./ChatBubbles";
import { keyAtFrame, putKey, sample } from "./keyframes";
import { axisLimits, keepInFrame, type Layer, layerPose } from "./layers";
import { typingFonts } from "./typing-style";

export type CanvasEditing = {
  sceneId?: string;
  selected?: string;
  select: (id?: string) => void;
  commit: (layers: Layer[]) => void;
  editText: () => void;
};
type Gesture = {
  x: number;
  y: number;
  width: number;
  height: number;
  resize: boolean;
  adjustX: number;
  adjustY: number;
  layer: Layer;
  initial: Layer[];
};
const bound = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, Math.round(n * 10) / 10));
function moved(g: Gesture, event: PointerEvent) {
  const dx = ((event.clientX - g.x) * 100) / g.width,
    dy = ((event.clientY - g.y) * 100) / g.height;
  const layer = g.layer;
  if (g.resize)
    return g.initial.map((l) =>
      l.id === layer.id
        ? keepInFrame({
            ...l,
            width: bound(l.width + dx, 1, 100),
            height: bound(l.height + dy, 1, 100),
          })
        : l,
    );
  const members = g.initial.filter(
    (l) =>
      !l.locked &&
      (l.id === layer.id || (layer.group && l.group === layer.group)),
  );
  const shift = (delta: number, key: "x" | "y", size: "width" | "height") => {
    const min = Math.min(...members.map((l) => l[key])),
      max = Math.max(...members.map((l) => l[key] + l[size]));
    const center = (min + max) / 2;
    return bound(
      Math.abs(center + delta - 50) < 0.8 ? 50 - center : delta,
      Math.max(...members.map((l) => axisLimits(l[size]).min - l[key])),
      Math.min(...members.map((l) => axisLimits(l[size]).max - l[key])),
    );
  };
  const x = shift(dx + g.adjustX, "x", "width"),
    y = shift(dy + g.adjustY, "y", "height");
  return g.initial.map((l) =>
    members.includes(l) ? keepInFrame({ ...l, x: l.x + x, y: l.y + y }) : l,
  );
}
function RetroPlayer({ layer, progress }: { layer: Layer; progress: number }) {
  const frame = useCurrentFrame();
  const dark = layer.skin === "night";
  const ink = dark ? "#e5e9f8" : "#141928";
  const beat = frame * (layer.speed ?? 1);
  const start = (layer.playAt ?? 20) / 100;
  const playing = progress >= start;
  const amount = Math.max(0, (progress - start) / Math.max(0.01, 1 - start));
  return (
    <div
      style={{
        containerType: "size",
        width: "100%",
        height: "100%",
        overflow: "hidden",
        background: dark
          ? "linear-gradient(150deg,#505463,#222332 55%,#11121c)"
          : layer.skin === "berry"
            ? "linear-gradient(150deg,#f6d5ff,#c199da 55%,#86649d)"
            : "linear-gradient(150deg,#d9dce6,#858c9e 50%,#474c61)",
        padding: "3%",
        boxSizing: "border-box",
        borderRadius: "4%",
        boxShadow: "inset 0 0 0 3px #ffffff88",
        color: layer.color,
      }}
    >
      <div
        style={{
          display: "grid",
          height: "100%",
          gridTemplateRows: "14% 54% 5% 21%",
          gap: "2%",
          fontFamily: "monospace",
          fontSize: "min(5cqw,10cqh)",
        }}
      >
        <strong
          style={{
            color: dark ? ink : "#222839",
            letterSpacing: ".15em",
            fontSize: ".7em",
          }}
        >
          CUTROOM • STEREO
        </strong>
        <div
          style={{
            background: "#101b22",
            padding: "2% 4%",
            overflow: "hidden",
            display: "grid",
            gridTemplateRows: "45% 55%",
          }}
        >
          <div
            style={{
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {layer.text}
          </div>
          <div style={{ display: "flex", gap: "1%", alignItems: "end" }}>
            {Array.from({ length: layer.bars ?? 24 }, (_, i) => (
              <span
                key={String(i + 1)}
                style={{
                  flex: 1,
                  height: playing
                    ? `${18 + 76 * Math.abs(Math.sin(beat * 0.14 + i * 0.74) * Math.cos(i * 0.19 + beat * 0.035))}%`
                    : "7%",
                  background: "currentColor",
                }}
              />
            ))}
          </div>
        </div>
        <div style={{ background: "#242939" }}>
          <div
            style={{
              width: `${amount * 100}%`,
              height: "100%",
              background: "currentColor",
            }}
          />
        </div>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            color: ink,
            alignItems: "center",
            fontWeight: 700,
          }}
        >
          <span>◀◀　{playing ? "Ⅱ" : "▶"}　■　▶▶</span>
          <span>{playing ? "PLAY" : "READY"}</span>
        </div>
      </div>
    </div>
  );
}

export function LayerStack({
  beatTime,
  layers,
  urls,
  editing,
  duration,
}: {
  layers: Layer[];
  urls: Record<string, string>;
  editing?: CanvasEditing;
  beatTime?: number;
  duration: number;
}) {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const gesture = useRef<Gesture | null>(null);
  const [ratios, setRatios] = useState<Record<string, number>>({});
  const [draft, setDraft] = useState<Layer[]>();
  const time = (frame * 100) / Math.max(1, duration - 1);
  const unit = Math.min(width, height);
  const sampled = layers.map((l) =>
    l.keys ? sample(l, keyAtFrame(l, frame, duration)) : l,
  );
  function cancel() {
    gesture.current = null;
    setDraft(undefined);
  }
  return (
    <AbsoluteFill
      style={{ overflow: "hidden", pointerEvents: editing ? "auto" : "none" }}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) editing?.select();
      }}
    >
      {draft?.map(
        (l) =>
          l.id === editing?.selected && (
            <AbsoluteFill key={l.id} style={{ pointerEvents: "none" }}>
              {Math.abs(l.x + l.width / 2 - 50) < 0.1 && (
                <div
                  style={{
                    position: "absolute",
                    left: "50%",
                    height: "100%",
                    width: 3,
                    background: "#bcafff",
                  }}
                />
              )}
              {Math.abs(l.y + l.height / 2 - 50) < 0.1 && (
                <div
                  style={{
                    position: "absolute",
                    top: "50%",
                    width: "100%",
                    height: 3,
                    background: "#bcafff",
                  }}
                />
              )}
            </AbsoluteFill>
          ),
      )}
      {(draft ?? sampled).map((l) => {
        const pose = layerPose(
          l,
          time,
          width / height,
          l.assetId ? ratios[l.assetId] : undefined,
          beatTime,
        );
        if (!pose.visible) return null;
        const filter =
          [
            pose.blur > 0 ? `blur(${pose.blur * unit * 0.018}px)` : "",
            pose.glow > 0
              ? `drop-shadow(0 0 ${pose.glow * unit * 0.022}px ${l.accentColor ?? l.color})`
              : "",
          ]
            .filter(Boolean)
            .join(" ") || undefined;
        const chosen = editing?.selected === l.id;
        const interactive = !!editing && !l.locked;
        const shape =
          l.kind === "rect" || l.kind === "circle" || l.kind === "line";
        const Element = interactive ? "button" : "div";
        const diameter = Math.min(width * l.width, height * l.height) / 100;
        return (
          <Element
            type={interactive ? "button" : undefined}
            tabIndex={interactive ? 0 : undefined}
            aria-label={interactive ? l.name : undefined}
            onKeyDown={(event) => {
              if (interactive && (event.key === "Enter" || event.key === " ")) {
                event.preventDefault();
                event.stopPropagation();
                editing.select(l.id);
              }
            }}
            key={l.id}
            data-layer={l.id}
            data-kind={l.kind}
            style={{
              padding: 0,
              border: 0,
              background: "transparent",
              borderRadius: 0,
              position: "absolute",
              left: `${pose.x}%`,
              top: `${pose.y}%`,
              width: `${l.width}%`,
              height: `${l.height}%`,
              rotate: `${pose.angle}deg`,
              scale: pose.scale,
              cursor: interactive ? "move" : undefined,
              touchAction: "none",
              userSelect: "none",
              pointerEvents: interactive ? "auto" : "none",
              outline: chosen ? "5px solid #b6adff" : undefined,
              outlineOffset: 4,
            }}
            onPointerDown={(e) => {
              if (!interactive || e.button !== 0 || !e.isPrimary) return;
              const rect =
                e.currentTarget.parentElement?.getBoundingClientRect();
              if (!rect) return;
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              gesture.current = {
                x: e.clientX,
                y: e.clientY,
                width: rect.width,
                height: rect.height,
                resize:
                  e.target instanceof HTMLElement &&
                  e.target.hasAttribute("data-resize"),
                adjustX: pose.adjustX,
                adjustY: pose.adjustY,
                initial: sampled,
                layer: l,
              };
              editing.select(l.id);
            }}
            onPointerMove={(e) => {
              if (
                gesture.current &&
                e.currentTarget.hasPointerCapture(e.pointerId)
              )
                setDraft(moved(gesture.current, e));
            }}
            onPointerUp={(e) => {
              const g = gesture.current;
              if (!g) return;
              if (Math.hypot(e.clientX - g.x, e.clientY - g.y) > 2)
                editing?.commit(
                  moved(g, e).map((next, i) => {
                    const source = layers[i];
                    if (next === g.initial[i]) return source;
                    if (!source.keys) return next;
                    return putKey(
                      source,
                      keyAtFrame(source, frame, duration),
                      next,
                    );
                  }),
                );
              cancel();
            }}
            onPointerCancel={cancel}
            onLostPointerCapture={cancel}
            onDoubleClick={() => {
              if (l.kind === "chat" || l.kind === "text" || l.kind === "player")
                editing?.editText();
            }}
          >
            <AbsoluteFill
              style={{ opacity: pose.opacity, filter, pointerEvents: "none" }}
            >
              <div
                style={{
                  position: "absolute",
                  width: (width * pose.contentWidth) / 100,
                  height: (height * pose.contentHeight) / 100,
                  left: "50%",
                  top: "50%",
                  translate: "-50% -50%",
                }}
              >
                <Surround layer={l} />
              </div>
            </AbsoluteFill>
            <AbsoluteFill
              style={{
                opacity: pose.opacity,
                filter,
                color: l.color,
                justifyContent: "center",
                alignItems: "center",
                overflow: "hidden",
                pointerEvents: "none",
              }}
            >
              {shape ? (
                <div
                  style={{
                    width: l.kind === "circle" ? diameter : "100%",
                    height: l.kind === "circle" ? diameter : "100%",
                    background: l.color,
                    borderRadius: l.kind === "circle" ? "50%" : `${l.radius}%`,
                  }}
                />
              ) : l.kind === "image" ? (
                l.assetId &&
                urls[l.assetId] && (
                  <Img
                    src={urls[l.assetId]}
                    onLoad={({ currentTarget }) => {
                      const ratio =
                        currentTarget.naturalWidth /
                        currentTarget.naturalHeight;
                      const id = l.assetId;
                      if (id && ratio > 0 && Number.isFinite(ratio))
                        setRatios((prev) =>
                          prev[id] === ratio ? prev : { ...prev, [id]: ratio },
                        );
                    }}
                    style={{
                      width: "100%",
                      height: "100%",
                      objectFit: l.fit ?? "contain",
                    }}
                  />
                )
              ) : l.kind === "face" || l.kind === "record" ? (
                <div
                  style={{ width: diameter, height: diameter, flexShrink: 0 }}
                >
                  {l.kind === "face" ? (
                    l.emoji ? (
                      <div
                        style={{
                          fontFamily:
                            '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif',
                          fontSize: diameter * 0.83,
                          lineHeight: 1,
                          width: "100%",
                          height: "100%",
                          display: "grid",
                          placeItems: "center",
                        }}
                      >
                        {l.emoji}
                      </div>
                    ) : (
                      <Face layer={l} />
                    )
                  ) : (
                    <RecordDisc color={l.color} />
                  )}
                </div>
              ) : l.kind === "chat" ? (
                <Dialogue layer={l} progress={pose.progress} />
              ) : l.kind === "player" ? (
                <RetroPlayer layer={l} progress={pose.progress} />
              ) : (
                <div
                  style={{
                    width: "100%",
                    textAlign: "center",
                    fontFamily: typingFonts[l.font ?? "sans"],
                    fontSize: (unit * l.size) / 100,
                    whiteSpace: "pre-wrap",
                    overflowWrap: "anywhere",
                    lineHeight: 1.12,
                  }}
                >
                  {pose.text}
                </div>
              )}
            </AbsoluteFill>
            {chosen && interactive && (
              <span
                data-resize=""
                style={{
                  position: "absolute",
                  width: unit * 0.052,
                  height: unit * 0.052,
                  right: -unit * 0.026,
                  bottom: -unit * 0.026,
                  borderRadius: "50%",
                  background: "white",
                  border: "4px solid #8174ff",
                  cursor: "nwse-resize",
                }}
              />
            )}
          </Element>
        );
      })}
    </AbsoluteFill>
  );
}
