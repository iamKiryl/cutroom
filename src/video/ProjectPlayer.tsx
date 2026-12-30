import { Player, type PlayerRef } from "@remotion/player";
import { type Ref, useEffect, useMemo, useState } from "react";
import {
  AbsoluteFill,
  Html5Audio,
  Img,
  interpolate,
  Series,
  useCurrentFrame,
  useDelayRender,
  useVideoConfig,
} from "remotion";
import type { Material } from "../projects/types";
import {
  audibleFrames,
  beatOrigin,
  beatPhase,
  beatWav,
  maxBeatSeconds,
} from "./beat";
import { type CanvasEditing, LayerStack } from "./LayerStack";
import {
  type Action,
  type Area,
  type CursorPoint,
  type EditablePlan,
  frameDimensions,
  planDuration,
  projectVideo,
  type Scene,
  sceneActions,
} from "./project-plan";
import {
  FadeOverlay,
  isActive,
  PathPicker,
  progress,
  SceneEffect,
  TargetPicker,
} from "./SceneEffects";
import { fieldColor, imageSampler, typingFonts } from "./typing-style";

export type Target = { scene: number } & (
  | { mode: "sample"; apply: (color: string) => void }
  | { mode: "area"; action: Action; apply: (area: Area) => void }
  | {
      mode: "path";
      points: CursorPoint[];
      color: string;
      add: (point: CursorPoint) => void;
      move: (index: number, point: CursorPoint) => void;
    }
);
type Props = {
  plan: EditablePlan;
  urls: Record<string, string>;
  target?: Target;
  canvas?: CanvasEditing;
};

function ImageScene({
  offset,
  bpm,
  beatStart = 0,
  beatEnd = Infinity,
  scene,
  url,
  urls,
  canvas,
  target,
}: {
  scene: Scene;
  offset: number;
  bpm?: number;
  beatStart?: number;
  beatEnd?: number;
  url?: string;
  urls: Record<string, string>;
  target?: Target;
  canvas?: CanvasEditing;
}) {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const graphic = scene.graphic;
  const [size, setSize] = useState<{ width: number; height: number }>();
  const [source, setSource] = useState<HTMLImageElement>();
  const needsSampler =
    target?.mode === "sample" || scene.actions.some((a) => a.typingStyle);
  const sample = useMemo(
    () => (source && needsSampler ? imageSampler(source) : undefined),
    [source, needsSampler],
  );
  const colors = useMemo(
    () =>
      scene.actions.map((a) =>
        sample && a.typingStyle && a.area
          ? fieldColor(a.area, sample)
          : undefined,
      ),
    [sample, scene.actions],
  );
  const scale = size ? Math.min(width / size.width, height / size.height) : 1;
  const zoom = scene.actions.reduce<Action | undefined>((latest, action) => {
    if (action.kind !== "zoom" || !action.enabled || action.startFrame > frame)
      return latest;
    return !latest || action.startFrame >= latest.startFrame ? action : latest;
  }, undefined);
  const scaleUp = zoom ? 1 + 0.25 * progress(zoom, frame) : 1;
  const area = zoom?.area;
  const origin = area
    ? `${(area.x + area.width / 2) * 100}% ${(area.y + area.height / 2) * 100}%`
    : "center";
  const fade = scene.actions.find(
    (action) => action.kind === "fade_in" && isActive(action, frame),
  );
  const imageHeight = size ? size.height * scale : height;
  const imageWidth = size ? size.width * scale : width;
  return (
    <AbsoluteFill
      data-material={scene.materialId ?? undefined}
      style={{
        background: "#121916",
        justifyContent: "center",
        alignItems: "center",
      }}
    >
      <div
        style={{
          position: "relative",
          width: size ? size.width * scale : "100%",
          height: imageHeight,
          transform: target ? undefined : `scale(${scaleUp})`,
          transformOrigin: origin,
        }}
      >
        {graphic ? (
          <>
            <GraphicContent graphic={graphic} />
            <LayerStack
              beatTime={
                bpm
                  ? offset + frame < beatEnd
                    ? beatPhase(
                        offset + frame,
                        bpm,
                        projectVideo.fps,
                        beatStart,
                      )
                    : 1
                  : undefined
              }
              layers={graphic.layers ?? []}
              duration={scene.durationInFrames}
              urls={urls}
              editing={target ? undefined : canvas}
            />
          </>
        ) : (
          url && (
            <Img
              src={url}
              onLoad={(event) => {
                setSource(event.currentTarget);
                setSize({
                  width: event.currentTarget.naturalWidth,
                  height: event.currentTarget.naturalHeight,
                });
              }}
              style={{
                width: "100%",
                height: "100%",
                objectFit: "contain",
                display: "block",
              }}
            />
          )
        )}
        {(size || graphic) &&
          !target &&
          sceneActions(scene).map(({ effect, key }, index) => (
            <SceneEffect
              key={key}
              action={effect}
              sampled={colors[index]}
              actions={scene.actions}
              frame={frame}
              imageHeight={imageHeight}
              imageWidth={imageWidth}
            />
          ))}
        {size && sample && target?.mode === "sample" && (
          <button
            type="button"
            aria-label="Выбрать пиксель исходного изображения"
            style={{
              position: "absolute",
              inset: 0,
              background: "transparent",
              border: 0,
              cursor: "crosshair",
            }}
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              target.apply(
                sample(
                  (event.clientX - rect.left) / rect.width,
                  (event.clientY - rect.top) / rect.height,
                ),
              );
            }}
          />
        )}
        {(size || graphic) && target?.mode === "area" && (
          <TargetPicker action={target.action} apply={target.apply} />
        )}
        {(size || graphic) && target?.mode === "path" && (
          <PathPicker
            points={target.points}
            add={target.add}
            color={target.color}
            move={target.move}
            width={imageWidth}
            height={imageHeight}
          />
        )}
      </div>
      {fade && !target && <FadeOverlay action={fade} frame={frame} />}
    </AbsoluteFill>
  );
}

