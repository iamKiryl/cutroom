import { resources } from "../i18n/resources.ts";
import { effectKinds } from "../video/project-effects.ts";

export function effectCommand(value: string, caret: number) {
  const prefix = /(?:^|\s)\/([\p{L}\p{N}_-]*)$/u.exec(value.slice(0, caret));
  if (!prefix) return null;
  const suffix = /^[\p{L}\p{N}_-]*/u.exec(value.slice(caret))?.[0] ?? "";
  return {
    start: caret - prefix[1].length - 1,
    end: caret + suffix.length,
    query: prefix[1],
  };
}

const normalize = (value: string) =>
  value.toLocaleLowerCase("ru").replaceAll("ё", "е");
export function matchingEffects(query: string, language = "ru") {
  const search = normalize(query);
  const locale = language === "en" ? resources.en : resources.ru;
  return effectKinds
    .filter((kind) =>
      [kind, resources.ru.timeline[kind], resources.en.timeline[kind]].some(
        (name) => normalize(name).includes(search),
      ),
    )
    .map((kind) => ({
      kind,
      label: locale.timeline[kind],
      example: locale.catalog.examples[kind],
    }));
}

export function insertEffect(
  value: string,
  command: NonNullable<ReturnType<typeof effectCommand>>,
  label: string,
) {
  const result = value.slice(0, command.start) + label.toLocaleLowerCase("ru");
  return { value: result + value.slice(command.end), caret: result.length };
}

export function appendEffect(value: string, label: string) {
  const next = [value.trimEnd(), label.toLocaleLowerCase("ru")]
    .filter(Boolean)
    .join(" ");
  return next.length <= 2000 ? next : value;
}
