import { useTranslation } from "react-i18next";
import { formatSeconds } from "../i18n/format.ts";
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
  const { t, i18n } = useTranslation("editor");
  const points = layer.keys ?? [];
  const exact = points.find((k) => k.at === at);
  const time = (n: number) =>
    formatSeconds(n / projectVideo.fps, i18n.language);
  const jump = (t: number) => seek(frameOf(layer, t, frames));
  const previous = points.filter((k) => k.at < at).at(-1),
    next = points.find((k) => k.at > at);
  return (
    <details className="key-editor">
      <summary>
        {t("keys")}
        {points.length ? ` · ${points.length}` : ""}
      </summary>
      <div className="key-controls">
        <button
          type="button"
          aria-label={t("prevKey")}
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
          {exact ? t("deleteKey") : t("addKey")} · {time(frame)} {t("seconds")}
        </button>
        <button
          type="button"
          aria-label={t("nextKey")}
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
                  aria-label={t("keyAt", { time: label })}
                  onClick={() => jump(k.at)}
                >
                  {k.emoji ?? "◆"} {label}
                </button>
              );
            })}
          </div>
          {points.length > 1 && (
            <label>
              {t("between")}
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
                <option value="linear">{t("linear")}</option>
                <option value="smooth">{t("smooth")}</option>
              </select>
            </label>
          )}
        </>
      )}
      <small>
        {points.length >= keyLimit
          ? t("limit")
          : points.length
            ? t("record")
            : t("first")}
      </small>
      {points.length > 1 && (
        <button
          type="button"
          onClick={() => save({ ...sample(layer, at), keys: undefined })}
        >
          {t("keep")}
        </button>
      )}
    </details>
  );
}
