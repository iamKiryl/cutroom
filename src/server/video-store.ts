import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { legacyFailure, ru } from "../i18n/generation.ts";
import { defaultValidation } from "../i18n/validation.ts";
import type { VideoAttempt } from "../projects/types.ts";
import { type ProjectVideo, planIssue } from "../video/project-plan.ts";
import { editablePlanSchema } from "../video/project-schema.ts";
import { validLayerAssets } from "./materials.ts";
import { writeTransaction } from "./transaction.ts";
import {
  createVersionTables,
  insertVersion,
  readVersion,
  versionHistory,
} from "./versions.ts";

export function createVideoTables(db: DatabaseSync) {
  writeTransaction(db, () => {
    db.exec(`
    CREATE TABLE IF NOT EXISTS video_attempts (
      project_id TEXT NOT NULL REFERENCES projects(id),
      submission_id TEXT NOT NULL,
      brief TEXT NOT NULL,
      material_ids TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('pending', 'succeeded', 'failed')),
      deadline INTEGER NOT NULL,
      error TEXT,
      plan TEXT,
      PRIMARY KEY (project_id, submission_id),
      CHECK((status = 'succeeded') = (plan IS NOT NULL))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS project_pending_video
      ON video_attempts(project_id) WHERE status = 'pending';
    DROP INDEX IF EXISTS project_active_video;
    CREATE TABLE IF NOT EXISTS video_edits (
      project_id TEXT NOT NULL,
      submission_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      plan TEXT NOT NULL,
      PRIMARY KEY (project_id, submission_id),
      FOREIGN KEY (project_id, submission_id) REFERENCES video_attempts(project_id, submission_id) ON DELETE CASCADE
    );
  `);
    const columns = db.prepare("PRAGMA table_info(video_attempts)").all();
    if (!columns.some(({ name }) => name === "request_base"))
      db.exec("ALTER TABLE video_attempts ADD COLUMN request_base TEXT");
    if (!columns.some(({ name }) => name === "request_format"))
      db.exec("ALTER TABLE video_attempts ADD COLUMN request_format TEXT");
    if (!columns.some(({ name }) => name === "failure"))
      db.exec("ALTER TABLE video_attempts ADD COLUMN failure TEXT");
    createVersionTables(db);
  });
}

// NULL denotes an older attempt whose request mode was not saved. An empty
// value denotes a known request to generate from its recorded images.
const attemptColumns = `submission_id AS submissionId, brief, material_ids AS materialIds,
  status, error, failure AS storedFailure, request_format AS format, NULLIF(request_base, '') AS baseVersionId,
  request_base IS NOT NULL AS canRetry`;
type AttemptRow = Omit<VideoAttempt, "materialIds" | "canRetry" | "failure"> & {
  materialIds: string;
  canRetry: number;
  storedFailure: string | null;
};

function viewAttempt({
  format,
  storedFailure,
  ...row
}: AttemptRow): VideoAttempt {
  return {
    ...row,
    ...(row.error
      ? {
          failure: storedFailure
            ? (JSON.parse(storedFailure) ?? undefined)
            : legacyFailure(row.error),
        }
      : {}),
    ...(format ? { format } : {}),
    materialIds: JSON.parse(row.materialIds) as string[],
    canRetry: Boolean(row.canRetry),
  };
}

export function readAttempt(
  db: DatabaseSync,
  projectId: string,
  submissionId: string,
) {
  const row = db
    .prepare(`
    SELECT ${attemptColumns}
    FROM video_attempts WHERE project_id = ? AND submission_id = ?
  `)
    .get(projectId, submissionId) as AttemptRow | undefined;
  return row && viewAttempt(row);
}

export function expireAttempts(db: DatabaseSync, projectId: string) {
  db.prepare(`
    UPDATE video_attempts SET status = 'failed', error = ?, failure = ?
    WHERE project_id = ? AND status = 'pending' AND deadline <= ?
  `).run(
    ru.timeout,
    JSON.stringify({ code: "timeout" }),
    projectId,
    Date.now(),
  );
}

export function readVideoState(db: DatabaseSync, projectId: string) {
  expireAttempts(db, projectId);
  const attempts = db
    .prepare(`
    SELECT ${attemptColumns}
    FROM video_attempts WHERE project_id = ? ORDER BY rowid
  `)
    .all(projectId) as AttemptRow[];
  const versions = versionHistory(db, projectId);
  const saved = versions[0];
  return {
    attempts: attempts.map(viewAttempt),
    versions,
    video: saved
      ? ({
          id: saved.id,
          revision: saved.revision,
          plan: saved.plan,
        } satisfies ProjectVideo)
      : null,
  };
}

const videoEdit = z.strictObject({
  videoId: z.uuid().nullable(),
  revision: z.number().int().min(0),
  plan: editablePlanSchema,
});

export function saveVideoEdit(
  db: DatabaseSync,
  projectId: string,
  body: unknown,
) {
  const parsed = videoEdit.safeParse(body);
  if (!parsed.success)
    return {
      status: 400,
      body: { code: "badPlan", error: "Некорректный монтажный план." },
    };
  const { videoId, revision, plan } = parsed.data;
  return writeTransaction(db, () => {
    expireAttempts(db, projectId);
    if (
      db
        .prepare(
          "SELECT 1 FROM video_attempts WHERE project_id = ? AND status = 'pending'",
        )
        .get(projectId)
    )
      return {
        status: 409,
        body: {
          code: "busy",
          error: "Дождитесь завершения текущей генерации.",
        },
      };
    const saved = readVersion(db, projectId);
    if ((saved?.id ?? null) !== videoId || (saved?.revision ?? 0) !== revision)
      return {
        status: 409,
        body: {
          code: "conflict",
          error: "Ролик изменился. Обновите страницу перед сохранением.",
        },
      };
    if (!validLayerAssets(db, projectId, plan))
      return {
        status: 400,
        body: { code: "asset", error: "Изображение недоступно в проекте." },
      };
    let validation: { code: string; params?: { number: number } } | undefined;
    const issue = planIssue(
      plan,
      saved?.materialIds ?? [],
      false,
      (code, params) => {
        validation = { code, params };
        return defaultValidation(code, params);
      },
    );
    if (issue)
      return {
        status: 400,
        body: { code: "badPlan", validation, error: issue },
      };
    const result = insertVersion(db, projectId, {
      materialIds: saved?.materialIds ?? [],
      id: randomUUID(),
      parentId: saved?.id ?? null,
      revision: saved ? revision + 1 : 0,
      source: "edit",
      plan,
    });
    return { status: 200, body: result };
  });
}

export function restoreVersion(
  db: DatabaseSync,
  projectId: string,
  versionId: string,
) {
  const base = readVersion(db, projectId, versionId);
  if (!base) return;
  return insertVersion(db, projectId, {
    ...base,
    id: randomUUID(),
    parentId: base.id,
    revision: base.revision + 1,
    source: "restored",
  });
}
