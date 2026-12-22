import { useTranslation } from "react-i18next";
import { type FrameFormat, frameDimensions } from "../video/project-plan";
import { frameFormat } from "../video/project-schema";

export function FrameFormatField({
  value,
  change,
}: {
  value: FrameFormat;
  change: (format: FrameFormat) => void;
}) {
  const { t } = useTranslation("timeline");
  return (
    <label>
      {t("format")}
      <select
        aria-label={t("format")}
        value={value}
        onChange={(event) =>
          change(frameFormat.parse(event.currentTarget.value))
        }
      >
        {frameFormat.options.map((format) => (
          <option value={format} key={format}>
            {format} · {frameDimensions[format].width}×
            {frameDimensions[format].height}
          </option>
        ))}
      </select>
    </label>
  );
}
