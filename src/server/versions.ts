import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { VideoVersion } from "../projects/types.ts";
import type { VideoPlan } from "../video/project-plan.ts";

type VersionRow = Omit<VideoVersion, "plan" | "materialIds"> & {
  plan: string;
  materialIds: string;
};

const selectVersion = `
  SELECT id, revision, plan, material_ids AS materialIds, parent_id AS parentId,
    source, created_at AS createdAt FROM video_versions WHERE project_id = ?
`;

export function versionHistory(
  db: DatabaseSync,
  projectId: string,
): VideoVersion[] {
  return (
    db
      .prepare(`${selectVersion} ORDER BY rowid DESC`)
      .all(projectId) as VersionRow[]
  ).map((row) => ({
    ...row,
    plan: JSON.parse(row.plan) as VideoPlan,
    materialIds: JSON.parse(row.materialIds) as [string, string],
  }));
}

export function readVersion(
  db: DatabaseSync,
  projectId: string,
  id?: string,
): VideoVersion | undefined {
  const row = (
    id
      ? db.prepare(`${selectVersion} AND id = ?`).get(projectId, id)
      : db
          .prepare(`${selectVersion} ORDER BY rowid DESC LIMIT 1`)
          .get(projectId)
  ) as VersionRow | undefined;
  return (
    row && {
      ...row,
      plan: JSON.parse(row.plan) as VideoPlan,
      materialIds: JSON.parse(row.materialIds) as [string, string],
    }
  );
}

export function insertVersion(
  db: DatabaseSync,
  projectId: string,
  version: Omit<VideoVersion, "createdAt">,
) {
  db.prepare(`
    INSERT INTO video_versions (project_id, id, revision, plan, material_ids, parent_id, source, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    projectId,
    version.id,
    version.revision,
    JSON.stringify(version.plan),
    JSON.stringify(version.materialIds),
    version.parentId,
    version.source,
    Date.now(),
  );
  return { id: version.id, revision: version.revision, plan: version.plan };
}

export function createVersionTables(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS video_versions (
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      plan TEXT NOT NULL,
      material_ids TEXT NOT NULL,
      parent_id TEXT,
      source TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY(project_id, id)
    );
    CREATE TABLE IF NOT EXISTS cutroom_migrations (name TEXT PRIMARY KEY);
  `);
  const migrate = db
    .prepare(
      "INSERT OR IGNORE INTO cutroom_migrations VALUES ('video-versions')",
    )
    .run();
  if (!migrate.changes) return;
  const records = db
    .prepare(`
    SELECT a.project_id AS projectId, a.submission_id AS id, a.plan,
      a.material_ids AS materialIds, e.plan AS editedPlan, e.revision
    FROM video_attempts a
    LEFT JOIN video_edits e ON (e.project_id, e.submission_id) = (a.project_id, a.submission_id)
    WHERE a.status = 'succeeded' ORDER BY a.rowid
  `)
    .all() as {
    projectId: string;
    id: string;
    plan: string;
    materialIds: string;
    editedPlan: string | null;
    revision: number | null;
  }[];
  for (const row of records) {
    const materialIds = JSON.parse(row.materialIds) as [string, string];
    insertVersion(db, row.projectId, {
      id: row.id,
      plan: JSON.parse(row.plan),
      revision: 0,
      materialIds,
      parentId: null,
      source: "generated",
    });
    if (row.editedPlan)
      insertVersion(db, row.projectId, {
        id: randomUUID(),
        plan: JSON.parse(row.editedPlan),
        revision: row.revision ?? 1,
        materialIds,
        parentId: row.id,
        source: "edit",
      });
  }
}
