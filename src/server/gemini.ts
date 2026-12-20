import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import sharp from "sharp";
import { z } from "zod";
import type { Layer } from "../video/layers.ts";
import { effectCatalog } from "../video/project-effects.ts";
import {
  type Action,
  type FrameFormat,
  openSavedPlan,
  planDuration,
  planIssue,
  type VideoPlan,
} from "../video/project-plan.ts";
import {
  actionSchema,
  graphicSchema,
  timedScene,
} from "../video/project-schema.ts";
import type { EffectTools } from "./effect-tools.ts";
import { objectResult } from "./object-tools.ts";

export type SourceImage = { id: string; bytes: Uint8Array };
export type VideoPlanner = (
  brief: string,
  images: SourceImage[],
  signal: AbortSignal,
  base?: VideoPlan,
  effectTools?: EffectTools,
  format?: FrameFormat,
) => Promise<unknown>;

export class GenerationError extends Error {}

const responseSchema = z.object({
  candidates: z
    .array(
      z.object({
        finishReason: z.literal("STOP"),
        content: z.object({
          parts: z.array(
            z
              .object({
                text: z.string().optional(),
                functionCall: z
                  .object({
                    name: z.string(),
                    args: z.record(z.string(), z.unknown()).optional(),
                    id: z.string().optional(),
                  })
                  .optional(),
                thought: z.boolean().optional(),
              })
              .passthrough(),
          ),
        }),
      }),
    )
    .length(1),
});

const imageScene = timedScene
  .omit({ graphic: true, id: true })
  .extend({ materialId: z.string() });
const graphicScene = timedScene
  .omit({ materialId: true })
  .extend({ id: z.uuid(), graphic: graphicSchema.omit({ layers: true }) });
const revisionAction = actionSchema.extend({
  cursorColor: z.string().nullable(),
  ref: z.number().int().nonnegative().nullable().optional(),
});
const imagePlan = z.strictObject({ scenes: z.array(imageScene) });
const imageRevision = z.strictObject({
  scenes: z.array(imageScene.extend({ actions: z.array(revisionAction) })),
});
const graphicPlan = z.strictObject({ scenes: z.array(graphicScene) });
const graphicRevision = z.strictObject({
  scenes: z.array(graphicScene.extend({ actions: z.array(revisionAction) })),
});

function geminiSchema(schema: z.ZodType, revision: boolean) {
  const { $schema: _, ...result } = z.toJSONSchema(schema, {
    target: "draft-2020-12",
    override: ({ jsonSchema }) => {
      // Gemini's constrained decoder rejects the combination of nested bounds.
      // Keep the shape here and enforce the full domain constraints in MCP.
      delete jsonSchema.minItems;
      delete jsonSchema.maxItems;
      delete jsonSchema.minimum;
      delete jsonSchema.maximum;
      delete jsonSchema.minLength;
      delete jsonSchema.maxLength;
      if (jsonSchema.properties) delete jsonSchema.properties.typingStyle;
      if (!revision && jsonSchema.properties)
        delete jsonSchema.properties.cursorColor;
    },
  });
  return result;
}

const planSchema = geminiSchema(imagePlan, false);
const revisePlanSchema = geminiSchema(imageRevision, true);
const graphicPlanSchema = geminiSchema(graphicPlan, false);
const graphicRevisePlanSchema = geminiSchema(graphicRevision, true);

