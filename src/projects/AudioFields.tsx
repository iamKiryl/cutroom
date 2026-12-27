import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { displayLayer } from "../i18n/catalog";
import { type BeatTrack, defaultBeat, maxBeatSeconds } from "../video/beat";
import { type Layer, layerSchema } from "../video/layers";
import { projectVideo } from "../video/project-plan";
import { uploadAudio } from "./audio-upload";
import type { AudioAsset } from "./types";

export function AudioFields({
  audio,
  assets,
  projectId,
  refreshAssets,
  change,
  selected,
  changeRhythm,
  frames,
}: {
  audio?: BeatTrack;
  assets: AudioAsset[];
  projectId: string;
  refreshAssets: () => Promise<void>;
  change: (audio?: BeatTrack) => void;
  selected?: Layer;
  changeRhythm: (rhythm: Layer["rhythm"]) => void;
  frames: number;
}) {
  const { t, i18n } = useTranslation("audio");
  const [uploading, setUploading] = useState(false);
  const [failed, setFailed] = useState(false);
  const latest = useRef({ audio, change });
  latest.current = { audio, change };
  function selectAsset(asset: AudioAsset) {
    const { audio, change } = latest.current;
    change({
      style: "upload",
      assetId: asset.id,
      durationFrames: asset.durationFrames,
      startFrame: 0,
      firstBeatFrame: 0,
      bpm: audio?.bpm ?? defaultBeat.bpm,
      volume: audio?.volume ?? defaultBeat.volume,
      sync: audio?.sync ?? true,
    });
  }
  async function upload(file: File) {
    setUploading(true);
    setFailed(false);
    try {
      const asset = await uploadAudio(projectId, file);
      await refreshAssets();
      selectAsset(asset);
    } catch {
      setFailed(true);
    } finally {
      setUploading(false);
    }
  }
  return (
    <details className="audio-fields">
      <summary>
        ♫ {t("audio")}
        {audio ? ` · ${audio.bpm} BPM · ${audio.volume}%` : ""}
      </summary>
      <label>
        {t("track")}
        <select
          value={
            audio?.style === "upload" ? audio.assetId : (audio?.style ?? "")
          }
          disabled={uploading}
          onChange={(e) => {
            const style = e.target.value;
            if (style === "drums" || style === "neon")
              change({
                style,
                bpm: audio?.bpm ?? defaultBeat.bpm,
                volume: audio?.volume ?? defaultBeat.volume,
                sync: audio?.sync ?? true,
              });
            else {
              const asset = assets.find((a) => a.id === style);
              if (asset) selectAsset(asset);
              else change(undefined);
            }
          }}
        >
          <option value="">{t("none")}</option>
          <option value="neon">{t("neon")}</option>
          <option value="drums">{t("drums")}</option>
          {assets.map((asset) => (
            <option key={asset.id} value={asset.id}>
              {asset.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        {uploading ? t("uploading") : t("upload")}
        <input
          type="file"
          accept="audio/mpeg,audio/wav,.mp3,.wav"
          disabled={uploading}
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (file) void upload(file);
          }}
        />
      </label>
      <small>{t("fileHelp")}</small>
      {failed && <small role="alert">{t("invalid")}</small>}
      {audio && (
        <>
          {frames > maxBeatSeconds * projectVideo.fps && (
            <small role="alert">{t("limit")}</small>
          )}
          {audio.style === "upload" &&
            (["startFrame", "firstBeatFrame"] as const).map((field) => (
              <label key={field}>
                {t(field === "startFrame" ? "start" : "firstBeat")}
                <input
                  type="number"
                  min="0"
                  max={(audio.durationFrames - 1) / 30}
                  step="0.01"
                  key={`${audio.assetId}:${audio[field]}`}
                  defaultValue={Number((audio[field] / 30).toFixed(2))}
                  onBlur={(e) => {
                    const frame = Math.round(e.target.valueAsNumber * 30);
                    if (
                      Number.isFinite(frame) &&
                      frame >= 0 &&
                      frame < audio.durationFrames
                    )
                      change({ ...audio, [field]: frame });
                    else
                      e.target.value = String(
                        Number((audio[field] / 30).toFixed(2)),
                      );
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                />
              </label>
            ))}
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
