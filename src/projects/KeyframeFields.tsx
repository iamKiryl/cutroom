import {
  frameOf,
  keyLimit,
  putKey,
  removeKey,
  sample,
} from "../video/keyframes";
import { type Layer, layerSchema } from "../video/layers";
import { projectVideo } from "../video/project-plan";

export function KeyframeFields({
  layer,
  frame,
  frames,
  at,
  seek,
  save,
}: {
  layer: Layer;
  frame: number;
  frames: number;
  at: number;
  seek: (n: number) => void;
  save: (layer: Layer) => void;
}) {
  const points = layer.keys ?? [];
  const exact = points.find((k) => k.at === at);
  const time = (n: number) => (n / projectVideo.fps).toFixed(2);
  const jump = (t: number) => seek(frameOf(layer, t, frames));
  const previous = points.filter((k) => k.at < at).at(-1),
    next = points.find((k) => k.at > at);
  return (
    <details className="key-editor">
      <summary>
        Ключевые кадры{points.length ? ` · ${points.length}` : ""}
      </summary>
      <div className="key-controls">
        <button
          type="button"
          aria-label="Предыдущий ключевой кадр"
          disabled={!previous}
          onClick={() => previous && jump(previous.at)}
        >
          ‹
        </button>
        <button
          type="button"
          disabled={!exact && points.length >= keyLimit}
          onClick={() =>
            save(
              exact
                ? removeKey(layer, at)
                : putKey(layer, at, sample(layer, at)),
            )
          }
        >
          {exact ? "◆ Удалить" : "◇ Добавить"} · {time(frame)} с
        </button>
        <button
          type="button"
          aria-label="Следующий ключевой кадр"
          disabled={!next}
          onClick={() => next && jump(next.at)}
        >
          ›
        </button>
      </div>
      {points.length > 0 && (
        <>
          <div className="key-strip">
            {points.map((k) => {
              const label = time(frameOf(layer, k.at, frames));
              return (
                <button
                  type="button"
                  key={k.at}
                  aria-pressed={k === exact}
                  aria-label={`Кадр ${label} с`}
                  onClick={() => jump(k.at)}
                >
                  {k.emoji ?? "◆"} {label}
                </button>
              );
            })}
          </div>
          {points.length > 1 && (
            <label>
              Между кадрами
              <select
                value={layer.keyCurve ?? "linear"}
                onChange={(e) =>
                  save({
                    ...layer,
                    keyCurve: layerSchema.shape.keyCurve.parse(
                      e.currentTarget.value,
                    ),
                  })
                }
              >
                <option value="linear">Равномерно</option>
                <option value="smooth">Плавно</option>
              </select>
            </label>
          )}
        </>
      )}
      <small>
        {points.length >= keyLimit
          ? "Лимит 32 кадра. Чтобы добавить новый, удалите один из отмеченных."
          : points.length
            ? "Перемотайте и измените объект. Положение, размер, цвет, угол, прозрачность и эмоция запишутся автоматически."
            : "Добавьте первый кадр. Затем перемотайте и переместите объект или измените его свойства."}
      </small>
      {points.length > 1 && (
        <button
          type="button"
          onClick={() => save({ ...sample(layer, at), keys: undefined })}
        >
          Оставить только текущее состояние
        </button>
      )}
    </details>
  );
}
