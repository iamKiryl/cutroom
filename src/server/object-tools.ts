import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { englishValidation } from "../i18n/validation.ts";
import { animatedFields } from "../video/keyframes.ts";
import {
  createLayer,
  type Layer,
  layerIssue,
  layerSchema,
} from "../video/layers.ts";
import { openSavedPlan, type VideoPlan } from "../video/project-plan.ts";

const changes = layerSchema
  .omit({ id: true, kind: true, assetId: true, locked: true, group: true })
  .partial();
export const objectResult = z.strictObject({
  sceneId: z.uuid(),
  layers: z.array(layerSchema).max(30),
});
export function registerObjectTools(
  server: McpServer,
  authorize: () => void,
  base?: VideoPlan,
) {
  const state = new Map<string, Layer[]>();
  if (base)
    for (const scene of openSavedPlan(base).scenes) {
      if (scene.id && scene.graphic)
        state.set(scene.id, scene.graphic.layers ?? []);
    }
  const failure = (text: string) => ({
    isError: true,
    content: [{ type: "text" as const, text }],
  });
  server.registerTool(
    "edit_object",
    {
      description:
        "Edit a graphic scene layer. add requires kind, update/remove require objectId. Only include changed fields in changes. Without keys, edits apply to all keyframes. Use player for track text, skin, playAt and bars, record for rotating vinyl (repeat controls turns), face for expression or one literal emoji. For a conversation add kind chat. Supply changes.dialogue as Name: message lines with inline emoji, up to two speakers. Set changes.typing and changes.emojiMotion for built-in animation, changes.statusLanguage for status text (en/ru/pl). Position and time are percentages. Reuse scene UUID in the final plan.",
      inputSchema: z.strictObject({
        sceneId: z.uuid(),
        operation: z.enum(["add", "update", "remove"]),
        objectId: z.uuid().optional(),
        kind: z
          .enum([
            "text",
            "rect",
            "circle",
            "line",
            "icon",
            "chat",
            "player",
            "face",
            "record",
          ])
          .optional(),
        changes: changes.optional(),
      }),
    },
    ({ sceneId, operation, objectId, kind, changes }) => {
      try {
        authorize();
      } catch {
        return failure("PROJECT_UNAVAILABLE");
      }
      // A literal emoji takes precedence over any expression Gemini also sent.
      if (changes?.emoji && changes.expression) delete changes.expression;
      const layers = state.get(sceneId) ?? [];
      let next: Layer[];
      if (operation === "add") {
        if (!kind || objectId || layers.length >= 30)
          return failure("Specify kind. Limit: 30 layers.");
        if (kind === "chat" && !changes?.dialogue?.trim())
          return failure(
            "Provide changes.dialogue with one Name: message per line.",
          );
        next = [...layers, { ...createLayer(kind), ...changes }];
      } else {
        const target = layers.find((l) => l.id === objectId);
        if (!target || target.locked || kind)
          return failure("Choose an available layer in this scene.");
        if (operation === "update" && !Object.keys(changes ?? {}).length)
          return failure("Specify changes.");
        const updated = { ...target, ...changes };
        if (changes?.expression && !changes.emoji) updated.emoji = undefined;
        if (target.keys && changes && !changes.keys) {
          const fields = Object.fromEntries(
            animatedFields
              .filter((k) => k in changes)
              .map((k) => [k, updated[k]]),
          );
          if (changes.expression) fields.emoji = updated.emoji;
          updated.keys = target.keys.map((key) => ({ ...key, ...fields }));
        }
        next =
          operation === "remove"
            ? layers.filter((l) => l !== target)
            : layers.map((l) => (l === target ? updated : l));
      }
      const issue = layerIssue(next, englishValidation);
      if (issue) return failure(issue);
      state.set(sceneId, next);
      return { content: [], structuredContent: { sceneId, layers: next } };
    },
  );
  server.registerTool(
    "unsupported_request",
    {
      description:
        "Explain why an object or action is unsupported and suggest an alternative in the language of the brief.",
      inputSchema: z.strictObject({ reason: z.string().min(1).max(350) }),
    },
    ({ reason }) => {
      try {
        authorize();
      } catch {
        return failure("PROJECT_UNAVAILABLE");
      }
      return { content: [], structuredContent: { unsupported: reason } };
    },
  );
}
