import { useTranslation } from "react-i18next";
import { formatSeconds } from "../i18n/format.ts";
import { dialogueFrames, parseDialogue } from "../video/dialogue";
import { type Layer, layerSchema } from "../video/layers";
import { projectVideo } from "../video/project-plan";

export function DialogueFields({
  layer,
  patch,
  frames,
  resize,
}: {
  layer: Layer;
  patch: (changes: Partial<Layer>) => void;
  frames: number;
  resize: (n: number) => void;
}) {
  const { t, i18n } = useTranslation("editor");
  const { t: content } = useTranslation("content");
  const text = layer.dialogue ?? "";
  const { t: validation } = useTranslation("validation");
  const { error, messages } = parseDialogue(text, (key, params) =>
    validation(key, params ?? { number: "" }),
  );
  const duration = dialogueFrames(text, 1, projectVideo.fps);
  const fraction = ((layer.end ?? 100) - (layer.start ?? 0)) / 100;
  const seconds = (n: number) =>
    formatSeconds(n / projectVideo.fps, i18n.language, 1);
  const suggested = Math.ceil(duration / Math.max(0.001, fraction));
  return (
    <>
      <label>
        {t("dialogue")}
        <textarea
          rows={6}
          id="layer-text"
          aria-label={t("dialogue")}
          value={text}
          placeholder={t("example")}
          onChange={(e) => patch({ dialogue: e.currentTarget.value })}
        />
      </label>
      {error ? (
        <small role="alert">{error}</small>
      ) : (
        <small>
          {t("messages", {
            total: t("messageCount", { count: messages.length }),
            side: layer.flip ? t("left") : t("right"),
          })}
        </small>
      )}
      <label>
        {content("statusLanguage")}
        <select
          value={layer.statusLanguage ?? "ru"}
          onChange={(e) =>
            patch({
              statusLanguage:
                e.target.value === "pl"
                  ? "pl"
                  : e.target.value === "en"
                    ? "en"
                    : "ru",
            })
          }
        >
          <option value="en">English</option>
          <option value="pl">Polski</option>
          <option value="ru">Русский</option>
        </select>
      </label>
      <label>
        {t("theme")}
        <select
          value={layer.theme ?? "dark"}
          onChange={(e) =>
            patch({
              theme: layerSchema.shape.theme.parse(e.currentTarget.value),
            })
          }
        >
          <option value="dark">{t("night")}</option>
          <option value="light">{t("light")}</option>
          <option value="glass">{t("glass")}</option>
        </select>
      </label>
      <div className="prop-grid">
        <label>
          {t("fromLeft")}
          <input
            type="color"
            value={
              layer.incoming ??
              (layer.theme === "light" ? "#ffffff" : "#30394d")
            }
            onChange={(e) => patch({ incoming: e.currentTarget.value })}
          />
        </label>
        <label>
          {t("fromRight")}
          <input
            type="color"
            value={layer.color}
            onChange={(e) => patch({ color: e.currentTarget.value })}
          />
        </label>
      </div>
      <button type="button" onClick={() => patch({ flip: !layer.flip })}>
        {t("swap")}
      </button>
      <label className="chat-toggle">
        <input
          type="checkbox"
          checked={layer.typing !== false}
          onChange={(e) => patch({ typing: e.currentTarget.checked })}
        />
        {t("typing")}
      </label>
      <label className="chat-toggle">
        <input
          type="checkbox"
          checked={layer.emojiMotion !== false}
          onChange={(e) => patch({ emojiMotion: e.currentTarget.checked })}
        />
        {t("emojiMotion")}
      </label>
      <details>
        <summary>{t("tempo", { time: seconds(frames) })}</summary>
        <small>{t("paceHelp")}</small>
        <label>
          {t("duration")}
          <input
            type="number"
            key={frames}
            min={0.1}
            step={0.1}
            defaultValue={seconds(frames)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            onBlur={(e) => {
              if (e.currentTarget.value === seconds(frames)) return;
              const n = e.currentTarget.valueAsNumber;
              if (
                n >= 0.1 &&
                Number.isSafeInteger(Math.round(n * projectVideo.fps))
              )
                resize(Math.round(n * projectVideo.fps));
              else e.currentTarget.value = seconds(frames);
            }}
          />
        </label>
        <button
          type="button"
          disabled={!!error || fraction <= 0}
          onClick={() => resize(suggested)}
        >
          {t("autoTime", { time: seconds(suggested) })}
        </button>
      </details>
    </>
  );
}
