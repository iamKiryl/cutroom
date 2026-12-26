export const en = {
  yourText: "Your text",
  typeText: "Text",
  title: "Title",
  statement: "Statement",
  cta: "Try Cutroom",
  statusLanguage: "Chat status language",
  typing: "typing…",
  online: "online",
  sample:
    "Me: Going to the concert? 🎶\nMira: Already by the stage!\nMe: On my way 🏃",
} as const;
export const ru = {
  yourText: "Ваш текст",
  typeText: "Текст",
  title: "Заголовок",
  statement: "Тезис",
  cta: "Попробуйте Cutroom",
  statusLanguage: "Язык статуса в чате",
  typing: "печатает…",
  online: "в сети",
  sample: "Я: Идём на концерт? 🎶\nМира: Уже у сцены!\nЯ: Бегу 🏃",
} satisfies Record<keyof typeof en, string>;
export function chatStatus(language?: "ru" | "en" | "pl") {
  if (language === "pl") return { typing: "pisze…", online: "online" };
  return language === "en" ? en : ru;
}
