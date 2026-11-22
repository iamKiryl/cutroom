import { type FormEvent, useCallback, useState } from "react";
import { api, errorMessage, json, useResource } from "./api";
import type { ProjectCard, Viewer } from "./types";

export function Gallery({
  viewer,
  askLogin,
}: {
  viewer: Viewer | null;
  askLogin: (action: "mine" | "create") => void;
}) {
  const filter =
    viewer && new URLSearchParams(location.search).get("filter") === "mine"
      ? "mine"
      : "all";
  const creating =
    viewer && new URLSearchParams(location.search).get("new") === "1";
  const load = useCallback(
    (signal: AbortSignal) =>
      api<ProjectCard[]>(`/projects?filter=${filter}`, { signal }),
    [filter],
  );
  const { data, error } = useResource(load);
  const [failure, setFailure] = useState("");
  const [pending, setPending] = useState(false);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = new FormData(event.currentTarget).get("title");
    setPending(true);
    setFailure("");
    try {
      const result = await api<{ id: string }>(
        "/projects",
        json("POST", { title }),
      );
      location.assign(`/projects/${result.id}`);
    } catch (error) {
      setFailure(errorMessage(error));
      setPending(false);
    }
  }

  return (
    <main className="shell">
      <div className="page-heading">
        <h1>Проекты</h1>
        {viewer ? (
          <a
            className="button primary"
            href={filter === "mine" ? "/?filter=mine&new=1" : "/?new=1"}
          >
            Создать проект
          </a>
        ) : (
          <button
            className="primary"
            type="button"
            onClick={() => askLogin("create")}
          >
            Создать проект
          </button>
        )}
      </div>
      <nav className="filters" aria-label="Фильтр проектов">
        <a href="/" aria-current={filter === "all" ? "page" : undefined}>
          Все
        </a>
        {viewer ? (
          <a
            href="/?filter=mine"
            aria-current={filter === "mine" ? "page" : undefined}
          >
            Мои
          </a>
        ) : (
          <button type="button" onClick={() => askLogin("mine")}>
            Мои
          </button>
        )}
      </nav>
      {creating && (
        <form className="panel editor" onSubmit={create}>
          <label>
            Название проекта
            <input name="title" required maxLength={100} />
          </label>
          <button type="submit" className="primary" disabled={pending}>
            Создать
          </button>
          {failure && <p role="alert">{failure}</p>}
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p role="status">Загрузка проектов…</p>}
      {data?.length === 0 && (
        <p className="muted">Здесь появятся ваши проекты.</p>
      )}
      <div className="gallery">
        {data?.map((project) => (
          <a
            className="project-card"
            key={project.id}
            href={`/projects/${project.id}`}
          >
            <div className="project-cover">
              {project.coverUrl ? (
                <img src={project.coverUrl} alt="" />
              ) : (
                <span>Черновик</span>
              )}
            </div>
            <div className="card-text">
              <h2>{project.title}</h2>
              <p>{project.author}</p>
            </div>
          </a>
        ))}
      </div>
    </main>
  );
}