export function createGeminiPlanner({
  apiKey = process.env.GEMINI_API_KEY,
  model = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite",
  request = fetch,
  wait = (delay: number, signal: AbortSignal) =>
    sleep(delay, undefined, { signal }),
} = {}): VideoPlanner {
  return async (brief, images, signal, base, effectTools, format) => {
    if (!apiKey?.trim())
      throw new GenerationError("Настройте GEMINI_API_KEY на сервере Cutroom.");
    if (!/^[a-z0-9][a-z0-9.-]*$/i.test(model))
      throw new GenerationError("Проверьте настройку GEMINI_MODEL.");
    const graphic = !images.length;
    // Gemini sometimes emits UUID-shaped labels with invalid variant bits.
    // Bind these only for a new graphic project, never for a saved scene/object.
    const newGraphics = graphic && !base;
    const wantsChat =
      /переписк|диалог|мессенджер|(?:^|[^а-яё])чат(?:а|е|ом|ы)?(?![а-яё])/i.test(
        brief,
      );
    const wantsFaces =
      newGraphics &&
      !wantsChat &&
      /смайл/i.test(brief) &&
      !/(без|убери|удали|не добавляй)\s+смайл/i.test(brief);
    const availableIds = newGraphics
      ? Array.from({ length: 10 }, () => randomUUID())
      : [];
    const aliases = new Map<string, string>();
    function sceneKey(value: unknown) {
      if (
        !newGraphics ||
        typeof value !== "string" ||
        !value.trim() ||
        value.length > 100 ||
        z.uuid().safeParse(value).success
      )
        return value;
      const key = aliases.get(value) ?? randomUUID();
      aliases.set(value, key);
      return key;
    }
    const sceneLayers = new Map<string, Layer[]>();

    if (base)
      for (const scene of openSavedPlan(base).scenes) {
        if (scene.id && scene.graphic?.layers?.length)
          sceneLayers.set(scene.id, scene.graphic.layers);
      }
    const sources: { sourceId: string | null; action: Action }[] = [];
    const compact = base && {
      scenes: openSavedPlan(base).scenes.map((scene) => ({
        ...scene,
        actions: scene.actions.map((original) => {
          const { typingStyle: _local, ...action } = original;
          if (action.kind !== "type_text") return action;
          const ref = sources.length;
          sources.push({
            sourceId: scene.id ?? scene.materialId,
            action: original,
          });
          return { ...action, ref };
        }),
      })),
    };
    const parts = base
      ? [
          {
            text: `Выбранный монтажный план: ${JSON.stringify(compact)}`,
          },
          { text: brief },
        ]
      : [{ text: brief }];
    const imageParts = await Promise.all(
      images.map(async ({ id, bytes }) => {
        const image = await sharp(bytes)
          .autoOrient()
          .resize(1600, 1600, {
            fit: "inside",
            withoutEnlargement: true,
          })
          .webp()
          .toBuffer();
        return [
          { text: `ID следующего изображения: ${id}` },
          {
            inlineData: {
              mimeType: "image/webp",
              data: image.toString("base64"),
            },
          },
        ];
      }),
    );
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    const init: RequestInit = {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      signal,
    };
    const tools = /^gemini-[34](?:[.-]|$)/i.test(model)
      ? effectTools
      : undefined;
    const contents: { role: string; parts: unknown[] }[] = [
      { role: "user", parts: [...parts, ...imageParts.flat()] },
    ];
    const payload = {
      systemInstruction: {
        parts: [
          {
            text: [
              graphic
                ? `Создай графический ролик ${format ?? "9:16"} из брифа. Шаблоны title (заголовок), statement (тезис), cta (призыв). UUID поля id уникален для каждой сцены. При доработке сохраняй ID и параметры сцен, которых не касается бриф. title — до 120 символов, subtitle — до 220, background — #RRGGBB, placement — start, center или end. Без изображений. Координаты эффектов относятся ко всему кадру. Для инструментов передавай UUID в sceneId. Длительность: ${base ? planDuration(base) : 300} кадров, 30 fps.`
                : base
                  ? `Измени приложенный монтажный план по брифу. Верни полный план из тех же материалов. Сохрани длительность ${planDuration(base)} кадров при 30 кадрах/с.`
                  : "Составь монтажный план для вертикального ролика из двух скриншотов. Используй оба ID, ровно 300 кадров при 30 кадрах/с.",
              graphic
                ? "Используй от 1 до 10 сцен с положительной длительностью и до 20 действий на сцену."
                : "Используй от 2 до 10 сцен с положительной длительностью. Не более 20 действий на сцену.",
              graphic
                ? "startFrame включительно, endFrame исключительно. Добавляй действия только когда уместно, иначе actions это пустой список."
                : "Действия используют startFrame включительно и endFrame исключительно, относительно своей сцены. Выбирай только видимые на снимках цели. area задаётся в долях изображения: x, y, width и height от 0 до 1.",
              ...(graphic
                ? [
                    "Для создания свободной композиции выбери template blank и пустые title и subtitle. Слои создаются и меняются только через edit_object. Для переписки используй kind chat и changes.dialogue с репликами «Имя: текст» через перенос строки. До двух участников, 60 сообщений, 4000 символов. theme dark/light/glass, typing и emojiMotion булевы, flip меняет стороны. Типы chat, text, rect, circle, line, icon, face (смайлик, expression smile/wink/love/wow/cool/laugh/sad/sleep или emoji — ровно один символ эмодзи), record (пластинка), player (ретроплеер с эквалайзером и прогрессом). Для плеера text задаёт трек, color акцент, playAt момент запуска, skin silver/night/berry, bars 6–48. motion: none, move, grow, rotate, pulse, type, float, swing. Для дополнительного движения используй rhythm bounce/shake/glow/none. В keys можно передать 1–32 полных ключевых кадра (at в процентах времени слоя строго по возрастанию, x, y, width, height, color, opacity, angle, size и при необходимости emoji или expression), keyCurve linear или smooth. Для изменения положения слоя с keys меняй сами кадры. Независимо от motion доступны вход entrance и выход exit (fade, zoom, pop, left, right, top, bottom, blur), длительности fadeIn и fadeOut в процентах времени слоя (по умолчанию по 15 для заданного перехода, сумма до 100), curve linear/smooth/soft. Эффекты вокруг слоя accent: none, sparkles, rays, halo. accentColor #RRGGBB, intensity 0–100, speed 0.25–3. Оставь минимум 10% ширины и высоты слоя в кадре, отрицательные x и y допустимы. start, end, fadeIn, fadeOut, x, y, width, height в процентах. Вызови инструменты для всех правок одним ответом. Не включай layers в итоговый JSON, сервер применит их по sceneId. Сохрани ID сцен со слоями. Если запрос выполнить невозможно, вызови unsupported_request с объяснением по-русски.",
                  ]
                : []),
              ...(newGraphics
                ? [
                    `Для нового видео вызывай edit_object с operation add, kind и changes, без objectId. Фон задавай только в graphic.background итоговой сцены, не в changes. Для новых сцен бери id по порядку из списка: ${availableIds.join(", ")}. Вызовы edit_object и effect_* должны использовать тот же sceneId, что и id сцены в итоговом плане. Если инструмент вернул ошибку, повтори только неудачные вызовы. Не повторяй успешные. durationInFrames в effect_* — полная длина сцены, например для 60 кадров укажи startFrame 0, endFrame 10, durationInFrames 60. Если запрошена смена смайликов, используй отдельные сцены с kind face, разными expression и background. Если нужен ритм, используй motion pulse и repeat (целое 1–20), для мягкого затемнения fadeIn и fadeOut (сумма до 100). Если нужна печать в конце, используй слой text с motion type. x и y — левый верхний угол, а не центр.`,
                  ]
                : []),
              ...(wantsFaces
                ? [
                    "Бриф требует именно смайлики. Создай слои face через edit_object. Покажи разные выражения smile, wink, love, wow в разных сценах, если указана смена смайликов. При запросе печати создай дополнительный слой text с motion type для финальной фразы. Не используй chat. Не оставляй пустых сцен.",
                  ]
                : []),
              ...Object.entries(effectCatalog).map(
                ([kind, effect]) => `${kind}: ${effect.example}`,
              ),
              ...(tools
                ? [
                    "Вызывай effect_* для подбора и проверки параметров новых и изменённых эффектов. Объединяй вызовы в один ответ. Применяй возвращённое действие в итоговом плане, сохраняя ref печати при ревизии. Итоговый ответ должен содержать только JSON с ключом scenes.",
                  ]
                : []),
              graphic
                ? "Для type_text укажи текст и область кадра, для click укажи точку."
                : "Для type_text укажи точный текст из брифа и область поля; для click — небольшую область поверх цели. Если по брифу за кликом следует другой экран, закончи клик на последнем кадре сцены и помести следующий экран в следующую сцену.",
              "Для move_cursor передай path из 2–8 точек (x и y в долях изображения), включая старт и финиш. area должна быть null. У других эффектов path пропускай.",
              graphic
                ? "Для reveal используй область кадра и count от 2 до 24."
                : "Для reveal укажи область существующих элементов и их количество в count от 2 до 24. Проявление выполняется последовательно сверху вниз; не придумывай элементы, которых нет.",
              base
                ? "Сохрани ref у существующих действий type_text. Для нового type_text передай ref: null. Для других типов пропусти ref. Сохрани все настройки эффектов, которых не касается бриф, включая enabled и cursorColor. Если бриф только переставляет сцены, перенеси действия целиком вместе со сценой. Для каждого действия верни cursorColor. Передавай цвет в формате #RRGGBB. Скопируй исходный цвет без изменений, если бриф его не меняет. Используй null, если у действия нет цвета или пользователь явно попросил сбросить цвет. Отключённые эффекты могут содержать незаполненные параметры."
                : "Для всех действий укажи enabled: true.",
              "text и count должны быть null, когда не нужны. area может быть null для move_cursor, fade_in и zoom без конкретной цели.",
              "Не подменяй печать, клик или проявление одной рамкой. Не добавляй рамку или затемнение без необходимости.",
            ].join(" "),
          },
        ],
      },
      contents,
      ...(tools
        ? { tools: [{ functionDeclarations: tools.declarations }] }
        : {}),
      generationConfig: {
        responseMimeType: "application/json",
        responseJsonSchema: graphic
          ? base
            ? graphicRevisePlanSchema
            : graphicPlanSchema
          : base
            ? revisePlanSchema
            : planSchema,
      },
    };
    const namedTools =
      tools?.declarations
        .filter(({ name }) => new RegExp(`\\b${name}\\b`, "i").test(brief))
        .map(({ name }) => name) ?? [];
    async function generate(
      structured = true,
      forceNamed = false,
      finalize = false,
      forceObjects = false,
    ): Promise<
      z.infer<typeof responseSchema>["candidates"][number]["content"]["parts"]
    > {
      const { generationConfig, ...requestBody } = payload;
      init.body = JSON.stringify({
        ...requestBody,
        ...(structured ? { generationConfig } : {}),
        ...(finalize
          ? { toolConfig: { functionCallingConfig: { mode: "NONE" } } }
          : {}),
        ...(forceObjects
          ? {
              toolConfig: {
                functionCallingConfig: {
                  mode: "ANY",
                  allowedFunctionNames: ["edit_object"],
                },
              },
            }
          : {}),
        ...(forceNamed && namedTools.length
          ? {
              toolConfig: {
                functionCallingConfig: {
                  mode: "ANY",
                  allowedFunctionNames: namedTools,
                },
              },
            }
          : {}),
      });
      signal.throwIfAborted();
      let response = await request(url, init);
      for (const delay of [750, 1500]) {
        if (response.status !== 503) break;
        const retryAfter = response.headers.get("retry-after");
        const retryAfterMs =
          retryAfter === null
            ? 0
            : /^\d+$/.test(retryAfter)
              ? Number(retryAfter) * 1000
              : Date.parse(retryAfter) - Date.now();
        if (retryAfterMs > 10_000) break;
        await response.body?.cancel();
        await wait(
          Math.max(delay, retryAfterMs || 0) + Math.random() * 250,
          signal,
        );
        signal.throwIfAborted();
        response = await request(url, init);
      }
      if (response.status === 429)
        throw new GenerationError("Достигнут лимит Gemini. Повторите позже.");
      if (response.status === 401 || response.status === 403)
        throw new GenerationError("Проверьте ключ и доступ проекта к Gemini.");
      if (response.status === 404)
        throw new GenerationError(
          `Модель ${model} недоступна для этого проекта Gemini. Проверьте GEMINI_MODEL.`,
        );
      if (response.status === 400) {
        const body = await response.json().catch(() => null);
        if (
          Array.isArray(body?.error?.details) &&
          body.error.details.some(
            (detail: { reason?: unknown } | null) =>
              detail?.reason === "API_KEY_INVALID",
          )
        )
          throw new GenerationError(
            "Gemini отклонил ключ. Проверьте GEMINI_API_KEY.",
          );
        throw new GenerationError("Gemini отклонил формат запроса (HTTP 400).");
      }
      if (!response.ok)
        throw new GenerationError(
          `Gemini временно недоступен (HTTP ${response.status}). Повторите позже.`,
        );
      const parsed = responseSchema.safeParse(await response.json());
      if (!parsed.success)
        throw new GenerationError(
          "Gemini не вернул завершённый монтажный план.",
        );
      return parsed.data.candidates[0].content.parts;
    }

    const wantsPlayer =
      graphic &&
      /пле[йе]?р|проигрывател|retro.?player|audio.?player|winamp/i.test(brief);
    const alreadyHasPlayer = [...sceneLayers.values()].some((layers) =>
      layers.some((l) => l.kind === "player"),
    );
    const objectRequest =
      graphic &&
      (sceneLayers.size > 0 ||
        wantsPlayer ||
        wantsChat ||
        /сообщени|смайл|эмодз|пластинк|искр|лучи|фигур|прямоугольник|круг|сло[йя]|объект|анимаци|иконк|знач[оа]к/i.test(
          brief,
        ));
    let responseParts = await generate(
      !tools || (graphic && !namedTools.length && !objectRequest),
      true,
      false,
      !!tools && wantsFaces && !namedTools.length,
    );
    let hasToolResponses = false;
    if (tools) {
      let remainingCalls = 32;
      const pendingEdits: string[] = [];
      const repairFailure =
        "Gemini не смог исправить параметры слоя. Уточните тип объекта, размер и анимацию.";
      for (let round = 0; round < 4; round++) {
        const calls = responseParts.flatMap((part) =>
          part.functionCall ? [part.functionCall] : [],
        );
        const repairing = pendingEdits.length > 0;
        if (repairing && calls.length !== pendingEdits.length)
          throw new GenerationError(repairFailure);
        if (!calls.length) break;
        remainingCalls -= calls.length;
        if (round === 3 || remainingCalls < 0)
          throw new GenerationError(
            "Gemini превысил лимит вызовов инструментов эффектов.",
          );
        contents.push({ role: "model", parts: responseParts });
        const responses = [];
        let validated = false;

        for (const { name, args, id } of calls) {
          signal.throwIfAborted();
          const input = { ...args };
          if (newGraphics && "sceneId" in input)
            input.sceneId = sceneKey(input.sceneId);
          // New layer IDs belong to the server. Never rewrite the target of an update.
          if (name === "edit_object" && input.operation === "add")
            delete input.objectId;
          const target = JSON.stringify([
            input.sceneId,
            input.operation,
            input.objectId,
          ]);
          if (repairing) {
            const index = pendingEdits.indexOf(target);
            if (name !== "edit_object" || index < 0)
              throw new GenerationError(repairFailure);
            pendingEdits.splice(index, 1);
          }
          const result = await tools.call(name, input);
          if (
            name === "unsupported_request" &&
            typeof result.unsupported === "string"
          )
            throw new GenerationError(result.unsupported);
          if (name === "edit_object") {
            const edit = objectResult.safeParse(result);
            if (edit.success)
              sceneLayers.set(edit.data.sceneId, edit.data.layers);
            else {
              if (result.error === "Проект недоступен.")
                throw new GenerationError(
                  "Проект недоступен. Проверьте доступ к проекту.",
                );
              if (typeof result.error !== "string" || repairing || round >= 2)
                throw new GenerationError(repairFailure);
              pendingEdits.push(target);
            }
          }
          validated ||= Boolean(result.action) || name === "edit_object";
          responses.push({
            functionResponse: {
              name,
              ...(id ? { id } : {}),
              response:
                name === "edit_object" && result.error
                  ? {
                      ...result,
                      instruction:
                        "Исправь только ошибочные вызовы edit_object. Оставь исходные sceneId и operation. Не повторяй успешные вызовы.",
                    }
                  : result,
            },
          });
        }
        contents.push({ role: "user", parts: responses });
        hasToolResponses = true;
        if (pendingEdits.length) {
          responseParts = await generate(false, false, false, true);
          continue;
        }
        responseParts = await generate(true, false, validated);
        if (validated) break;
      }
    }
    function parsePlan(parts: typeof responseParts): unknown {
      const body = parts
        .filter(({ thought }) => !thought)
        .map(({ text }) => text ?? "")
        .join("")
        .trim();
      const parsed = JSON.parse(
        body.replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1"),
      );
      if (newGraphics && Array.isArray(parsed?.scenes)) {
        for (const scene of parsed.scenes)
          if (scene && typeof scene === "object") scene.id = sceneKey(scene.id);
      }
      return parsed;
    }
    try {
      const schema = graphic
        ? base
          ? graphicRevision
          : graphicPlan
        : base
          ? imageRevision
          : imagePlan;
      function checkProposal(value: unknown) {
        if (newGraphics && hasToolResponses) {
          const parsed = graphicPlan.safeParse(value);
          if (!parsed.success)
            return parsed.error.issues
              .slice(0, 3)
              .map((i) => `${i.path.join(".")}: ${i.message}`)
              .join("; ");
          const scenes = parsed.data.scenes.map((s) => ({
            ...s,
            materialId: null,
          }));
          if (
            [...sceneLayers.keys()].some(
              (id) => !scenes.some((s) => s.id === id),
            )
          )
            return "Включи каждую сцену со слоями.";
          return planIssue({ scenes }, [], true);
        }
        return schema.safeParse(value).success
          ? null
          : "Неверная структура плана.";
      }
      let proposal: unknown;
      try {
        proposal = parsePlan(responseParts);
        const issue = checkProposal(proposal);
        if (issue) throw new Error(issue);
      } catch (error) {
        if (!tools || (hasToolResponses && !newGraphics)) throw error;
        if (hasToolResponses) {
          const detail =
            error instanceof SyntaxError
              ? "Ожидается JSON."
              : error instanceof Error
                ? error.message
                : "";
          contents.at(-1)?.parts.push({
            text: `Верни только исправленный план на 300 кадров. ${detail} Обязательно используй эти ID сцен со слоями: ${[...sceneLayers.keys()].join(", ")}. Для сцен без заголовка template blank, title и subtitle пустые строки. Без layers, без новых вызовов.`,
          });
        }
        proposal = parsePlan(await generate(true, false, true));
        if (hasToolResponses && checkProposal(proposal))
          throw new GenerationError(
            "Не удалось собрать сцены на 10 секунд. Попробуйте сократить число сцен и эффектов.",
          );
      }
      if (graphic) {
        const parsed = (base ? graphicRevision : graphicPlan).parse(proposal);
        if (
          [...sceneLayers.keys()].some(
            (id) => !parsed.scenes.some((scene) => scene.id === id),
          )
        )
          throw new GenerationError(
            "Не удалось сопоставить слои со сценами. Исходная версия сохранена.",
          );
        if (
          wantsFaces &&
          ![...sceneLayers.values()].some((layers) =>
            layers.some((l) => l.kind === "face"),
          )
        )
          throw new GenerationError(
            "Gemini не добавил смайлики. Уточните выражения или добавьте слой «Смайлик» вручную.",
          );
        if (
          wantsPlayer &&
          !alreadyHasPlayer &&
          ![...sceneLayers.values()].some((layers) =>
            layers.some((layer) => layer.kind === "player"),
          )
        )
          throw new GenerationError(
            "Плеер не создан. Добавьте «Ретроплеер» в свойствах сцены или уточните запрос.",
          );
      }
      if (!base)
        return graphic
          ? {
              scenes: graphicPlan.parse(proposal).scenes.map((scene) => ({
                ...scene,
                materialId: null,
                graphic: {
                  ...scene.graphic,
                  ...(sceneLayers.has(scene.id)
                    ? { layers: sceneLayers.get(scene.id) }
                    : {}),
                },
              })),
            }
          : proposal;
      const revision = (graphic ? graphicRevision : imageRevision).safeParse(
        proposal,
      );
      if (!revision.success) throw new Error("Invalid revision response");
      return {
        scenes: revision.data.scenes.map((scene) => ({
          ...scene,
          ...(graphic && "graphic" in scene
            ? {
                materialId: null,
                graphic: {
                  ...scene.graphic,
                  ...(sceneLayers.has(scene.id)
                    ? { layers: sceneLayers.get(scene.id) }
                    : {}),
                },
              }
            : {}),
          actions: scene.actions.map(
            ({ cursorColor, ref, typingStyle: _ignored, ...action }) => {
              if (action.kind === "type_text" && ref === undefined)
                throw new Error("Missing typing reference");
              const source = ref == null ? undefined : sources[ref];
              if (
                ref != null &&
                (!source ||
                  action.kind !== "type_text" ||
                  source.sourceId !==
                    ("id" in scene ? scene.id : scene.materialId))
              )
                throw new Error("Invalid source action");
              const style =
                action.kind === "type_text"
                  ? source
                    ? source.action.typingStyle
                    : {}
                  : undefined;
              return {
                ...action,
                ...(cursorColor === null ? {} : { cursorColor }),
                ...(style ? { typingStyle: style } : {}),
              };
            },
          ),
        })),
      };
    } catch (error) {
      if (error instanceof GenerationError) throw error;
      throw new GenerationError("Gemini вернул неверный монтажный план.");
    }
  };
}
