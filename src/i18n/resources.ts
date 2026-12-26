import * as audio from "./audio.ts";
import * as catalog from "./catalog.ts";
import * as common from "./common.ts";
import * as content from "./content.ts";
import * as editor from "./editor.ts";
import * as errors from "./errors.ts";
import * as generation from "./generation.ts";
import * as timeline from "./timeline.ts";
import * as validation from "./validation.ts";
import * as versions from "./versions.ts";
export const resources = {
  en: {
    generation: generation.en,
    validation: validation.en,
    content: content.en,
    editor: editor.en,
    catalog: catalog.en,
    timeline: timeline.en,
    versions: versions.en,
    common: common.en,
    errors: errors.en,
    audio: audio.en,
  },
  ru: {
    generation: generation.ru,
    validation: validation.ru,
    content: content.ru,
    editor: editor.ru,
    catalog: catalog.ru,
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
