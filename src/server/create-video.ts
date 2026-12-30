import type { DatabaseSync } from "node:sqlite";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import type { VideoAttempt, VideoVersion } from "../projects/types.ts";
import { editPlan, planDuration, planIssue } from "../video/project-plan.ts";
import { videoPlanSchema } from "../video/project-schema.ts";
import { GenerationError } from "./gemini.ts";
import { validLayerAssets } from "./materials.ts";
import { writeTransaction } from "./transaction.ts";
import { insertVersion } from "./versions.ts";

type ToolContext = {
  db: DatabaseSync;
  projectId: string;
  attempt: VideoAttempt;
  authorize: () => unknown;
  base?: VideoVersion;
};

export async function callCreateVideo(
  { db, projectId, attempt, authorize, base }: ToolContext,
  proposal: unknown,
) {
  const parsed = videoPlanSchema.safeParse(proposal);
  const format = attempt.format ?? base?.plan.format ?? "9:16";
  if (!parsed.success) throw new GenerationError({ code: "plan" });
  if (parsed.data.format && parsed.data.format !== format)
    throw new GenerationError({ code: "format" });
  if (attempt.format) parsed.data.format = format;
  const server = new McpServer({ name: "cutroom", version: "1.0.0" });
  const client = new Client({ name: "cutroom-chat", version: "1.0.0" });
  const toolName = base ? "revise_video" : "create_video";
  server.registerTool(
    toolName,
    {
      description:
        "Validate and save the complete video plan as a project version.",
      inputSchema: videoPlanSchema,
    },
    (plan) => {
      if (base?.plan.audio && !plan.audio) plan.audio = base.plan.audio;
      try {
        authorize();
      } catch {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: "denied",
            },
          ],
        };
      }
      const belongsToProject = db.prepare(
        "SELECT 1 FROM materials WHERE project_id = ? AND id = ? AND mime LIKE 'image/%'",
      );
      if (
        !validLayerAssets(db, projectId, plan) ||
        attempt.materialIds.some(
          (id) => !belongsToProject.get(projectId, id),
        ) ||
        planIssue(editPlan(plan), attempt.materialIds, !base) ||
        (base && planDuration(base.plan) !== planDuration(plan))
      ) {
        return {
          isError: true,
          content: [{ type: "text", text: "plan" }],
        };
      }

      if (!base) {
        for (const scene of plan.scenes) {
          if ("actions" in scene)
            for (const action of scene.actions) {
              if (action.kind === "type_text") action.typingStyle = {};
            }
        }
      }
      const saved = writeTransaction(db, () => {
        const result = db
          .prepare(`
          UPDATE video_attempts SET status = 'succeeded', plan = ?
          WHERE project_id = ? AND submission_id = ? AND status = 'pending' AND deadline > ?
        `)
          .run(
            JSON.stringify(plan),
            projectId,
            attempt.submissionId,
            Date.now(),
          );
        if (result.changes === 1)
          insertVersion(db, projectId, {
            id: attempt.submissionId,
            revision: base ? base.revision + 1 : 0,
            materialIds: attempt.materialIds,
            parentId: base?.id ?? null,
            source: base ? "revision" : "generated",
            plan,
          });
        return result;
      });
      if (saved.changes !== 1) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: "timeout",
            },
          ],
        };
      }
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ videoId: attempt.submissionId }),
          },
        ],
        structuredContent: { videoId: attempt.submissionId },
      };
    },
  );
  const [caller, handler] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(handler);
    await client.connect(caller);
    const result = await client.callTool({
      name: toolName,
      arguments: parsed.data,
    });
    if (result.isError) {
      const first = Array.isArray(result.content)
        ? result.content[0]
        : undefined;
      const code = first?.type === "text" ? first.text : undefined;
      throw new GenerationError({
        code:
          code === "timeout" || code === "plan" || code === "denied"
            ? code
            : "declined",
      });
    }
  } finally {
    await Promise.allSettled([client.close(), server.close()]);
  }
}
