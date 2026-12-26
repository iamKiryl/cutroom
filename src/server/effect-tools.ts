import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { englishValidation } from "../i18n/validation.ts";
import { effectKinds } from "../video/project-effects.ts";
import type { VideoPlan } from "../video/project-plan.ts";
import { type Action, actionIssue } from "../video/project-plan.ts";
import { actionSchema } from "../video/project-schema.ts";
import { registerObjectTools } from "./object-tools.ts";

const common = actionSchema.pick({ startFrame: true, endFrame: true }).extend({
  materialId: z.string(),
  durationInFrames: z.number().int().positive(),
});
const { area, text, count, path, cursorColor } = actionSchema.shape;
const schemas = {
  outline: common.extend({ area: area.unwrap() }),
  zoom: common.extend({ area: area.optional() }),
  type_text: common.extend({ area: area.unwrap(), text: text.unwrap() }),
  click: common.extend({ area: area.unwrap() }),
  move_cursor: common.extend({ path: path.unwrap(), cursorColor }),
  reveal: common.extend({ area: area.unwrap(), count: count.unwrap() }),
  fade_in: common,
};

export type EffectTools = {
  declarations: {
    name: string;
    description?: string;
    parametersJsonSchema: unknown;
  }[];
  call: (
    name: string,
    args: Record<string, unknown>,
  ) => Promise<Record<string, unknown>>;
};

export async function withEffectTools<T>(
  authorize: () => void,
  materialAllowed: (id: string) => boolean,
  use: (tools: EffectTools) => Promise<T>,
  graphic = false,
  base?: VideoPlan,
) {
  const server = new McpServer({ name: "cutroom-effects", version: "1.0.0" });
  const client = new Client({ name: "cutroom-chat", version: "1.0.0" });
  if (graphic) registerObjectTools(server, authorize, base);
  for (const kind of effectKinds) {
    const { materialId: material, ...shape } = schemas[kind].shape;
    server.registerTool(
      `effect_${kind}`,
      {
        inputSchema: graphic
          ? z.strictObject({ ...shape, sceneId: z.uuid() })
          : schemas[kind],
        description: `Apply ${kind}. Scene-relative frames, normalized coordinates from 0 to 1.`,
      },
      (
        input: Pick<Action, "startFrame" | "endFrame"> &
          Partial<
            Pick<Action, "area" | "text" | "count" | "path" | "cursorColor">
          > & {
            durationInFrames: number;
            materialId?: string;
            sceneId?: string;
          },
      ) => {
        const error = (text: string) => ({
          isError: true,
          content: [{ type: "text" as const, text }],
        });
        try {
          authorize();
          if (input.materialId && !materialAllowed(input.materialId))
            return error("Material unavailable.");
        } catch {
          return error("PROJECT_UNAVAILABLE");
        }
        const {
          durationInFrames,
          materialId: _materialId,
          sceneId: _sceneId,
          ...params
        } = input;
        const action: Action = {
          area: null,
          text: null,
          count: null,
          ...params,
          enabled: true,
          kind,
        };
        const issue = actionIssue(
          action,
          durationInFrames,
          0,
          englishValidation,
        );
        if (issue) return error(issue);
        return { content: [], structuredContent: { action } };
      },
    );
  }
  const [caller, handler] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(handler);
    await client.connect(caller);
    const { tools } = await client.listTools();
    return await use({
      declarations: tools.map(({ name, description, inputSchema }) => ({
        name,
        description,
        parametersJsonSchema: inputSchema,
      })),
      async call(name, args) {
        if (!tools.some((tool) => tool.name === name))
          return { error: "Unknown tool." };
        const result = await client.callTool({ name, arguments: args });
        if (
          !result.isError &&
          result.structuredContent &&
          typeof result.structuredContent === "object"
        )
          return result.structuredContent as Record<string, unknown>;
        const part = Array.isArray(result.content)
          ? result.content[0]
          : undefined;
        return {
          error: part?.type === "text" ? part.text : "Could not create effect.",
        };
      },
    });
  } finally {
    await Promise.allSettled([client.close(), server.close()]);
  }
}
