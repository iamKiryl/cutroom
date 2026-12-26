import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { frameFormat } from "../video/project-schema.ts";
import { callCreateVideo } from "./create-video.ts";
import { withEffectTools } from "./effect-tools.ts";
import {
  createGeminiPlanner,
  GenerationError,
  type SourceImage,
  type VideoPlanner,
} from "./gemini.ts";
import { writeTransaction } from "./transaction.ts";
import { readVersion } from "./versions.ts";
import { expireAttempts, readAttempt } from "./video-store.ts";

const requestFields = {
  brief: z.string().trim().min(1).max(2000),
  submissionId: z.uuid(),
};
const submission = z.union([
  z.strictObject({
    ...requestFields,
    materialIds: z.tuple([z.uuid(), z.uuid()]).refine(([a, b]) => a !== b),
  }),
  z.strictObject({ ...requestFields, format: frameFormat }),
  z.strictObject({
    ...requestFields,
    baseVersionId: z.uuid(),
    focus: z.strictObject({ sceneId: z.uuid(), objectId: z.uuid() }).optional(),
  }),
]);

export function createVideoChat(
  db: DatabaseSync,
  {
    planner = createGeminiPlanner(),
    timeoutMs = 90_000,
  }: {
    planner?: VideoPlanner;
    timeoutMs?: number;
  } = {},
) {
  return (projectId: string, body: unknown, authorize: () => unknown) => {
    const parsed = submission.safeParse(body);
    if (!parsed.success)
      return {
        status: 400,
        body: {
          code: "brief",
          error:
            "Введите бриф до 2000 символов и выберите формат либо два разных изображения.",
        },
      };
    const { brief, submissionId } = parsed.data;
    const input = parsed.data;
    const selectImage = db.prepare(
      "SELECT id, bytes FROM materials WHERE project_id = ? AND id = ?",
    );
    const hasMaterial = db.prepare(
      "SELECT 1 FROM materials WHERE project_id = ? AND id = ?",
    );
    const deadline = Date.now() + timeoutMs;

    // Reserve before the first asynchronous operation, across requests and database connections.
    const reserved = writeTransaction(db, () => {
      expireAttempts(db, projectId);
      const previous = readAttempt(db, projectId, submissionId);
      if (previous) return { status: 200, body: previous };
      const active = db
        .prepare(
          "SELECT 1 FROM video_attempts WHERE project_id = ? AND status = 'pending'",
        )
        .get(projectId);
      if (active)
        return {
          status: 409,
          body: {
            code: "busy",
            error: "Дождитесь завершения текущей генерации.",
          },
        };
      const base =
        "baseVersionId" in input
          ? readVersion(db, projectId, input.baseVersionId)
          : undefined;
      const format = "format" in input ? input.format : base?.plan.format;
      const materialIds =
        "materialIds" in input
          ? input.materialIds
          : "format" in input
            ? []
            : base?.materialIds;
      if (!materialIds)
        return {
          status: 404,
          body: { code: "version", error: "Версия не найдена." },
        };
      const focus = "focus" in input ? input.focus : undefined;
      if (
        focus &&
        !base?.plan.scenes.some(
          (s) =>
            "graphic" in s &&
            s.id === focus.sceneId &&
            s.graphic?.layers?.some((l) => l.id === focus.objectId),
        )
      )
        return {
          status: 400,
          body: {
            code: "chooseObject",
            error: "Выберите объект текущей версии.",
          },
        };
      const images: SourceImage[] = [];
      for (const id of materialIds) {
        const image = selectImage.get(projectId, id) as SourceImage | undefined;
        if (!image)
          return {
            status: 400,
            body: {
              code: "twoImages",
              error: "Выберите два изображения из этого проекта.",
            },
          };
        images.push(image);
      }
      db.prepare(`
          INSERT INTO video_attempts(project_id, submission_id, brief, material_ids, status, deadline, request_base, request_format)
          VALUES (?, ?, ?, ?, 'pending', ?, ?, ?)
        `).run(
        projectId,
        submissionId,
        brief,
        JSON.stringify(materialIds),
        deadline,
        base?.id ?? "",
        format ?? null,
      );
      return {
        status: 202,
        body: {
          brief,
          materialIds,
          ...(format ? { format } : {}),
          submissionId,
          baseVersionId: base?.id ?? null,
          canRetry: true,
          status: "pending",
          error: null,
        } as const,
        images,
        focus,
        base,
      };
    });

    if ("images" in reserved && reserved.images) {
      const attempt = reserved.body;
      const controller = new AbortController();
      const timer = setTimeout(
        () => controller.abort(),
        Math.max(0, deadline - Date.now()),
      );
      timer.unref();
      void (async () => {
        try {
          const proposal = await withEffectTools(
            authorize,
            (id) =>
              attempt.materialIds.includes(id) &&
              Boolean(hasMaterial.get(projectId, id)),
            (tools) =>
              planner(
                reserved.focus
                  ? `Selected object ID: ${reserved.focus.objectId} in scene ${reserved.focus.sceneId}. Brief: ${brief}`
                  : brief,
                reserved.images,
                controller.signal,
                reserved.base?.plan,
                tools,
                attempt.format,
              ),
            !attempt.materialIds.length,
            reserved.base?.plan,
          );
          await callCreateVideo(
            { db, projectId, attempt, authorize, base: reserved.base },
            proposal,
          );
        } catch (error) {
          const problem = controller.signal.aborted
            ? new GenerationError({ code: "timeout" })
            : error instanceof GenerationError
              ? error
              : new GenerationError({ code: "failed" });
          db.prepare(`
            UPDATE video_attempts SET status = 'failed', error = ?, failure = ?
            WHERE project_id = ? AND submission_id = ? AND status = 'pending'
          `).run(
            problem.message,
            JSON.stringify(problem.failure ?? null),
            projectId,
            submissionId,
          );
        } finally {
          clearTimeout(timer);
        }
      })().catch(() =>
        console.error("Не удалось сохранить результат видеочата."),
      );
    }
    return { status: reserved.status, body: reserved.body };
  };
}
