import { defaultValidation, type Validation } from "../i18n/validation.ts";
export const sampleDialogue =
  "Я: Идём на концерт? 🎶\nМира: Уже у сцены!\nЯ: Бегу 🏃";
export type Message = {
  author: string;
  body: string;
  right: boolean;
  start: number;
  weight: number;
};
export function parseDialogue(
  source: string,
  translate: Validation = defaultValidation,
) {
  const messages: Message[] = [];
  const names = new Set<string>();
  let total = 0;
  const fail = (error: string) => ({
    messages: [] as Message[],
    total: 0,
    error,
  });
  if (source.length > 4000) return fail(translate("length"));
  for (const [i, line] of source.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    const colon = line.indexOf(":");
    const author = line.slice(0, colon).trim(),
      body = line.slice(colon + 1).trim();
    if (colon < 1 || !author || !body)
      return fail(translate("syntax", { number: i + 1 }));
    if (author.length > 32 || body.length > 400)
      return fail(translate("lineLimit", { number: i + 1 }));
    names.add(author);
    if (names.size > 2) return fail(translate("participants"));
    if (messages.length >= 60) return fail(translate("messages"));
    const weight = 1.1 + Array.from(body).length / 16;
    messages.push({
      author,
      body,
      right: !messages.length || author === messages[0].author,
      start: total,
      weight,
    });
    total += weight;
  }
  if (!messages.length) return fail(translate("empty"));
  return { messages, total, error: "" };
}
export function dialogueFrames(source: string, speed: number, fps: number) {
  return Math.max(1, Math.ceil((parseDialogue(source).total * fps) / speed));
}
