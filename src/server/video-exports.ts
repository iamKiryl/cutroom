import { randomUUID } from "node:crypto";
import { statSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { VideoExport } from "../projects/types.ts";
import { layerAssets } from "../video/layers.ts";
import { openSavedPlan } from "../video/project-plan.ts";
import { type RenderVideo, renderVideo } from "./render-video.ts";
import { writeTransaction } from "./transaction.ts";
import { readVersion } from "./versions.ts";

type ExportRow = VideoExport & { jobId: string };
const maxRenderTime = 30 * 60 * 1000;

export function createExportTables(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS video_exports (
      project_id TEXT NOT NULL,
      version_id TEXT NOT NULL,
      job_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('pending', 'ready', 'failed')),
      deadline INTEGER NOT NULL,
      PRIMARY KEY(project_id, version_id),
      FOREIGN KEY(project_id, version_id) REFERENCES video_versions(project_id, id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS published_videos (
      project_id TEXT PRIMARY KEY REFERENCES publications(project_id) ON DELETE CASCADE,
      version_id TEXT NOT NULL,
      FOREIGN KEY(project_id, version_id) REFERENCES video_exports(project_id, version_id)
    );
  `);
}

export function createVideoExports(
  db: DatabaseSync,
  {
    renderer = renderVideo,
    exportDirectory = resolve("data/exports"),
  }: { renderer?: RenderVideo; exportDirectory?: string } = {},
) {
  let queue = Promise.resolve();

  function expire(projectId: string) {
    db.prepare(
      "UPDATE video_exports SET status = 'failed' WHERE project_id = ? AND status = 'pending' AND deadline <= ?",
    ).run(projectId, Date.now());
  }

  function get(projectId: string, versionId: string) {
    return db
      .prepare(
        "SELECT version_id AS versionId, job_id AS jobId, status FROM video_exports WHERE project_id = ? AND version_id = ?",
      )
      .get(projectId, versionId) as ExportRow | undefined;
  }

  function hasArtifacts(folder: string) {
    return ["video.mp4", "poster.jpg"].every((name) => {
      const file = statSync(resolve(folder, name), { throwIfNoEntry: false });
      return file?.isFile() && file.size > 0;
    });
  }

  function available(job: ExportRow) {
    return (
      job.status === "ready" &&
      hasArtifacts(resolve(exportDirectory, job.jobId))
    );
  }

  function list(projectId: string) {
    expire(projectId);
    const rows = db
      .prepare(
        "SELECT version_id AS versionId, status, job_id AS jobId FROM video_exports WHERE project_id = ?",
      )
      .all(projectId) as ExportRow[];
    return rows.map(
      ({ jobId, versionId, status }): VideoExport => ({
        versionId,
        status:
          status === "ready" && !available({ jobId, versionId, status })
            ? "failed"
            : status,
      }),
    );
  }

  function published(projectId: string) {
    const row = db
      .prepare(
        "SELECT version_id AS versionId FROM published_videos WHERE project_id = ?",
      )
      .get(projectId) as { versionId: string } | undefined;
    return row?.versionId ?? null;
  }

  function publish(
    projectId: string,
    versionId: string,
    title: string,
    author: string,
  ) {
    return writeTransaction(db, () => {
      const existing = get(projectId, versionId);
      if (!existing || !available(existing)) return false;
      db.prepare(`
        INSERT INTO publications (project_id, title, author, cover_url, preview)
        VALUES (?, ?, ?, ?, 'published-video')
        ON CONFLICT(project_id) DO UPDATE SET
          title = excluded.title, author = excluded.author, cover_url = excluded.cover_url,
          preview = excluded.preview
      `).run(projectId, title, author, `/api/projects/${projectId}/poster.jpg`);
      db.prepare(`
        INSERT INTO published_videos VALUES (?, ?)
        ON CONFLICT(project_id) DO UPDATE SET version_id = excluded.version_id
      `).run(projectId, versionId);
      return true;
    });
  }

  function start(projectId: string, versionId: string) {
    const version = readVersion(db, projectId, versionId);
    if (!version) return;
    const job = writeTransaction(db, () => {
      expire(projectId);
      const existing = get(projectId, versionId);
      if (existing && (existing.status === "pending" || available(existing)))
        return { row: existing, start: false };
      const row = {
        versionId,
        jobId: randomUUID(),
        status: "pending",
      } as const;
      db.prepare(`
        INSERT INTO video_exports VALUES (?, ?, ?, 'pending', ?)
        ON CONFLICT(project_id, version_id) DO UPDATE SET
          job_id = excluded.job_id, status = excluded.status, deadline = excluded.deadline
      `).run(projectId, versionId, row.jobId, Date.now() + maxRenderTime);
      return { row, start: true, previousJobId: existing?.jobId };
    });
    const { jobId, status } = job.row;
    if (job.start) {
      if (job.previousJobId) removeFiles([job.previousJobId]);
      queue = queue
        .then(async () => {
          const folder = resolve(exportDirectory, jobId);
          try {
            const claim = db
              .prepare(`
          UPDATE video_exports SET deadline = ?
          WHERE project_id = ? AND version_id = ? AND job_id = ?
            AND status = 'pending' AND deadline > ?
        `)
              .run(
                Date.now() + maxRenderTime,
                projectId,
                versionId,
                jobId,
                Date.now(),
              );
            if (!claim.changes) return;
            const select = db.prepare(
              "SELECT id, mime, bytes FROM materials WHERE project_id = ? AND id = ?",
            );
            const images = [
              ...new Set([
                ...version.materialIds,
                ...layerAssets(version.plan),
                ...(version.plan.audio?.style === "upload"
                  ? [version.plan.audio.assetId]
                  : []),
              ]),
            ].map(
              (id) =>
                select.get(projectId, id) as
                  | Parameters<RenderVideo>[1][number]
                  | undefined,
            );
            if (!images.every((image) => image !== undefined))
              throw new Error("Отсутствует материал для экспорта.");
            await mkdir(folder, { recursive: true });
            await renderer(
              openSavedPlan(version.plan),
              images,
              folder,
              AbortSignal.timeout(maxRenderTime),
            );
            if (!hasArtifacts(folder))
              throw new Error("Экспорт не создал видео и обложку.");
            const result = db
              .prepare(`
          UPDATE video_exports SET status = 'ready'
          WHERE project_id = ? AND version_id = ? AND job_id = ? AND status = 'pending' AND deadline > ?
        `)
              .run(projectId, versionId, jobId, Date.now());
            if (result.changes) return;
          } catch (error) {
            // The queue keeps running even if a job or its database update fails.
            console.error("Не удалось экспортировать ролик.", error);
          }
          db.prepare(
            "UPDATE video_exports SET status = 'failed' WHERE project_id = ? AND version_id = ? AND job_id = ? AND status = 'pending'",
          ).run(projectId, versionId, jobId);
          await rm(folder, { recursive: true, force: true });
        })
        .catch((error) =>
          console.error("Не удалось завершить задачу экспорта.", error),
        );
    }
    return { versionId, status } satisfies VideoExport;
  }

  function artifact(
    projectId: string,
    versionId: string,
    filename: "video.mp4" | "poster.jpg",
  ) {
    const job = get(projectId, versionId);
    if (job && available(job))
      return resolve(exportDirectory, job.jobId, filename);
  }

  function removeFiles(jobIds: string[]) {
    for (const id of jobIds)
      void rm(resolve(exportDirectory, id), {
        recursive: true,
        force: true,
      }).catch((error) =>
        console.error("Не удалось удалить старый экспорт.", error),
      );
  }

  function jobs(projectId: string) {
    return (
      db
        .prepare("SELECT job_id AS id FROM video_exports WHERE project_id = ?")
        .all(projectId) as { id: string }[]
    ).map(({ id }) => id);
  }

  return { start, publish, published, list, artifact, jobs, removeFiles };
}
