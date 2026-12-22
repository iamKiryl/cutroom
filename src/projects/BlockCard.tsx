import { Player, type PlayerRef } from "@remotion/player";
import { useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { displayLayer } from "../i18n/catalog";
import { LayerStack } from "../video/LayerStack";
import type { Layer } from "../video/layers";
import { projectVideo } from "../video/project-plan";

export function BlockCard({
  layer,
  insert,
}: {
  layer: Layer;
  insert: () => void;
}) {
  const { i18n } = useTranslation();
  const ref = useRef<PlayerRef>(null);
  const inputProps = useMemo(() => {
    const width =
      layer.kind === "player" ? 84 : layer.kind === "chat" ? 64 : 44;
    const height = layer.kind === "player" ? 80 : 84;
    return {
      duration: 100,
      urls: {},
      layers: [
        {
          ...layer,
          x: (100 - width) / 2,
          y: (100 - height) / 2,
          width,
          height,
          start: 0,
          end: 100,
        },
      ],
    };
  }, [layer]);
  const play = () => {
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches)
      ref.current?.play();
  };
  const stop = () => ref.current?.pause();
  return (
    <button
      type="button"
      className="block-card"
      onClick={insert}
      onMouseEnter={play}
      onMouseLeave={stop}
      onFocus={play}
      onBlur={stop}
    >
      <span aria-hidden="true" className="block-preview">
        <Player
          ref={ref}
          component={LayerStack}
          inputProps={inputProps}
          compositionWidth={1080}
          compositionHeight={560}
          durationInFrames={100}
          fps={projectVideo.fps}
          initialFrame={58}
          loop
          initiallyMuted
          controls={false}
          style={{ width: "100%" }}
        />
      </span>
      <span>{displayLayer(layer, i18n.language)}</span>
    </button>
  );
}
