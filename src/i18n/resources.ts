import * as audio from "./audio.ts";
import * as common from "./common.ts";
import * as errors from "./errors.ts";
import * as timeline from "./timeline.ts";
import * as versions from "./versions.ts";
export const resources = {
  en: {
    timeline: timeline.en,
    versions: versions.en,
    common: common.en,
    errors: errors.en,
    audio: audio.en,
  },
  ru: {
    timeline: timeline.ru,
    versions: versions.ru,
    common: common.ru,
    errors: errors.ru,
    audio: audio.ru,
  },
};
export type Language = keyof typeof resources;
export type ErrorCode = keyof typeof errors.en;
export function detectLanguage(
  saved: string | null,
  preferred: readonly string[],
): Language {
  if (saved === "ru" || saved === "en") return saved;
  for (const tag of preferred) {
    const language = tag.toLowerCase().split("-")[0];
    if (language === "ru" || language === "en") return language;
  }
  return "en";
}
