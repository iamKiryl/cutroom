import { type FrameFormat, frameDimensions } from "../video/project-plan";
import { frameFormat } from "../video/project-schema";

export function FrameFormatField({
  value,
  change,
}: {
  value: FrameFormat;
  change: (format: FrameFormat) => void;
}) {
  return (
    <label>
      Формат кадра
      <select
        aria-label="Формат кадра"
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
