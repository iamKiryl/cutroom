import type { DatabaseSync } from "node:sqlite";
import { layerAssets } from "../video/layers.ts";
import type { VideoPlan } from "../video/project-plan.ts";
import { wavFrames } from "../video/uploaded-audio.ts";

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
    "SELECT 1 FROM materials WHERE project_id=? AND id=? AND mime LIKE 'image/%'",
  );
  if (!layerAssets(plan).every((id) => belongs.get(projectId, id)))
    return false;
  if (plan.audio?.style !== "upload") return true;
  const row = db
    .prepare(
      "SELECT substr(bytes,1,44) AS bytes, length(bytes) AS totalBytes FROM materials WHERE project_id=? AND id=? AND mime='audio/wav'",
    )
    .get(projectId, plan.audio.assetId) as
    | { bytes: Uint8Array; totalBytes: number }
    | undefined;
  return (
    !!row &&
    wavFrames(row.bytes, 30, row.totalBytes) === plan.audio.durationFrames
  );
}
export function materialUsage(db: DatabaseSync, projectId: string) {
  const rows = db
    .prepare(`
    SELECT ref.value AS id, MAX(a.status = 'succeeded') AS saved
    FROM video_attempts AS a CROSS JOIN json_each(a.material_ids) AS ref
    WHERE a.project_id = ? AND a.status IN ('pending', 'succeeded')
    GROUP BY ref.value
    UNION ALL
    SELECT DISTINCT json_extract(plan,'$.audio.assetId'), 1 FROM video_versions WHERE project_id=? AND json_extract(plan,'$.audio.assetId') IS NOT NULL
    UNION ALL
    SELECT DISTINCT json_extract(layer.value,'$.assetId'), 1
    FROM video_versions AS v, json_each(v.plan, '$.scenes') AS scene,
      json_each(scene.value,'$.graphic.layers') AS layer
    WHERE v.project_id = ? AND json_extract(layer.value,'$.assetId') IS NOT NULL
  `)
    .all(projectId, projectId, projectId) as { id: string; saved: number }[];
  return new Map(
    rows.map(({ id, saved }) => [id, saved ? "saved" : "pending"] as const),
  );
}
