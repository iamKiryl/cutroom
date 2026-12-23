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
  return (
    <details className="audio-fields">
      <summary>
        ♫ Аудио{audio ? ` · ${audio.bpm} BPM · ${audio.volume}%` : ""}
      </summary>
      <label>
        Дорожка
        <select
          value={audio?.style ?? ""}
          onChange={(e) => {
            const style = e.target.value;
            if (style === "drums" || style === "neon")
              change({ ...(audio ?? defaultBeat), style });
            else change(undefined);
          }}
        >
          <option value="">Без музыки</option>
          <option value="neon">Неон · бас и ударные</option>
          <option value="drums">Ударные</option>
        </select>
      </label>
      {audio && (
        <>
          {frames > maxBeatSeconds * projectVideo.fps && (
            <small role="alert">
              Сократите видео до 5 минут или отключите дорожку.
            </small>
          )}
          <label>
            Темп, BPM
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
            Громкость · {audio.volume}%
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
            Движение в такт
          </label>
          {audio.sync &&
            (selected && !selected.locked ? (
              <label>
                В такт · {selected.name}
                <select
                  aria-label="Движение слоя в такт"
                  value={selected.rhythm ?? "none"}
                  onChange={(e) =>
                    changeRhythm(layerSchema.shape.rhythm.parse(e.target.value))
                  }
                >
                  <option value="none">Нет</option>
                  <option value="bounce">Прыжки</option>
                  <option value="glow">Свечение</option>
                  <option value="shake">Дрожание</option>
                </select>
              </label>
            ) : (
              <small>
                Выберите слой и задайте прыжки, свечение или дрожание. Эти
                движения во всех сценах следуют общему темпу.
              </small>
            ))}
        </>
      )}
    </details>
  );
}