function GraphicContent({
  graphic,
}: {
  graphic: NonNullable<Scene["graphic"]>;
}) {
  const frame = useCurrentFrame();
  const { width, height, durationInFrames } = useVideoConfig();
  const unit = Math.min(width, height);
  const enter =
    durationInFrames < 3
      ? 1
      : interpolate(frame, [0, Math.min(12, durationInFrames - 1)], [0, 1], {
          extrapolateRight: "clamp",
        });
  const foreground =
    contrast("#ffffff", graphic.background) >=
    contrast("#10161c", graphic.background)
      ? "#ffffff"
      : "#10161c";
  return (
    <AbsoluteFill
      style={{
        background: graphic.background,
        color: foreground,
        padding: unit * 0.095,
        justifyContent:
          graphic.placement === "start"
            ? "flex-start"
            : graphic.placement === "end"
              ? "flex-end"
              : "center",
        fontFamily: "system-ui, sans-serif",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          transform: `translateY(${(1 - enter) * unit * 0.025}px)`,
          opacity: 0.88 + enter * 0.12,
        }}
      >
        {graphic.template !== "title" && graphic.template !== "blank" && (
          <div
            style={{
              width: unit * 0.11,
              height: unit * 0.012,
              marginBottom: unit * 0.035,
              background: "currentColor",
            }}
          />
        )}
        <div
          style={{
            fontSize:
              unit *
              Math.min(
                graphic.template === "title" ? 0.12 : 0.095,
                0.5 / Math.sqrt(Math.max(graphic.title.length, 1)),
              ),
            overflowWrap: "anywhere",
            lineHeight: 1.12,
            fontWeight: 800,
            whiteSpace: "normal",
          }}
        >
          {graphic.title}
        </div>
        {graphic.subtitle && (
          <div
            style={{
              marginTop: unit * 0.035,
              fontSize: unit * 0.039,
              lineHeight: 1.22,
              overflowWrap: "anywhere",
              whiteSpace: "normal",
            }}
          >
            {graphic.subtitle}
          </div>
        )}
        {graphic.template === "cta" && (
          <div
            style={{
              width: "42%",
              height: unit * 0.005,
              marginTop: unit * 0.04,
              background: "currentColor",
            }}
          />
        )}
      </div>
    </AbsoluteFill>
  );
}

