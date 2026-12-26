export const en = {
  record:
    "Could not create the vinyl record. Specify its label color and rotation.",
  conversation:
    "The assistant did not create a visible conversation. Try specifying two speakers and their messages.",
  key: "Set GEMINI_API_KEY on the Cutroom server.",
  modelConfig: "Check GEMINI_MODEL.",
  limit: "Gemini rate limit reached. Try again later.",
  access: "Check your API key and Gemini project access.",
  model:
    "Model {{model}} is unavailable for this Gemini project. Check GEMINI_MODEL.",
  rejected: "Gemini rejected the key. Check GEMINI_API_KEY.",
  request: "Gemini rejected the request format (HTTP 400).",
  unavailable:
    "Gemini is temporarily unavailable (HTTP {{status}}). Try again later.",
  incomplete: "Gemini did not return a complete video plan.",
  layer:
    "Gemini could not fix the layer. Specify its type, size and animation.",
  calls: "Gemini exceeded the effect tool call limit.",
  project: "Project unavailable. Check your access.",
  duration:
    "Could not fit the scenes into 10 seconds. Try fewer scenes or effects.",
  mapping:
    "Could not match layers to scenes. The original version was preserved.",
  faces:
    "Gemini did not add emoji. Specify expressions or add an Emoji layer manually.",
  player:
    "Player missing. Add a Retro player in scene properties or clarify your request.",
  plan: "Gemini returned an invalid video plan.",
  timeout: "Gemini timed out. Try again.",
  failed: "Could not prepare the video. Try again.",
  format: "The plan uses a different aspect ratio.",
  denied: "Project access changed. Sign in again and retry.",
  declined: "The video plan was rejected.",
  edit: "Could not edit the object. Check the layer and its settings.",
} as const;
export const ru = {
  record:
    "Не удалось создать виниловую пластинку. Уточните цвет этикетки и вращение.",
  conversation:
    "Бот не создал видимую переписку. Попробуйте указать двух участников и их реплики.",
  key: "Настройте GEMINI_API_KEY на сервере Cutroom.",
  modelConfig: "Проверьте настройку GEMINI_MODEL.",
  limit: "Достигнут лимит Gemini. Повторите позже.",
  access: "Проверьте ключ и доступ проекта к Gemini.",
  model:
    "Модель {{model}} недоступна для этого проекта Gemini. Проверьте GEMINI_MODEL.",
  rejected: "Gemini отклонил ключ. Проверьте GEMINI_API_KEY.",
  request: "Gemini отклонил формат запроса (HTTP 400).",
  unavailable: "Gemini временно недоступен (HTTP {{status}}). Повторите позже.",
  incomplete: "Gemini не вернул завершённый монтажный план.",
  layer:
    "Gemini не смог исправить параметры слоя. Уточните тип объекта, размер и анимацию.",
  calls: "Gemini превысил лимит вызовов инструментов эффектов.",
  project: "Проект недоступен. Проверьте доступ к проекту.",
  duration:
    "Не удалось собрать сцены на 10 секунд. Попробуйте сократить число сцен и эффектов.",
  mapping: "Не удалось сопоставить слои со сценами. Исходная версия сохранена.",
  faces:
    "Gemini не добавил смайлики. Уточните выражения или добавьте слой «Смайлик» вручную.",
  player:
    "Плеер не создан. Добавьте «Ретроплеер» в свойствах сцены или уточните запрос.",
  plan: "Gemini вернул неверный монтажный план.",
  timeout: "Время ожидания Gemini истекло. Повторите попытку.",
  failed: "Не удалось подготовить ролик. Повторите попытку.",
  format: "Монтажный план использует другой формат кадра.",
  denied: "Доступ к проекту изменился. Войдите снова и повторите попытку.",
  declined: "Монтажный план отклонён.",
  edit: "Не удалось применить правку объекта. Проверьте слой и его параметры.",
} satisfies Record<keyof typeof en, string>;

export type Failure = {
  code: keyof typeof en;
  params?: { model?: string; status?: number };
};

// Keep the original API field readable by older clients.
export function failureText({ code, params }: Failure) {
  return ru[code]
    .replace("{{model}}", () => String(params?.model))
    .replace("{{status}}", String(params?.status));
}
export function legacyFailure(message: string): Failure | undefined {
  const code = (Object.keys(ru) as Failure["code"][]).find(
    (k) => ru[k] === message,
  );
  if (code) return { code };
  const model =
    /^Модель ([\w.-]+) недоступна для этого проекта Gemini\. Проверьте GEMINI_MODEL\.$/.exec(
      message,
    );
  if (model) return { code: "model", params: { model: model[1] } };
  const http =
    /^Gemini временно недоступен \(HTTP (\d{3})\)\. Повторите позже\.$/.exec(
      message,
    );
  if (http) return { code: "unavailable", params: { status: Number(http[1]) } };
}
