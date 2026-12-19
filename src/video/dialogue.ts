export const sampleDialogue =
  "Я: Идём на концерт? 🎶\nМира: Уже у сцены!\nЯ: Бегу 🏃";
export type Message = {
  author: string;
  body: string;
  right: boolean;
  start: number;
  weight: number;
};
export function parseDialogue(source: string) {
  const messages: Message[] = [];
  const names = new Set<string>();
  let total = 0;
  const fail = (error: string) => ({
    messages: [] as Message[],
    total: 0,
    error,
  });
  if (source.length > 4000) return fail("Сократите диалог до 4000 символов.");
  for (const [i, line] of source.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    const colon = line.indexOf(":");
    const author = line.slice(0, colon).trim(),
      body = line.slice(colon + 1).trim();
    if (colon < 1 || !author || !body)
      return fail(`Строка ${i + 1} — укажите «Имя: сообщение».`);
    if (author.length > 32 || body.length > 400)
      return fail(
        `Строка ${i + 1} — до 32 символов в имени и 400 в сообщении.`,
      );
    names.add(author);
    if (names.size > 2)
      return fail("Пока поддерживается диалог двух участников.");
    if (messages.length >= 60)
      return fail("Разделите диалог на сцены по 60 сообщений.");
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
  if (!messages.length)
    return fail("Вставьте диалог в формате «Имя: сообщение».");
  return { messages, total, error: "" };
}
export function dialogueFrames(source: string, speed: number, fps: number) {
  return Math.max(1, Math.ceil((parseDialogue(source).total * fps) / speed));
}
