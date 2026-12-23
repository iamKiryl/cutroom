import { type FormEvent, useCallback, useLayoutEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, errorMessage, json, useResource } from "./api";
import { Link, navigate, Skeleton } from "./navigation";
import type { ProjectCard, Viewer } from "./types";

export function Gallery({
  entry,
  cache,
  viewer,
  askLogin,
}: {
  entry: { scroll: number };
  cache: Map<string, ProjectCard[]>;
  viewer: Viewer | null;
  askLogin: (action: "mine" | "create") => void;
}) {
  const { t } = useTranslation("common");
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
  const { data: result, error, retry } = useResource(load);

  const data = result ?? (error ? undefined : cache.get(filter));
  useLayoutEffect(() => {
    if (result) cache.set(filter, result);
    if (error) cache.delete(filter);
  }, [result, filter, cache, error]);
  useLayoutEffect(() => {
    if (data && entry.scroll) window.scrollTo(0, entry.scroll);
  }, [entry, data]);
  const [failure, setFailure] = useState<Error>();
  const [pending, setPending] = useState(false);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = new FormData(event.currentTarget).get("title");
    setPending(true);
    setFailure(undefined);
    try {
      const result = await api<{ id: string }>(
        "/projects",
        json("POST", { title }),
      );
      cache.delete("mine");
      navigate(`/projects/${result.id}`, true);
    } catch (error) {
      setFailure(error instanceof Error ? error : new Error());
      setPending(false);
    }
  }

  return (
    <main className="shell">
      <div className="page-heading">
        <h1>{t("projects")}</h1>
        {viewer ? (
          <Link
            className="button primary"
            href={filter === "mine" ? "/?filter=mine&new=1" : "/?new=1"}
          >
            {t("newProject")}
          </Link>
        ) : (
          <button
            className="primary"
            type="button"
            onClick={() => askLogin("create")}
          >
            {t("newProject")}
          </button>
        )}
      </div>
      <nav className="filters" aria-label={t("filter")}>
        <Link href="/" aria-current={filter === "all" ? "page" : undefined}>
          {t("all")}
        </Link>
        {viewer ? (
          <Link
            href="/?filter=mine"
            aria-current={filter === "mine" ? "page" : undefined}
          >
            {t("mine")}
          </Link>
        ) : (
          <button type="button" onClick={() => askLogin("mine")}>
            {t("mine")}
          </button>
        )}
      </nav>
      {creating && (
        <form className="panel editor" onSubmit={create}>
          <label>
            {t("title")}
            <input name="title" required maxLength={100} />
          </label>
          <button type="submit" className="primary" disabled={pending}>
            {t("create")}
          </button>
          {failure && <p role="alert">{errorMessage(failure)}</p>}
        </form>
      )}
      {error && (
        <p role="alert">
          {errorMessage(error)}{" "}
          <button type="button" onClick={retry}>
            {t("retry")}
          </button>
        </p>
      )}
      {!data && !error && <Skeleton cards />}
      {data?.length === 0 && <p className="muted">{t("empty")}</p>}
      <div className="gallery">
        {data?.map((project) => (
          <Link
            className="project-card"
            key={project.id}
            href={`/projects/${project.id}`}
          >
            <div className="project-cover">
              {project.coverUrl ? (
                <img src={project.coverUrl} alt="" />
              ) : (
                <span>{t("draft")}</span>
              )}
            </div>
            <div className="card-text">
              <h2>{project.title}</h2>
              <p>{project.author}</p>
            </div>
          </Link>
        ))}
      </div>
    </main>
  );
}
