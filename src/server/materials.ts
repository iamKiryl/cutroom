import type { DatabaseSync } from "node:sqlite";
import { layerAssets } from "../video/layers.ts";
import type { VideoPlan } from "../video/project-plan.ts";

export function displayMaterialName(name: string) {
  // Older multipart uploads decoded browser-provided UTF-8 bytes as Latin-1.
  if (Array.from(name).some((letter) => letter.charCodeAt(0) > 255))
    return name;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(
      Buffer.from(name, "latin1"),
    );
  } catch {
    return name;
  }
}

export function validLayerAssets(
  db: DatabaseSync,
  projectId: string,
  plan: VideoPlan,
) {
  const belongs = db.prepare(
    "SELECT 1 FROM materials WHERE project_id=? AND id=?",
  );
  return layerAssets(plan).every((id) => belongs.get(projectId, id));
}
export function materialUsage(db: DatabaseSync, projectId: string) {
  const rows = db
    .prepare(`
    SELECT ref.value AS id, MAX(a.status = 'succeeded') AS saved
    FROM video_attempts AS a CROSS JOIN json_each(a.material_ids) AS ref
    WHERE a.project_id = ? AND a.status IN ('pending', 'succeeded')
    GROUP BY ref.value
    UNION ALL
    SELECT DISTINCT json_extract(layer.value,'$.assetId'), 1
    FROM video_versions AS v, json_each(v.plan, '$.scenes') AS scene,
      json_each(scene.value,'$.graphic.layers') AS layer
    WHERE v.project_id = ? AND json_extract(layer.value,'$.assetId') IS NOT NULL
  `)
    .all(projectId, projectId) as { id: string; saved: number }[];
  return new Map(
    rows.map(({ id, saved }) => [id, saved ? "saved" : "pending"] as const),
  );
}