function contrast(first: string, second: string) {
  function luminance(hex: string) {
    const channels = [1, 3, 5].map((index) => {
      const value = Number.parseInt(hex.slice(index, index + 2), 16) / 255;
      return value <= 0.04045
        ? value / 12.92
        : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  }
  const a = luminance(first),
    b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

export function ProjectComposition({ plan, urls, target, canvas }: Props) {
  const { delayRender, continueRender, cancelRender } = useDelayRender();
  const families = [
    ...new Set(
      plan.scenes.flatMap((scene) => [
        ...(scene.graphic?.layers ?? [])
          .filter((layer) => layer.kind === "text" || layer.kind === "icon")
          .map((layer) => typingFonts[layer.font ?? "sans"]),
        ...scene.actions.flatMap((action) =>
          action.enabled && action.typingStyle
            ? [typingFonts[action.typingStyle.font ?? "sans"]]
            : [],
        ),
      ]),
    ),
  ]
    .sort()
    .join(",");
  useEffect(() => {
    if (!families) return;
    const handle = delayRender("Шрифты печати");
    let active = true;
    Promise.all(
      families
        .split(",")
        .map((family) => document.fonts.load(`400 16px "${family}"`, "AaЯя")),
    )
      .then(() => {
        if (active) {
          active = false;
          continueRender(handle);
        }
      })
      .catch((error) => {
        if (active) cancelRender(error);
      });
    return () => {
      if (active) {
        active = false;
        continueRender(handle);
      }
    };
  }, [families, delayRender, continueRender, cancelRender]);
  let start = 0;
  const audio = plan.audio;
  const audioUrl = audio?.style === "upload" ? urls[audio.assetId] : urls.beat;
  return (
    <>
      {audio && audio.volume > 0 && audioUrl && (
        <Html5Audio
          src={audioUrl}
          trimBefore={audio.style === "upload" ? audio.startFrame : 0}
          volume={audio.volume / 100}
        />
      )}
      <Series>
        {plan.scenes.map((scene, index) => {
          const firstFrame = start;
          start += scene.durationInFrames;
          return (
            <Series.Sequence
              key={scene.id ?? firstFrame}
              durationInFrames={scene.durationInFrames}
            >
              <ImageScene
                offset={firstFrame}
                bpm={audio?.sync ? audio.bpm : undefined}
                beatStart={audio ? beatOrigin(audio) : 0}
                beatEnd={
                  audio ? audibleFrames(audio, planDuration(plan)) : Infinity
                }
                urls={urls}
                canvas={canvas?.sceneId === scene.id ? canvas : undefined}
                scene={scene}
                url={
                  scene.materialId === null ? undefined : urls[scene.materialId]
                }
                target={target?.scene === index ? target : undefined}
              />
            </Series.Sequence>
          );
        })}
      </Series>
    </>
  );
}

export default function ProjectPlayer({
  player,
  editing = false,
  canvas,
  plan,
  materials,
  audioAssets = [],
  target,
}: {
  editing?: boolean;
  player: Ref<PlayerRef>;
  plan: EditablePlan;
  materials: Material[];
  audioAssets?: { id: string; url: string }[];
  target?: Target;
  canvas?: CanvasEditing;
}) {
  const { width, height } = frameDimensions[plan.format ?? "9:16"];
  const [beat, setBeat] = useState<string>();
  const frames = planDuration(plan);
  const style = plan.audio?.style;
  const bpm = plan.audio?.bpm;
  useEffect(() => {
    if (
      !style ||
      style === "upload" ||
      !bpm ||
      frames < 1 ||
      frames > maxBeatSeconds * projectVideo.fps
    ) {
      setBeat(undefined);
      return;
    }
    const url = URL.createObjectURL(
      new Blob([beatWav(style, bpm, frames, projectVideo.fps)], {
        type: "audio/wav",
      }),
    );
    setBeat(url);
    return () => URL.revokeObjectURL(url);
  }, [style, bpm, frames]);
  const urls = useMemo(
    () => ({
      ...Object.fromEntries(
        [...materials, ...audioAssets].map(({ id, url }) => [id, url]),
      ),
      beat: beat ?? "",
    }),
    [materials, audioAssets, beat],
  );
  return (
    <div className="preview">
      <Player
        ref={player}
        component={ProjectComposition}
        inputProps={{ plan, urls, target, canvas }}
        compositionWidth={frameDimensions[plan.format ?? "9:16"].width}
        compositionHeight={frameDimensions[plan.format ?? "9:16"].height}
        durationInFrames={Math.max(1, planDuration(plan))}
        fps={projectVideo.fps}
        controls={!target && !editing}
        clickToPlay={!target && !editing}
        spaceKeyToPlayOrPause={!target}
        style={{
          width: `min(100%, calc(var(--preview-height, 68dvh) * ${width / height}))`,
        }}
      />
    </div>
  );
}
