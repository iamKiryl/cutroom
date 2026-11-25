import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { VideoAttempt } from "../projects/types.ts";
import {
  type ProjectVideo,
  planIssue,
  type VideoPlan,
} from "../video/project-plan.ts";
import { editablePlanSchema } from "../video/project-schema.ts";
import { writeTransaction } from "./transaction.ts";

export function createVideoTables(db: DatabaseSync) {
  writeTransaction(db, () =>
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
  `),
  );
}

export function readAttempt(
  db: DatabaseSync,
  projectId: string,
  submissionId: string,
) {
  const row = db
    .prepare(`
    SELECT submission_id AS submissionId, brief, material_ids AS materialIds, status, error
    FROM video_attempts WHERE project_id = ? AND submission_id = ?
  `)
    .get(projectId, submissionId) as
    | (Omit<VideoAttempt, "materialIds"> & { materialIds: string })
    | undefined;
  return (
    row && {
      ...row,
      materialIds: JSON.parse(row.materialIds) as [string, string],
    }
  );
}

export function expireAttempts(db: DatabaseSync, projectId: string) {
  db.prepare(`
    UPDATE video_attempts SET status = 'failed', error = 'Время ожидания Gemini истекло. Повторите попытку.'
    WHERE project_id = ? AND status = 'pending' AND deadline <= ?
  `).run(projectId, Date.now());
}

export function readVideoState(db: DatabaseSync, projectId: string) {
  expireAttempts(db, projectId);
  const attempts = db
    .prepare(`
    SELECT submission_id AS submissionId, brief, material_ids AS materialIds, status, error
    FROM video_attempts WHERE project_id = ? ORDER BY rowid
  `)
    .all(projectId) as (Omit<VideoAttempt, "materialIds"> & {
    materialIds: string;
  })[];
  const saved = currentVideo(db, projectId);
  return {
    attempts: attempts.map((row) => ({
      ...row,
      materialIds: JSON.parse(row.materialIds) as [string, string],
    })),
    video: saved
      ? ({
          id: saved.id,
          revision: saved.revision,
          plan: JSON.parse(saved.plan) as VideoPlan,
        } satisfies ProjectVideo)
      : null,
  };
}

function currentVideo(db: DatabaseSync, projectId: string) {
  return db
    .prepare(`
    SELECT a.submission_id AS id, COALESCE(e.plan, a.plan) AS plan,
           COALESCE(e.revision, 0) AS revision, a.material_ids AS materialIds
    FROM video_attempts a
    LEFT JOIN video_edits e ON (e.project_id, e.submission_id) = (a.project_id, a.submission_id)
    WHERE a.project_id = ? AND a.status = 'succeeded'
    ORDER BY a.rowid DESC LIMIT 1
  `)
    .get(projectId) as
    | { id: string; plan: string; revision: number; materialIds: string }
    | undefined;
}

const videoEdit = z.strictObject({
  videoId: z.uuid(),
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
    return { status: 400, body: { error: "Некорректный монтажный план." } };
  const { videoId, revision, plan } = parsed.data;
  return writeTransaction(db, () => {
    const saved = currentVideo(db, projectId);
    if (!saved || saved.id !== videoId || saved.revision !== revision)
      return {
        status: 409,
        body: {
          error: "Ролик изменился. Обновите страницу перед сохранением.",
        },
      };
    const issue = planIssue(plan, JSON.parse(saved.materialIds) as string[]);
    if (issue) return { status: 400, body: { error: issue } };
    db.prepare(`
      INSERT INTO video_edits(project_id, submission_id, revision, plan) VALUES (?, ?, ?, ?)
      ON CONFLICT(project_id, submission_id) DO UPDATE SET revision = excluded.revision, plan = excluded.plan
    `).run(projectId, videoId, revision + 1, JSON.stringify(plan));
    const result: ProjectVideo = { id: videoId, revision: revision + 1, plan };
    return { status: 200, body: result };
  });
}
