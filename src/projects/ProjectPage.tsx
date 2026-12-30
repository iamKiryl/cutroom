import {
  type FormEvent,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { LanguagePicker } from "../i18n/LanguagePicker";
import type { FrameFormat } from "../video/project-plan";
import { ApiError, api, errorMessage, json, useResource } from "./api";
import { FrameFormatField } from "./FrameFormatField";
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
  const { t } = useTranslation("common");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error>();
  const [status, setStatus] = useState(false);
  const path = `/workspace/${project.id}`;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setStatus(false);
    setError(undefined);
    try {
      await api(path, json("PATCH", { title: data.get("title") }));
      await update();
      setStatus(true);
    } catch (error) {
      setError(error instanceof Error ? error : new Error());
    } finally {
      setBusy(false);
    }
  }

  async function deleteProject() {
    if (!window.confirm(t("confirmDelete", { title: project.title }))) return;
    setBusy(true);
    setStatus(false);
    setError(undefined);
    try {
      await api(path, { method: "DELETE" });
      navigate("/?filter=mine", true);
    } catch (error) {
      setError(error instanceof Error ? error : new Error());
      setBusy(false);
    }
  }

  return (
    <section className="panel workspace">
      <h2>{t("editProject")}</h2>
      <form className="editor" onSubmit={submit}>
        <label>
          {t("title")}
          <input
            name="title"
            defaultValue={project.title}
            required
            maxLength={100}
          />
        </label>
        <button type="submit" disabled={busy}>
          {t("saveTitle")}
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
          {t("deleteProject")}
        </button>
      )}
      {error && <p role="alert">{errorMessage(error)}</p>}
      {status && <p role="status">{t("saved")}</p>}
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
  const { t } = useTranslation("common");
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
  const [panel, setPanel] = useState<
    "properties" | "chat" | "materials" | "versions" | "project" | ""
  >("properties");
  const [format, setFormat] = useState<FrameFormat>("9:16");
  const [help, setHelp] = useState<"tour" | "commands" | null>(null);
  const [viewing, setViewing] = useState(false);
  const [manualProjectId, setManualProjectId] = useState<string>();
  const [hasUnsavedEdit, setHasUnsavedEdit] = useState(false);
  useDraftGuard(hasUnsavedEdit);
  const [updated, setUpdated] = useState<Workspace>();
  const [shareStatus, setShareStatus] = useState(false);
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
  const [pollError, setPollError] = useState(false);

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
        if (!controller.signal.aborted) setPollError(false);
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
            setPollError(true);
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
    ...(hasEditor && !historical ? ["properties" as const] : []),
    "chat",
    "materials",
    ...(version ? ["versions" as const] : []),
    "project",
  ] as const;
  const activePanel =
    panel === "" && hasEditor
      ? ""
      : sections.some((name) => name === panel)
        ? panel
        : historical
          ? "versions"
          : "chat";
  useEffect(() => {
    if (!hasUnsavedEdit) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasUnsavedEdit]);
  useEffect(() => {
    if (!viewing) return;
    function leave(event: KeyboardEvent) {
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !document.fullscreenElement
      )
        setViewing(false);
    }
    window.addEventListener("keydown", leave);
    return () => window.removeEventListener("keydown", leave);
  }, [viewing]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareStatus(true);
    } catch {
      setShowLink(true);
    }
  }

  return (
    <main className={studio ? "studio" : "shell"} data-viewing={viewing}>
      {studio && (
        <header className="studio-bar">
          <Link href="/" className="brand" aria-label={t("projectsLink")}>
            Cutroom
          </Link>
          <h1>{project?.title}</h1>
          {hasEditor && !historical && (
            <fieldset className="mode-switch" aria-label={t("mode")}>
              <button
                type="button"
                aria-pressed={!viewing}
                onClick={() => setViewing(false)}
              >
                {t("edit")}
              </button>
              <button
                type="button"
                aria-pressed={viewing}
                onClick={() => setViewing(true)}
              >
                {t("preview")}
              </button>
            </fieldset>
          )}
          <LanguagePicker />
        </header>
      )}
      {!studio && (
        <Link className="back" href="/">
          ← {t("back")}
        </Link>
      )}
      {error && (
        <p role="alert">
          {errorMessage(error)}{" "}
          <button type="button" onClick={retry}>
            {t("retry")}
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
                    {t("copy")}
                  </button>
                )}
              </div>
              {shareStatus && <p role="status">{t("copied")}</p>}
              {showLink && (
                <label>
                  {t("link")}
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
            <nav className="studio-tabs" aria-label={t("panels")}>
              {sections.map((name) => (
                <button
                  type="button"
                  key={name}
                  data-tab={name}
                  aria-expanded={name === activePanel}
                  onClick={() =>
                    setPanel(name === activePanel && hasEditor ? "" : name)
                  }
                >
                  {t(name)}
                </button>
              ))}
              {hasEditor && !historical && (
                <button
                  type="button"
                  className="open-help"
                  aria-label={t("help")}
                  title={`${t("help")} (?)`}
                  onClick={() => setHelp("tour")}
                >
                  <span>{t("help")}</span> <kbd>?</kbd>
                </button>
              )}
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
                  help={help}
                  setHelp={setHelp}
                  openPreview={() => setViewing(true)}
                  closePanel={() => {
                    if (activePanel && activePanel !== "properties") {
                      setPanel("properties");
                      return true;
                    }
                    return false;
                  }}
                  initialFormat={format}
                  returnToEdit={() => setViewing(false)}
                  onFocusLayer={setFocus}
                  showProperties={() => setPanel("properties")}
                  viewerId={viewer?.id}
                  projectId={editing.id}
                  video={version}
                  materials={editing.materials}
                  audioAssets={editing.audioAssets ?? []}
                  refreshAssets={refresh}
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
                <h2>{t(editing ? "start" : "noVideo")}</h2>
                {editing && (
                  <div className="start-options">
                    <FrameFormatField value={format} change={setFormat} />
                    <button
                      className="primary"
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        setManualProjectId(editing.id);
                        setPanel("properties");
                      }}
                    >
                      {t("manual")}
                    </button>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        setPanel("chat");
                        requestAnimationFrame(() =>
                          document
                            .querySelector<HTMLTextAreaElement>(
                              ".project-chat textarea",
                            )
                            ?.focus(),
                        );
                      }}
                    >
                      {t("describe")}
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
                  (viewing || activePanel === "properties" || !activePanel)
                }
              >
                <div hidden={studio && activePanel !== "versions"}>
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
                <div hidden={studio && activePanel !== "project"}>
                  <ProjectEditor project={editing} update={refresh} />
                  {project.preview && (
                    <button type="button" onClick={copy}>
                      {t("copy")}
                    </button>
                  )}
                  {shareStatus && <p role="status">{t("copied")}</p>}
                  {showLink && <input readOnly value={shareUrl} />}
                </div>
                <div hidden={studio && activePanel !== "materials"}>
                  <ProjectMaterials project={editing} refresh={refresh} />
                </div>
                <div hidden={activePanel !== "chat"}>
                  {!demo && (
                    <ProjectChat
                      format={format}
                      setFormat={setFormat}
                      showFormat={hasEditor}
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
                {working && pollError && <p role="alert">{t("poll")}</p>}
              </div>
            )}
          </div>
        </>
      )}
    </main>
  );
}
