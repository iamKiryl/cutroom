import { Player, type PlayerRef } from "@remotion/player";
import { type Ref, useEffect, useMemo, useState } from "react";
import {
  AbsoluteFill,
  Img,
  Series,
  useCurrentFrame,
  useDelayRender,
} from "remotion";
import type { Material } from "../projects/types";
import {
  type Action,
  type Area,
  type CursorPoint,
  type EditablePlan,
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
};

function ImageScene({
  scene,
  url,
  target,
}: {
  scene: Scene;
  url: string;
  target?: Target;
}) {
  const frame = useCurrentFrame();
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
  const scale = size
    ? Math.min(
        projectVideo.width / size.width,
        projectVideo.height / size.height,
      )
    : 1;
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
  const imageHeight = size ? size.height * scale : projectVideo.height;
  const imageWidth = size ? size.width * scale : projectVideo.width;
  return (
    <AbsoluteFill
      data-material={scene.materialId}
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
        {size &&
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
        {size && target?.mode === "area" && (
          <TargetPicker action={target.action} apply={target.apply} />
        )}
        {size && target?.mode === "path" && (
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

export function ProjectComposition({ plan, urls, target }: Props) {
  const { delayRender, continueRender, cancelRender } = useDelayRender();
  const families = [
    ...new Set(
      plan.scenes.flatMap((scene) =>
        scene.actions.flatMap((action) =>
          action.enabled && action.typingStyle
            ? [typingFonts[action.typingStyle.font ?? "sans"]]
            : [],
        ),
      ),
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
  return (
    <Series>
      {plan.scenes.map((scene, index) => {
        const firstFrame = start;
        start += scene.durationInFrames;
        return (
          <Series.Sequence
            key={firstFrame}
            durationInFrames={scene.durationInFrames}
          >
            <ImageScene
              scene={scene}
              url={urls[scene.materialId]}
              target={target?.scene === index ? target : undefined}
            />
          </Series.Sequence>
        );
      })}
    </Series>
  );
}

export default function ProjectPlayer({
  player,
  plan,
  materials,
  target,
}: {
  player: Ref<PlayerRef>;
  plan: EditablePlan;
  materials: Material[];
  target?: Target;
}) {
  const urls = useMemo(
    () => Object.fromEntries(materials.map(({ id, url }) => [id, url])),
    [materials],
  );
  return (
    <div className="preview">
      <Player
        ref={player}
        component={ProjectComposition}
        inputProps={{ plan, urls, target }}
        compositionWidth={projectVideo.width}
        compositionHeight={projectVideo.height}
        durationInFrames={planDuration(plan)}
        fps={projectVideo.fps}
        controls={!target}
        clickToPlay={!target}
        spaceKeyToPlayOrPause={!target}
        style={{ width: "min(100%, 320px)" }}
      />
    </div>
  );
}
