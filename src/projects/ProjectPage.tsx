import { type FormEvent, lazy, Suspense, useCallback, useState } from "react";
import { ApiError, api, errorMessage, json, useResource } from "./api";
import type { PublishedProject, Viewer, Workspace } from "./types";

const DemoPlayer = lazy(() => import("../video/DemoPlayer"));

function ProjectEditor({
  project,
  update,
}: {
  project: Workspace;
  update: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const path = `/workspace/${project.id}`;

  async function submit(
    event: FormEvent<HTMLFormElement>,
    mode: "title" | "upload",
  ) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setStatus("");
    setError("");
    try {
      if (mode === "title") {
        await api(path, json("PATCH", { title: data.get("title") }));
        setStatus("Название сохранено.");
      } else {
        await api(`${path}/materials`, { method: "POST", body: data });
        form.reset();
        setStatus("Изображения загружены.");
      }
      await update();
    } catch (error) {
      setStatus("");
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel workspace">
      <h2>Редактирование проекта</h2>
      <form className="editor" onSubmit={(event) => submit(event, "title")}>
        <label>
          Название проекта
          <input
            name="title"
            defaultValue={project.title}
            required
            maxLength={100}
          />
        </label>
        <button type="submit" disabled={busy}>
          Сохранить название
        </button>
      </form>
      <h2>Материалы</h2>
      <form className="editor" onSubmit={(event) => submit(event, "upload")}>
        <label>
          Изображения
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            name="images"
            multiple
            required
          />
        </label>
        <button type="submit" className="primary" disabled={busy}>
          Загрузить
        </button>
      </form>
      <p className="muted">
        PNG, JPEG или WebP. До двух изображений за раз, до 10 МБ каждое.
      </p>
      {error && <p role="alert">{error}</p>}
      {status && <p role="status">{status}</p>}
      {project.materials.length > 0 && (
        <ul className="materials">
          {project.materials.map((material) => (
            <li key={material.id}>
              <a href={material.url}>
                <img src={material.url} alt="" />
                {material.name}
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function ProjectPage({
  id,
  viewer,
}: {
  id: string;
  viewer: Viewer | null;
}) {
  const [updated, setUpdated] = useState<Workspace>();
  const [shareStatus, setShareStatus] = useState("");
  const [showLink, setShowLink] = useState(false);
  const load = useCallback(
    async (signal: AbortSignal) => {
      if (viewer) {
        try {
          return await api<Workspace>(`/workspace/${id}`, { signal });
        } catch (error) {
          if (
            !(error instanceof ApiError) ||
            ![401, 403, 404].includes(error.status)
          )
            throw error;
        }
      }
      return api<PublishedProject>(`/projects/${id}`, { signal });
    },
    [id, viewer],
  );
  const { data, error } = useResource(load);
  const project = updated ?? data;
  const editing = project && "materials" in project ? project : null;
  const shareUrl = new URL(`/projects/${id}`, location.origin).href;

  async function copy() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareStatus("Ссылка скопирована.");
    } catch {
      setShowLink(true);
    }
  }

  return (
    <main className="shell">
      <a className="back" href="/">
        ← Все проекты
      </a>
      {error && <p role="alert">{error}</p>}
      {!project && !error && <p role="status">Загрузка проекта…</p>}
      {project && (
        <>
          <div className="page-heading">
            <div>
              <h1>{project.title}</h1>
              <p className="muted">{project.author}</p>
            </div>
            {project.preview && (
              <button type="button" onClick={copy}>
                Скопировать ссылку
              </button>
            )}
          </div>
          {shareStatus && <p role="status">{shareStatus}</p>}
          {showLink && (
            <label>
              Ссылка на видео
              <input
                readOnly
                value={shareUrl}
                onFocus={(event) => event.currentTarget.select()}
              />
            </label>
          )}
          <div className={editing ? "project-layout" : undefined}>
            {project.preview ? (
              <Suspense fallback={<p role="status">Загрузка видео…</p>}>
                <DemoPlayer />
              </Suspense>
            ) : (
              <section className="panel empty-preview">
                <h2>Видео ещё не создано</h2>
              </section>
            )}
            {editing && (
              <ProjectEditor
                project={editing}
                update={async () =>
                  setUpdated(await api<Workspace>(`/workspace/${id}`))
                }
              />
            )}
          </div>
        </>
      )}
    </main>
  );
}
