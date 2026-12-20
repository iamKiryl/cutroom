import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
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
        "Изменить слой в графической сцене. add требует kind, update и remove требуют objectId. changes задаёт только изменяемые поля. Без keys правки свойств применяются ко всем ключевым кадрам. Переписка — kind chat, changes.dialogue в формате Имя: сообщение, по одной реплике на строку, до двух участников. Координаты и время в процентах. Для новой сцены используй один UUID здесь и в итоговом плане.",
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
        return failure("Проект недоступен.");
      }
      const layers = state.get(sceneId) ?? [];
      let next: Layer[];
      if (operation === "add") {
        if (!kind || objectId || layers.length >= 30)
          return failure("Укажите тип нового объекта. Лимит — 30 слоёв.");
        next = [...layers, { ...createLayer(kind), ...changes }];
      } else {
        const target = layers.find((l) => l.id === objectId);
        if (!target || target.locked || kind)
          return failure("Выберите доступный слой этой сцены.");
        if (operation === "update" && !Object.keys(changes ?? {}).length)
          return failure("Укажите изменения.");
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
      const issue = layerIssue(next);
      if (issue) return failure(issue);
      state.set(sceneId, next);
      return { content: [], structuredContent: { sceneId, layers: next } };
    },
  );
  server.registerTool(
    "unsupported_request",
    {
      description:
        "Сообщить, что запрошенный объект или действие собрать невозможно. Предложи поддерживаемый вариант.",
      inputSchema: z.strictObject({ reason: z.string().min(1).max(350) }),
    },
    ({ reason }) => {
      try {
        authorize();
      } catch {
        return failure("Проект недоступен.");
      }
      return { content: [], structuredContent: { unsupported: reason } };
    },
  );
}
