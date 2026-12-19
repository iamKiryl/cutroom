import {
  type FormEvent,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { ApiError, api, errorMessage, json, useResource } from "./api";
import { Link, navigate, Skeleton, useDraftGuard } from "./navigation";
import { ProjectChat } from "./ProjectChat";
import { ProjectMaterials } from "./ProjectMaterials";
import { ProjectVersions } from "./ProjectVersions";
import type { PublishedProject, Viewer, Workspace } from "./types";

const DemoPlayer = lazy(() => import("../video/DemoPlayer"));
const ProjectTimeline = lazy(() => import("./ProjectTimeline"));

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

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setStatus("");
    setError("");
    try {
      await api(path, json("PATCH", { title: data.get("title") }));
      await update();
      setStatus("Название сохранено.");
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function deleteProject() {
    if (
      !window.confirm(
        `Удалить проект «${project.title}», его материалы, ролики и историю?`,
      )
    )
      return;
    setBusy(true);
    setStatus("");
    setError("");
    try {
      await api(path, { method: "DELETE" });
      navigate("/?filter=mine", true);
    } catch (error) {
      setError(errorMessage(error));
      setBusy(false);
    }
  }

  return (
    <section className="panel workspace">
      <h2>Редактирование проекта</h2>
      <form className="editor" onSubmit={submit}>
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
      {project.preview !== "audio-player" && (
        <button
          className="danger"
          type="button"
          disabled={
            busy ||
            project.attempts.at(-1)?.status === "pending" ||
            project.exports.some(({ status }) => status === "pending")
          }
          onClick={deleteProject}
        >
          Удалить проект
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      {status && <p role="status">{status}</p>}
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
  const revisionRequest = useRef<{ submissionId: string; baseId: string }>(
    null,
  );
  const [localSave, setLocalSave] = useState<{
    id: string;
    editorKey: string;
  }>();
  const [selectedVersion, setSelectedVersion] = useState<string | null>(null);
  const [focus, setFocus] = useState<{
    sceneId: string;
    objectId: string;
    name: string;
  }>();
  const [panel, setPanel] = useState("Свойства");
  const [viewing, setViewing] = useState(false);
  const [manualProjectId, setManualProjectId] = useState<string>();
  const [hasUnsavedEdit, setHasUnsavedEdit] = useState(false);
  useDraftGuard(hasUnsavedEdit);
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
  const { data, error, retry } = useResource(load);
  const project = updated ?? data;
  const editing = project && "materials" in project ? project : null;
  const version =
    editing?.versions.find(({ id }) => id === selectedVersion) ??
    editing?.versions[0];
  const editorKey =
    localSave && localSave.id === version?.id
      ? localSave.editorKey
      : (version?.id ?? id);
  const demo = project?.preview === "audio-player";
  const publicVideo =
    project && "videoUrl" in project ? project.videoUrl : undefined;
  const shareUrl = new URL(`/projects/${id}`, location.origin).href;

  const refreshOrder = useRef(0);
  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      const order = ++refreshOrder.current;
      const workspace = await api<Workspace>(`/workspace/${id}`, { signal });
      if (!signal?.aborted && refreshOrder.current === order)
        setUpdated(workspace);
    },
    [id],
  );
  const pending = editing?.attempts.at(-1)?.status === "pending";
  const exporting = editing?.exports.some(({ status }) => status === "pending");
  const working = pending || exporting;
  const [pollError, setPollError] = useState("");

  useEffect(() => {
    const request = revisionRequest.current;
    if (!request) return;
    const result = editing?.attempts.find(
      ({ submissionId }) => submissionId === request.submissionId,
    );
    if (result?.status === "succeeded")
      setSelectedVersion((selected) =>
        selected === request.baseId ? null : selected,
      );
    if (result && result.status !== "pending") revisionRequest.current = null;
  }, [editing?.attempts]);

  useEffect(() => {
    if (!working) return;
    const controller = new AbortController();
    const timer = window.setInterval(async () => {
      try {
        await refresh(controller.signal);
        if (!controller.signal.aborted) setPollError("");
      } catch (error) {
        if (!controller.signal.aborted) {
          if (
            error instanceof ApiError &&
            [401, 403, 404].includes(error.status)
          ) {
            window.clearInterval(timer);
            setUpdated(undefined);
            retry();
          } else {
            setPollError("Не удалось обновить статус. Повторяем запрос…");
          }
        }
      }
    }, 1500);
    return () => {
      window.clearInterval(timer);
      controller.abort();
    };
  }, [working, refresh, retry]);

  const studio = !!editing && !demo;
  const hasEditor = !!version || manualProjectId === editing?.id;
  const historical = !!version && version.id !== editing?.video?.id;
  const sections = [
    ...(hasEditor && !historical ? ["Свойства"] : []),
    "Чат",
    "Материалы",
    ...(version ? ["Версии и экспорт"] : []),
    "Проект",
  ];
  const activePanel =
    panel === "" && hasEditor
      ? ""
      : sections.includes(panel)
        ? panel
        : historical
          ? "Версии и экспорт"
          : "Чат";
  useEffect(() => {
    if (!hasUnsavedEdit) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasUnsavedEdit]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareStatus("Ссылка скопирована.");
    } catch {
      setShowLink(true);
    }
  }

  return (
    <main className={studio ? "studio" : "shell"} data-viewing={viewing}>
      {studio && (
        <header className="studio-bar">
          <Link href="/" className="brand" aria-label="Cutroom · Все проекты">
            Cutroom
          </Link>
          <h1>{project?.title}</h1>
          {hasEditor && !historical && (
            <div className="mode-switch">
              <button
                type="button"
                aria-pressed={!viewing}
                onClick={() => setViewing(false)}
              >
                Монтаж
              </button>
              <button
                type="button"
                aria-pressed={viewing}
                onClick={() => setViewing(true)}
              >
                Просмотр
              </button>
            </div>
          )}
        </header>
      )}
      {!studio && (
        <Link className="back" href="/">
          ← Все проекты
        </Link>
      )}
      {error && (
        <p role="alert">
          {error}{" "}
          <button type="button" onClick={retry}>
            Повторить
          </button>
        </p>
      )}
      {!project && !error && <Skeleton />}
      {project && (
        <>
          {!studio && (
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
            </>
          )}
          {studio && !viewing && (
            <nav className="studio-tabs" aria-label="Панели редактора">
              {sections.map((name) => (
                <button
                  type="button"
                  key={name}
                  aria-expanded={name === activePanel}
                  onClick={() =>
                    setPanel(name === activePanel && hasEditor ? "" : name)
                  }
                >
                  {name}
                </button>
              ))}
            </nav>
          )}
          <div
            className={editing ? "project-layout" : undefined}
            data-panel={panel === "" && hasEditor ? "" : activePanel}
          >
            {demo ? (
              <Suspense fallback={<Skeleton />}>
                <DemoPlayer />
              </Suspense>
            ) : editing && (version || manualProjectId === editing.id) ? (
              <Suspense fallback={<Skeleton />}>
                <ProjectTimeline
                  key={editorKey}
                  viewing={viewing}
                  onFocusLayer={setFocus}
                  showProperties={() => setPanel("Свойства")}
                  viewerId={viewer?.id}
                  projectId={editing.id}
                  video={version}
                  materials={editing.materials}
                  onDirty={setHasUnsavedEdit}
                  onSaved={async (savedId) => {
                    setLocalSave({ id: savedId, editorKey });
                    await refresh();
                  }}
                  onBack={
                    version ? undefined : () => setManualProjectId(undefined)
                  }
                  readOnly={version?.id !== editing.video?.id}
                  locked={!!pending}
                />
              </Suspense>
            ) : publicVideo ? (
              <div className="preview">
                {/* Generated videos are silent. */}
                {/* biome-ignore lint/a11y/useMediaCaption: Silent composition without dialogue. */}
                <video
                  className="published-player"
                  controls
                  playsInline
                  poster={project.coverUrl ?? undefined}
                  src={publicVideo}
                />
              </div>
            ) : (
              <section className="panel empty-preview">
                <h2>Видео ещё не создано</h2>
                {editing && (
                  <div className="timeline-fields">
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        setManualProjectId(editing.id);
                        setPanel("Свойства");
                      }}
                    >
                      Собрать вручную
                    </button>
                  </div>
                )}
              </section>
            )}
            {editing && (
              <div
                className="project-tools"
                hidden={
                  studio &&
                  (viewing || activePanel === "Свойства" || !activePanel)
                }
              >
                <div hidden={studio && activePanel !== "Версии и экспорт"}>
                  {version && !demo && (
                    <ProjectVersions
                      project={editing}
                      version={version}
                      select={setSelectedVersion}
                      refresh={refresh}
                      dirty={hasUnsavedEdit}
                    />
                  )}
                </div>
                <div hidden={studio && activePanel !== "Проект"}>
                  <ProjectEditor project={editing} update={refresh} />
                  {project.preview && (
                    <button type="button" onClick={copy}>
                      Скопировать ссылку
                    </button>
                  )}
                  {shareStatus && <p role="status">{shareStatus}</p>}
                  {showLink && <input readOnly value={shareUrl} />}
                </div>
                <div hidden={studio && activePanel !== "Материалы"}>
                  <ProjectMaterials project={editing} refresh={refresh} />
                </div>
                <div hidden={activePanel !== "Чат"}>
                  {!demo && (
                    <ProjectChat
                      focus={focus}
                      project={editing}
                      refresh={refresh}
                      hasUnsavedEdit={hasUnsavedEdit}
                      version={version}
                      selectVersion={setSelectedVersion}
                      onRevision={(submissionId, baseId) => {
                        revisionRequest.current = { submissionId, baseId };
                      }}
                    />
                  )}
                </div>
                {working && pollError && <p role="alert">{pollError}</p>}
              </div>
            )}
          </div>
        </>
      )}
    </main>
  );
}
