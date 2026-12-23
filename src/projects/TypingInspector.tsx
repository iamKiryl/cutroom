import { useTranslation } from "react-i18next";
import type { Action } from "../video/project-plan";

type Style = NonNullable<Action["typingStyle"]>;

export function TypingInspector({
  action,
  update,
  sample,
}: {
  action: Action;
  update: (style: Style) => void;
  sample?: () => void;
}) {
  const { t } = useTranslation("editor");
  const style = action.typingStyle;
  const background = style ? style.background : "#f8faf9";
  const foreground = style ? style.foreground : "#202824";
  const mode =
    background === "transparent"
      ? "transparent"
      : background
        ? "color"
        : "auto";
  const patch = (change: Partial<Style>) =>
    update({ background, foreground, ...style, ...change });
  return (
    <fieldset className="timeline-fields">
      <legend>{t("typingStyle")}</legend>
      <label>
        {t("field")}
        <select
          aria-label={t("field")}
          value={mode}
          onChange={(e) =>
            patch({
              background:
                e.target.value === "auto"
                  ? undefined
                  : e.target.value === "color"
                    ? "#f8faf9"
                    : "transparent",
            })
          }
        >
          <option value="auto">{t("sample")}</option>
          <option value="transparent">{t("transparent")}</option>
          <option value="color">{t("custom")}</option>
        </select>
      </label>
      {mode === "color" && (
        <label>
          {t("background")} {background}
          <input
            type="color"
            value={background}
            onChange={(e) => patch({ background: e.target.value })}
          />
        </label>
      )}
      {sample && (
        <button type="button" onClick={sample}>
          {t("pick")}
        </button>
      )}
      <label>
        {t("foreground")} {foreground ?? t("auto")}
        <input
          type="color"
          value={foreground ?? "#ffffff"}
          onChange={(e) => patch({ foreground: e.target.value })}
        />
      </label>
      <button
        type="button"
        disabled={!foreground}
        onClick={() => patch({ foreground: undefined })}
      >
        {t("contrast")}
      </button>
      <label>
        {t("font")}
        <select
          aria-label={t("font")}
          value={style?.font ?? "sans"}
          onChange={(e) => patch({ font: e.target.value as Style["font"] })}
        >
          <option value="sans">Roboto</option>
          <option value="serif">Noto Serif</option>
          <option value="mono">Roboto Mono</option>
        </select>
      </label>
      <label>
        {t("textSize")}
        <input
          type="number"
          min={50}
          max={200}
          key={style?.scale ?? 100}
          defaultValue={style?.scale ?? 100}
          onBlur={(e) => {
            const value = e.currentTarget.valueAsNumber;
            const scale = Number.isFinite(value)
              ? Math.max(50, Math.min(200, Math.round(value)))
              : (style?.scale ?? 100);
            e.currentTarget.value = String(scale);
            if (scale !== (style?.scale ?? 100)) patch({ scale });
          }}
        />
      </label>
    </fieldset>
  );
}
