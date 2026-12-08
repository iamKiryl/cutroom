import { effectCatalog } from "../video/project-effects.ts";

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
const commands = Object.entries(effectCatalog).map(([kind, effect]) => ({
  kind,
  ...effect,
}));

export function matchingEffects(query: string) {
  const search = normalize(query);
  return commands.filter(
    ({ label, kind }) =>
      normalize(label).includes(search) || kind.includes(search),
  );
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
