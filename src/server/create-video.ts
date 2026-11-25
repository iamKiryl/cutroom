import type { DatabaseSync } from "node:sqlite";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { VideoAttempt } from "../projects/types.ts";
import { editPlan, planIssue } from "../video/project-plan.ts";
import { videoPlanSchema } from "../video/project-schema.ts";
import { GenerationError } from "./gemini.ts";

type ToolContext = {
  db: DatabaseSync;
  projectId: string;
  attempt: VideoAttempt;
  authorize: () => unknown;
};

export async function callCreateVideo(
  { db, projectId, attempt, authorize }: ToolContext,
  proposal: unknown,
) {
  const parsed = videoPlanSchema.safeParse(proposal);
  if (!parsed.success)
    throw new GenerationError("Gemini вернул неверный монтажный план.");
  const server = new McpServer({ name: "cutroom", version: "1.0.0" });
  const client = new Client({ name: "cutroom-chat", version: "1.0.0" });
  server.registerTool(
    "create_video",
    { inputSchema: videoPlanSchema },
    (plan) => {
      try {
        authorize();
      } catch {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: "Доступ к проекту изменился. Войдите снова и повторите попытку.",
            },
          ],
        };
      }
      const belongsToProject = db.prepare(
        "SELECT 1 FROM materials WHERE project_id = ? AND id = ?",
      );
      if (
        attempt.materialIds.some(
          (id) => !belongsToProject.get(projectId, id),
        ) ||
        planIssue(editPlan(plan), attempt.materialIds, true)
      ) {
        return {
          isError: true,
          content: [
            { type: "text", text: "Gemini вернул неверный монтажный план." },
          ],
        };
      }

      // A single update commits the plan and its status together. A late reply cannot revive an expired attempt.
      const saved = db
        .prepare(`
      UPDATE video_attempts SET status = 'succeeded', plan = ?
      WHERE project_id = ? AND submission_id = ? AND status = 'pending' AND deadline > ?
    `)
        .run(JSON.stringify(plan), projectId, attempt.submissionId, Date.now());
      if (saved.changes !== 1) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: "Время ожидания Gemini истекло. Повторите попытку.",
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
      name: "create_video",
      arguments: parsed.data,
    });
    if (result.isError) {
      const first = Array.isArray(result.content)
        ? result.content[0]
        : undefined;
      throw new GenerationError(
        first?.type === "text" ? first.text : "Монтажный план отклонён.",
      );
    }
  } finally {
    await Promise.allSettled([client.close(), server.close()]);
  }
}
