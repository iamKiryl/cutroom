import { useTranslation } from "react-i18next";
import { displayLayer } from "../i18n/catalog";
import { type BeatTrack, defaultBeat, maxBeatSeconds } from "../video/beat";
import { type Layer, layerSchema } from "../video/layers";
import { projectVideo } from "../video/project-plan";

export function AudioFields({
  audio,
  change,
  selected,
  changeRhythm,
  frames,
}: {
  audio?: BeatTrack;
  change: (audio?: BeatTrack) => void;
  selected?: Layer;
  changeRhythm: (rhythm: Layer["rhythm"]) => void;
  frames: number;
}) {
  const { t, i18n } = useTranslation("audio");
  return (
    <details className="audio-fields">
      <summary>
        ♫ {t("audio")}
        {audio ? ` · ${audio.bpm} BPM · ${audio.volume}%` : ""}
      </summary>
      <label>
        {t("track")}
        <select
          value={audio?.style ?? ""}
          onChange={(e) => {
            const style = e.target.value;
            if (style === "drums" || style === "neon")
              change({ ...(audio ?? defaultBeat), style });
            else change(undefined);
          }}
        >
          <option value="">{t("none")}</option>
          <option value="neon">{t("neon")}</option>
          <option value="drums">{t("drums")}</option>
        </select>
      </label>
      {audio && (
        <>
          {frames > maxBeatSeconds * projectVideo.fps && (
            <small role="alert">{t("limit")}</small>
          )}
          <label>
            {t("tempo")}
            <input
              type="number"
              key={audio.bpm}
              min={60}
              max={200}
              defaultValue={audio.bpm}
              onBlur={(e) => {
                const value = Math.round(e.target.valueAsNumber);
                if (value >= 60 && value <= 200 && value !== audio.bpm)
                  change({ ...audio, bpm: value });
                else e.target.value = String(audio.bpm);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
            />
          </label>
          <label>
            {t("volume")} · {audio.volume}%
            <input
              type="range"
              min={0}
              max={100}
              value={audio.volume}
              onChange={(e) =>
                change({ ...audio, volume: e.target.valueAsNumber })
              }
            />
          </label>
          <label className="beat-toggle">
            <input
              type="checkbox"
              checked={audio.sync}
              onChange={(e) => change({ ...audio, sync: e.target.checked })}
            />
            {t("sync")}
          </label>
          {audio.sync &&
            (selected && !selected.locked ? (
              <label>
                {t("layer", { name: displayLayer(selected, i18n.language) })}
                <select
                  aria-label={t("motion")}
                  value={selected.rhythm ?? "none"}
                  onChange={(e) =>
                    changeRhythm(layerSchema.shape.rhythm.parse(e.target.value))
                  }
                >
                  <option value="none">{t("off")}</option>
                  <option value="bounce">{t("bounce")}</option>
                  <option value="glow">{t("glow")}</option>
                  <option value="shake">{t("shake")}</option>
                </select>
              </label>
            ) : (
              <small>{t("help")}</small>
            ))}
        </>
      )}
    </details>
  );
}
