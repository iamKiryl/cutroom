import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api, errorMessage, json } from "./api";
import type { VideoVersion, Workspace } from "./types";

export function ProjectVersions({
  project,
  version,
  select,
  refresh,
  dirty,
}: {
  project: Workspace;
  version: VideoVersion;
  select: (id: string | null) => void;
  refresh: () => Promise<void>;
  dirty: boolean;
}) {
  const { t, i18n } = useTranslation("versions");
  const date = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: "short",
    timeStyle: "short",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error>();
  const root = `/workspace/${project.id}/versions/${version.id}`;
  const status = project.exports.find(
    ({ versionId }) => versionId === version.id,
  )?.status;
  const isPublished = project.publishedVersionId === version.id;
  const historical = project.video?.id !== version.id;

  async function act(action: "restore" | "export" | "publish") {
    setError(undefined);
    setBusy(true);
    try {
      await api(`${root}/${action}`, json("POST", {}));
      await refresh();
      if (action === "restore") select(null);
    } catch (error) {
      setError(error instanceof Error ? error : new Error());
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel workspace version-panel">
      <h2>{t("versions")}</h2>
      <label>
        {t("version")}
        <select
          value={version.id}
          disabled={busy || dirty}
          onChange={(event) => {
            const id = event.currentTarget.value;
            select(id === project.video?.id ? null : id);
            setError(undefined);
          }}
        >
          {project.versions.map((item, index) => (
            <option key={item.id} value={item.id}>
              {project.versions.length - index}. {t(item.source)} ·{" "}
              {date.format(item.createdAt)}
              {index === 0 ? t("current") : ""}
              {item.id === project.publishedVersionId ? t("published") : ""}
            </option>
          ))}
        </select>
      </label>
      {dirty && <p className="muted">{t("dirty")}</p>}
      <div className="timeline-fields">
        {historical && (
          <button
            type="button"
            disabled={busy || dirty}
            onClick={() => void act("restore")}
          >
            {t("restore")}
          </button>
        )}
        {status === "pending" && <p role="status">{t("exporting")}</p>}
        {status === "failed" && <p role="alert">{t("failed")}</p>}
        {status !== "ready" && status !== "pending" && (
          <button
            type="button"
            disabled={busy || dirty}
            onClick={() => void act("export")}
          >
            {status === "failed" ? t("retry") : t("export")}
          </button>
        )}
        {status === "ready" && (
          <>
            <a className="button" href={`/api${root}/video.mp4`} download>
              {t("download")}
            </a>
            {!isPublished && (
              <button
                className="primary"
                type="button"
                disabled={busy || dirty}
                onClick={() => void act("publish")}
              >
                {t("publish")}
              </button>
            )}
          </>
        )}
        {isPublished && <p role="status">{t("live")}</p>}
      </div>
      {error && <p role="alert">{errorMessage(error)}</p>}
    </section>
  );
}
