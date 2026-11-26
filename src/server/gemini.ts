import { setTimeout as sleep } from "node:timers/promises";
import sharp from "sharp";
import { z } from "zod";
import { effectCatalog } from "../video/project-effects.ts";
import {
  type Action,
  editPlan,
  planDuration,
  type VideoPlan,
} from "../video/project-plan.ts";
import { editablePlanSchema } from "../video/project-schema.ts";

export type SourceImage = { id: string; bytes: Uint8Array };
export type VideoPlanner = (
  brief: string,
  images: SourceImage[],
  signal: AbortSignal,
  base?: VideoPlan,
) => Promise<unknown>;

export class GenerationError extends Error {}

const responseSchema = z.object({
  candidates: z
    .array(
      z.object({
        finishReason: z.literal("STOP"),
        content: z.object({
          parts: z.array(
            z.object({
              text: z.string().optional(),
              thought: z.boolean().optional(),
            }),
          ),
        }),
      }),
    )
    .length(1),
});

const revisionSchema = editablePlanSchema.extend({
  scenes: z.array(
    editablePlanSchema.shape.scenes.element.extend({
      actions: z.array(
        editablePlanSchema.shape.scenes.element.shape.actions.element.extend({
          cursorColor: z.string().nullable(),
          ref: z.number().int().nonnegative().nullable().optional(),
        }),
      ),
    }),
  ),
});

function geminiSchema(
  schema: typeof editablePlanSchema | typeof revisionSchema,
) {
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
      if (schema === editablePlanSchema && jsonSchema.properties)
        delete jsonSchema.properties.cursorColor;
    },
  });
  return result;
}

const planSchema = geminiSchema(editablePlanSchema);
const revisePlanSchema = geminiSchema(revisionSchema);

export function createGeminiPlanner({
  apiKey = process.env.GEMINI_API_KEY,
  model = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite",
  request = fetch,
  wait = (delay: number, signal: AbortSignal) =>
    sleep(delay, undefined, { signal }),
} = {}): VideoPlanner {
  return async (brief, images, signal, base) => {
    if (!apiKey?.trim())
      throw new GenerationError("Настройте GEMINI_API_KEY на сервере Cutroom.");
    if (!/^[a-z0-9][a-z0-9.-]*$/i.test(model))
      throw new GenerationError("Проверьте настройку GEMINI_MODEL.");
    const sources: { materialId: string; action: Action }[] = [];
    const compact = base && {
      scenes: editPlan(base).scenes.map((scene) => ({
        ...scene,
        actions: scene.actions.map((original) => {
          const { typingStyle: _local, ...action } = original;
          if (action.kind !== "type_text") return action;
          const ref = sources.length;
          sources.push({ materialId: scene.materialId, action: original });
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
      body: JSON.stringify({
        systemInstruction: {
          parts: [
            {
              text: [
                base
                  ? `Измени приложенный монтажный план по брифу. Верни полный план из тех же материалов. Сохрани длительность ${planDuration(base)} кадров при 30 кадрах/с.`
                  : "Составь монтажный план для вертикального ролика из двух скриншотов. Используй оба ID, ровно 300 кадров при 30 кадрах/с.",
                "Используй от 2 до 10 сцен с положительной длительностью. Не более 20 действий на сцену.",
                "Действия используют startFrame включительно и endFrame исключительно, относительно своей сцены. Выбирай только видимые на снимках цели. area задаётся в долях изображения: x, y, width и height от 0 до 1.",
                ...Object.entries(effectCatalog).map(
                  ([kind, effect]) => `${kind}: ${effect.example}`,
                ),
                "Для type_text укажи точный текст из брифа и область поля; для click — небольшую область поверх цели. Если по брифу за кликом следует другой экран, закончи клик на последнем кадре сцены и помести следующий экран в следующую сцену.",
                "Для move_cursor передай path из 2–8 точек (x и y в долях изображения), включая старт и финиш. area должна быть null. У других эффектов path пропускай.",
                "Для reveal укажи область существующих элементов и их количество в count от 2 до 24. Проявление выполняется последовательно сверху вниз; не придумывай элементы, которых нет.",
                base
                  ? "Сохрани ref у существующих действий type_text. Для нового type_text передай ref: null. Для других типов пропусти ref. Сохрани все настройки эффектов, которых не касается бриф, включая enabled и cursorColor. Если бриф только переставляет сцены, перенеси действия целиком вместе со сценой. Для каждого действия верни cursorColor. Передавай цвет в формате #RRGGBB. Скопируй исходный цвет без изменений, если бриф его не меняет. Используй null, если у действия нет цвета или пользователь явно попросил сбросить цвет. Отключённые эффекты могут содержать незаполненные параметры."
                  : "Для всех действий укажи enabled: true.",
                "text и count должны быть null, когда не нужны. area может быть null для move_cursor, fade_in и zoom без конкретной цели.",
                "Не подменяй печать, клик или проявление одной рамкой. Не добавляй рамку или затемнение без необходимости.",
              ].join(" "),
            },
          ],
        },
        contents: [{ role: "user", parts: [...parts, ...imageParts.flat()] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseJsonSchema: base ? revisePlanSchema : planSchema,
        },
      }),
    };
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
      throw new GenerationError("Gemini не вернул завершённый монтажный план.");
    const body = parsed.data.candidates[0].content.parts
      .filter(({ thought }) => !thought)
      .map(({ text }) => text ?? "")
      .join("");
    try {
      const proposal: unknown = JSON.parse(body);
      if (!base) return proposal;
      const revision = revisionSchema.safeParse(proposal);
      if (!revision.success) throw new Error("Invalid revision response");
      return {
        scenes: revision.data.scenes.map((scene) => ({
          ...scene,
          actions: scene.actions.map(
            ({ cursorColor, ref, typingStyle: _ignored, ...action }) => {
              if (action.kind === "type_text" && ref === undefined)
                throw new Error("Missing typing reference");
              const source = ref == null ? undefined : sources[ref];
              if (
                ref != null &&
                (!source ||
                  action.kind !== "type_text" ||
                  source.materialId !== scene.materialId)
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
    } catch {
      throw new GenerationError("Gemini вернул неверный монтажный план.");
    }
  };
}
