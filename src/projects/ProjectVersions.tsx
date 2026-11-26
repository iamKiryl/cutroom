import { useState } from "react";
import { api, errorMessage, json } from "./api";
import type { VideoVersion, Workspace } from "./types";

const sourceLabel = {
  generated: "Генерация",
  edit: "Ручной монтаж",
  revision: "Правка через чат",
  restored: "Восстановление",
};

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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const root = `/workspace/${project.id}/versions/${version.id}`;
  const status = project.exports.find(
    ({ versionId }) => versionId === version.id,
  )?.status;
  const isPublished = project.publishedVersionId === version.id;
  const historical = project.video?.id !== version.id;

  async function act(action: "restore" | "export" | "publish") {
    setError("");
    setBusy(true);
    try {
      await api(`${root}/${action}`, json("POST", {}));
      await refresh();
      if (action === "restore") select(null);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel workspace version-panel">
      <h2>Версии</h2>
      <label>
        Версия монтажа
        <select
          value={version.id}
          disabled={busy || dirty}
          onChange={(event) => {
            const id = event.currentTarget.value;
            select(id === project.video?.id ? null : id);
            setError("");
          }}
        >
          {project.versions.map((item, index) => (
            <option key={item.id} value={item.id}>
              {project.versions.length - index}. {sourceLabel[item.source]}
              {index === 0 ? " · текущая" : ""}
              {item.id === project.publishedVersionId ? " · опубликована" : ""}
            </option>
          ))}
        </select>
      </label>
      {dirty && (
        <p className="muted">
          Сохраните или сбросьте монтаж перед переключением версии.
        </p>
      )}
      <div className="timeline-fields">
        {historical && (
          <button
            type="button"
            disabled={busy || dirty}
            onClick={() => void act("restore")}
          >
            Сделать основой новой версии
          </button>
        )}
        {status === "pending" && <p role="status">Экспортируется MP4…</p>}
        {status === "failed" && <p role="alert">Экспорт завершился ошибкой.</p>}
        {status !== "ready" && status !== "pending" && (
          <button
            type="button"
            disabled={busy || dirty}
            onClick={() => void act("export")}
          >
            {status === "failed" ? "Повторить экспорт" : "Экспортировать MP4"}
          </button>
        )}
        {status === "ready" && (
          <>
            <a className="button" href={`/api${root}/video.mp4`} download>
              Скачать MP4
            </a>
            {!isPublished && (
              <button
                className="primary"
                type="button"
                disabled={busy || dirty}
                onClick={() => void act("publish")}
              >
                Опубликовать версию
              </button>
            )}
          </>
        )}
        {isPublished && <p role="status">Версия опубликована.</p>}
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
