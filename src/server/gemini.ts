import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import sharp from "sharp";
import { z } from "zod";
import { en as catalog } from "../i18n/catalog.ts";
import { type Failure, failureText } from "../i18n/generation.ts";
import { englishValidation } from "../i18n/validation.ts";
import { parseDialogue } from "../video/dialogue.ts";
import type { Layer } from "../video/layers.ts";
import {
  type Action,
  type FrameFormat,
  openSavedPlan,
  planDuration,
  planIssue,
  projectVideo,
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

export class GenerationError extends Error {
  readonly failure?: Failure;
  constructor(reason: Failure | string) {
    super(typeof reason === "string" ? reason : failureText(reason));
    if (typeof reason !== "string") this.failure = reason;
  }
}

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

// Forced tool calls use constrained decoding. Expose only the component
// fields needed for creation, then validate the full input again in MCP.
const addConversationSchema = geminiSchema(
  z.strictObject({
    sceneId: z.string(),
    operation: z.enum(["add"]),
    kind: z.enum(["chat"]),
    changes: z.strictObject({
      dialogue: z.string(),
      statusLanguage: z.enum(["en", "ru", "pl"]),
      typing: z.boolean(),
      emojiMotion: z.boolean(),
      theme: z.enum(["light", "dark", "glass"]).optional(),
      color: z.string().optional(),
      flip: z.boolean().optional(),
    }),
  }),
  false,
);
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
    if (!apiKey?.trim()) throw new GenerationError({ code: "key" });
    if (!/^[a-z0-9][a-z0-9.-]*$/i.test(model))
      throw new GenerationError({ code: "modelConfig" });
    const graphic = !images.length;
    // Gemini sometimes emits UUID-shaped labels with invalid variant bits.
    // Bind these only for a new graphic project, never for a saved scene/object.
    const newGraphics = graphic && !base;
    const wantsChat =
      /\b(chat|conversation|messenger|dialogue|dialog|text messages)\b|переписк|диалог|мессенджер|(?:^|[^а-яё])чат(?:а|е|ом|ы)?(?![а-яё])/i.test(
        brief,
      );
    const wantsFaces =
      newGraphics &&
      !wantsChat &&
      /\b(smileys?|emojis?|emoticons?)\b|смайл|эмодз/i.test(brief) &&
      !/(без|убери|удали|не добавляй|without|remove|delete|no|do not add|don't add)\s+(?:(?:the|any|all)\s+)?(?:смайл|эмодз|smiley|emoji|emoticon)/i.test(
        brief,
      );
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
    const hasConversation = () =>
      [...sceneLayers.values()].some((layers) =>
        layers.some(
          (layer) =>
            layer.kind === "chat" &&
            !layer.hidden &&
            layer.opacity > 0 &&
            parseDialogue(layer.dialogue ?? "").messages.length >= 2,
        ),
      );
    const requireChat =
      graphic &&
      wantsChat &&
      !hasConversation() &&
      !/(?:без|убери|удали|скрой|не добавляй|remove|delete|hide|without|no|do not add|don't add)\s+(?:(?:the|any|этот|эту|всю)\s+)?(?:чат|переписк|диалог|conversation|chat|dialogue|messenger)/i.test(
        brief,
      );
    const standaloneChat =
      newGraphics &&
      requireChat &&
      !/сцен|фон|пле[йе]?р|проигрывател|заголов|переход|затемнен|объект|сло[йя]|scene|background|player|title|transition|fade|layer|object|effect_/i.test(
        brief,
      );
    const chatInstruction =
      "Use the built-in Conversation component. Call edit_object with operation add, kind chat and changes containing dialogue, statusLanguage, typing and emojiMotion. Write at least two messages in the requested language, one per line separated by real newlines. Use two speakers for friends. Put requested emoji directly inside the messages. typing:true animates typing and emojiMotion:true animates inline emoji. A face, text or type_text action cannot replace chat. Use default position and dimensions unless specified. For a single conversation use one full-length blank scene with this layer, no empty follow-up scenes. Example changes (adapt language and story): " +
      JSON.stringify({
        dialogue: "Alex: Ready? 🙂\nSam: Yes! 🚀",
        statusLanguage: "en",
        typing: true,
        emojiMotion: true,
      });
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
            text: `Selected plan: ${JSON.stringify(compact)}`,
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
          { text: `Next image ID: ${id}` },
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
              "Understand both English and Russian briefs. Reply to the user in the language of the brief, ignoring metadata. Use the explicitly requested video language for all generated on-screen text, otherwise follow the brief. Preserve exact quotes, names, and unrelated existing content on revisions.",
              graphic
                ? `Create a graphics-only video ${format ?? "9:16"} from the brief. Templates: title, statement, cta. Unique UUID per scene id. Preserve unrelated scenes and IDs on revision. title <=120 characters, subtitle <=220, background #RRGGBB, placement start/center/end. No images. Effect coordinates span the frame. Use scene UUID as sceneId. Total ${base ? planDuration(base) : 300} frames at 30 fps.`
                : base
                  ? `Revise the supplied plan per brief. Return the complete plan with the same materials, ${planDuration(base)} frames at 30 fps.`
                  : "Plan a portrait video using both screenshot IDs, exactly 300 frames at 30 fps.",
              graphic
                ? "Use 1–10 positive-length scenes with up to 20 actions each."
                : "Use 2–10 positive-length scenes with up to 20 actions each.",
              graphic
                ? "Scene-relative startFrame inclusive, endFrame exclusive. Leave actions empty unless needed."
                : "Scene-relative startFrame inclusive, endFrame exclusive. Only target visible elements. area x,y,width,height are image fractions from 0 to 1.",
              ...(graphic
                ? [
                    "For free composition use template blank with empty title and subtitle. Only create/change layers via edit_object. For conversations use chat with changes.dialogue, one Name: message per line, up to 2 speakers, 60 messages and 4000 characters. For new chats set changes.statusLanguage to en, ru or pl matching video language. Keep existing status language unless asked to change. theme dark/light/glass, typing and emojiMotion boolean, flip swaps sides. Kinds: chat, text, rect, circle, line, icon, face (expression smile/wink/love/wow/cool/laugh/sad/sleep or one emoji in emoji), record (vinyl), player (retro player with equalizer and progress, text track name, color accent, playAt start, skin silver/night/berry, bars 6–48). motion none/move/grow/rotate/pulse/type/float/swing, rhythm bounce/shake/glow/none. keys: 1–32 complete keyframes with strictly increasing at (% of layer time), x,y,width,height,color,opacity,angle,size and optional emoji or expression. keyCurve linear/smooth. Edit keys directly for position changes. Independent entrance and exit fade/zoom/pop/left/right/top/bottom/blur, fadeIn and fadeOut default 15 each for transitions, sum <=100, curve linear/smooth/soft. accent none/sparkles/rays/halo, accentColor #RRGGBB, intensity 0–100, speed 0.25–3. Keep >=10% of width and height visible, negative x,y allowed. Use percentages for start,end,fadeIn,fadeOut,x,y,width,height. Batch edits in one reply. Omit layers in final JSON, server applies them by sceneId. Preserve IDs of scenes with layers. For impossible requests call unsupported_request with an explanation in the language of the brief.",
                  ]
                : []),
              ...(newGraphics
                ? [
                    `For new videos call edit_object with operation add, kind and changes, no objectId. Background belongs only in final graphic.background. Use scene IDs in order: ${availableIds.join(", ")}. Match edit_object and effect_* sceneId to final scene id. Only retry failed calls. effect_* durationInFrames means full scene length, e.g. startFrame 0, endFrame 10, durationInFrames 60. For changing emoji use separate face scenes with different expressions and backgrounds. For beats use motion pulse and integer repeat 1–20. For dimming use fadeIn and fadeOut (sum <=100). For final typing use text with motion type. x,y mark the top left corner.`,
                  ]
                : []),
              ...(requireChat ? [chatInstruction] : []),
              ...(standaloneChat
                ? [
                    "Create exactly one chat. Cutroom handles scene timing and background. Choose a readable accent color for the outgoing bubbles.",
                  ]
                : []),
              ...(wantsFaces
                ? [
                    "Use edit_object to add face layers. For changing faces vary smile/wink/love/wow across scenes. For typing add a final text layer with motion type. No chat or empty scenes.",
                  ]
                : []),
              ...Object.entries(catalog.examples).map(
                ([kind, effect]) => `${kind}: ${effect}`,
              ),
              ...(tools
                ? [
                    "Batch effect_* calls to select and validate new or changed effects. Use returned actions in the final plan, preserving typing ref on revisions. Return only JSON with key scenes.",
                  ]
                : []),
              graphic
                ? "For type_text supply text and frame area. For click specify a point."
                : "For type_text use exact brief text and field area. For click use a small area over the target. For a screen change finish the click on the last scene frame and use the next screen in the next scene.",
              "For move_cursor set area null and path to 2–8 points (x,y image fractions) including start and finish. Otherwise omit path.",
              graphic
                ? "For reveal supply a frame area and count 2–24."
                : "For reveal select existing elements top to bottom, with area and count 2–24. Never invent elements.",
              base
                ? "Preserve existing type_text ref, set new typing ref to null, otherwise omit ref. Preserve all unrelated effect settings including enabled and cursorColor. Reorder scenes together with actions. Return cursorColor for every action as original #RRGGBB unless changed, null if absent or explicitly reset. Disabled effects may have incomplete settings."
                : "Set enabled: true for all actions.",
              "Set unused text and count to null. area may be null for move_cursor, fade_in and untargeted zoom.",
              "Do not replace typing, clicks or reveals with outlines. Avoid unnecessary outlines and dimming.",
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
        ...(forceObjects &&
        (standaloneChat || requestedMissingChat) &&
        tools &&
        !hasConversation()
          ? {
              tools: [
                {
                  functionDeclarations: [
                    {
                      name: "edit_object",
                      description:
                        "Add an animated messenger conversation with inline emoji. Supply actual newline-separated Name: message lines.",
                      parametersJsonSchema: addConversationSchema,
                    },
                  ],
                },
              ],
            }
          : {}),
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
      if (response.status === 429) throw new GenerationError({ code: "limit" });
      if (response.status === 401 || response.status === 403)
        throw new GenerationError({ code: "access" });
      if (response.status === 404)
        throw new GenerationError({ code: "model", params: { model } });
      if (response.status === 400) {
        const body = await response.json().catch(() => null);
        if (
          Array.isArray(body?.error?.details) &&
          body.error.details.some(
            (detail: { reason?: unknown } | null) =>
              detail?.reason === "API_KEY_INVALID",
          )
        )
          throw new GenerationError({ code: "rejected" });
        throw new GenerationError({ code: "request" });
      }
      if (!response.ok)
        throw new GenerationError({
          code: "unavailable",
          params: { status: response.status },
        });
      const parsed = responseSchema.safeParse(await response.json());
      if (!parsed.success) throw new GenerationError({ code: "incomplete" });
      return parsed.data.candidates[0].content.parts;
    }

    const wantsPlayer =
      graphic &&
      /пле[йе]?р|проигрывател|(?:retro|audio|music).?player|winamp/i.test(
        brief,
      );
    const alreadyHasPlayer = [...sceneLayers.values()].some((layers) =>
      layers.some((l) => l.kind === "player"),
    );
    const objectRequest =
      graphic &&
      (sceneLayers.size > 0 ||
        wantsPlayer ||
        wantsChat ||
        /\b(messages?|smileys?|emojis?|emoticons?|vinyl|records?|sparkles?|rays?|shapes?|rectangles?|circles?|layers?|objects?|animations?|animate|icons?|text|lines?|squares?|faces?)\b|сообщени|смайл|эмодз|пластинк|искр|лучи|фигур|прямоугольник|круг|сло[йя]|объект|анимаци|иконк|знач[оа]к/i.test(
          brief,
        ));
    let requestedMissingChat = false;
    let responseParts = await generate(
      !tools || (graphic && !namedTools.length && !objectRequest),
      true,
      false,
      !!tools && (wantsFaces || standaloneChat) && !namedTools.length,
    );
    let hasToolResponses = false;
    if (tools) {
      let remainingCalls = 32;

      async function retryChat() {
        if (requestedMissingChat)
          throw new GenerationError({ code: "conversation" });
        requestedMissingChat = true;
        contents.at(-1)?.parts.push({
          text:
            "The required conversation is missing. Add only the missing chat layer now, reusing an existing scene ID if available. Do not repeat successful edits. " +
            chatInstruction,
        });
        return generate(false, false, false, true);
      }
      const pendingEdits: string[] = [];
      const repairFailure: Failure = { code: "layer" };
      for (let round = 0; round < 4; round++) {
        const calls = responseParts.flatMap((part) =>
          part.functionCall ? [part.functionCall] : [],
        );
        const repairing = pendingEdits.length > 0;
        if (repairing && calls.length !== pendingEdits.length)
          throw new GenerationError(repairFailure);
        if (!calls.length) {
          if (requireChat && !hasConversation()) {
            responseParts = await retryChat();
            continue;
          }
          break;
        }
        remainingCalls -= calls.length;
        if (round === 3 || remainingCalls < 0)
          throw new GenerationError({ code: "calls" });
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
          // Gemini may double-escape line breaks inside a tool argument.
          if (
            name === "edit_object" &&
            input.changes &&
            typeof input.changes === "object" &&
            "dialogue" in input.changes &&
            typeof input.changes.dialogue === "string"
          ) {
            input.changes = {
              ...input.changes,
              dialogue: input.changes.dialogue.replace(
                /(?:\\r)?\\n(?=[^:\\\n]{1,32}:)/g,
                "\n",
              ),
            };
          }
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
              if (result.error === "PROJECT_UNAVAILABLE")
                throw new GenerationError({ code: "project" });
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
                        "Correct only failed edit_object calls. Keep original sceneId and operation. Never repeat successful calls.",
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
        if (requireChat && !hasConversation()) {
          responseParts = await retryChat();
          continue;
        }
        // The MCP result already contains everything a single conversation
        // needs. Do not ask the model to reconstruct its IDs or frame count.
        if (standaloneChat && !namedTools.length && sceneLayers.size === 1) {
          const [[id, layers]] = sceneLayers;
          if (layers.length === 1 && layers[0].kind === "chat") {
            return {
              scenes: [
                {
                  id,
                  materialId: null,
                  durationInFrames: projectVideo.durationInFrames,
                  actions: [],
                  graphic: {
                    template: "blank",
                    title: "",
                    subtitle: "",
                    placement: "center",
                    background:
                      layers[0].theme === "light" ? "#dce4ef" : "#0b1020",
                    layers,
                  },
                },
              ],
            };
          }
        }
        responseParts = await generate(true, false, validated);
        if (validated) break;
      }
    }
    if (requireChat && !hasConversation())
      throw new GenerationError({ code: "conversation" });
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
            return "Include every scene with layers.";
          if (
            requireChat &&
            scenes.some(
              (scene) =>
                scene.graphic.template === "blank" &&
                !sceneLayers.get(scene.id)?.length &&
                !scene.actions.length,
            )
          )
            return "Remove empty background-only scenes and use their frames for the conversation.";
          return planIssue({ scenes }, [], true, englishValidation);
        }
        return schema.safeParse(value).success
          ? null
          : "Invalid plan structure.";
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
              ? "Expected JSON."
              : error instanceof Error
                ? error.message
                : "";
          contents.at(-1)?.parts.push({
            text: `Return only a corrected 300-frame plan. ${detail} Include these scene IDs with layers: ${[...sceneLayers.keys()].join(", ")}. For untitled scenes use template blank, empty title and subtitle. No layers or new calls.`,
          });
        }
        proposal = parsePlan(await generate(true, false, true));
        if (hasToolResponses && checkProposal(proposal))
          throw new GenerationError({ code: "duration" });
      }
      if (graphic) {
        const parsed = (base ? graphicRevision : graphicPlan).parse(proposal);
        if (
          [...sceneLayers.keys()].some(
            (id) => !parsed.scenes.some((scene) => scene.id === id),
          )
        )
          throw new GenerationError({ code: "mapping" });
        if (
          wantsFaces &&
          ![...sceneLayers.values()].some((layers) =>
            layers.some((l) => l.kind === "face"),
          )
        )
          throw new GenerationError({ code: "faces" });
        if (
          wantsPlayer &&
          !alreadyHasPlayer &&
          ![...sceneLayers.values()].some((layers) =>
            layers.some((layer) => layer.kind === "player"),
          )
        )
          throw new GenerationError({ code: "player" });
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
      throw new GenerationError({ code: "plan" });
    }
  };
}
