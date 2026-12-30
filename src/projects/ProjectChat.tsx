import { type FormEvent, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FrameFormat } from "../video/project-plan";
import { api, errorMessage, json } from "./api";
import BriefInput from "./BriefInput";
import { appendEffect, matchingEffects } from "./effect-commands";
import { FrameFormatField } from "./FrameFormatField";
import type { VideoAttempt, VideoVersion, Workspace } from "./types";

export function ProjectChat({
  format,
  setFormat,
  showFormat,
  project,
  focus,
  refresh,
  hasUnsavedEdit,
  version,
  onRevision,
  selectVersion,
}: {
  format: FrameFormat;
  setFormat: (format: FrameFormat) => void;
  showFormat: boolean;
  project: Workspace;
  focus?: { sceneId: string; objectId: string; name: string };
  refresh: () => Promise<void>;
  hasUnsavedEdit: boolean;
  version?: VideoVersion;
  onRevision: (submissionId: string, baseId: string) => void;
  selectVersion: (id: string | null) => void;
}) {
  const { t, i18n } = useTranslation("editor");
  const latest = project.attempts.at(-1);
  const [brief, setBrief] = useState("");
  const [newVideo, setNewVideo] = useState(false);
  const base = newVideo ? undefined : version;
  const [sourceMode, setSourceMode] = useState<"graphic" | "images">();
  const graphic =
    (sourceMode ?? (project.materials.length < 2 ? "graphic" : "images")) ===
    "graphic";

  const [selection, setSelected] = useState<string[]>(
    latest?.materialIds ?? [],
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<Error>();
  const unconfirmed = useRef<{ payload: string; id: string }>(null);
  const disabled = submitting || latest?.status === "pending";
  const names = new Map(project.materials.map(({ id, name }) => [id, name]));
  const selected = selection.filter((id) => names.has(id));

  function prepareRetry(attempt: VideoAttempt) {
    setBrief(attempt.brief);
    setNewVideo(attempt.baseVersionId === null);
    setSelected(attempt.materialIds);
    setSourceMode(attempt.materialIds.length ? "images" : "graphic");
    setFormat(attempt.format ?? "9:16");
    if (attempt.baseVersionId)
      selectVersion(
        attempt.baseVersionId === project.video?.id
          ? null
          : attempt.baseVersionId,
      );
    setError(undefined);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      disabled ||
      hasUnsavedEdit ||
      (!base && !graphic && selected.length !== 2) ||
      !brief.trim()
    )
      return;
    setSubmitting(true);
    setError(undefined);
    const source = base
      ? {
          baseVersionId: base.id,
          ...(focus
            ? { focus: { sceneId: focus.sceneId, objectId: focus.objectId } }
            : {}),
        }
      : graphic
        ? { format }
        : { materialIds: selected };
    const payload = JSON.stringify({ brief, ...source });
    if (unconfirmed.current?.payload !== payload) {
      unconfirmed.current = { payload, id: crypto.randomUUID() };
    }
    try {
      await api<VideoAttempt>(
        `/workspace/${project.id}/chat`,
        json("POST", {
          brief,
          ...source,
          submissionId: unconfirmed.current.id,
        }),
      );
      if (base) onRevision(unconfirmed.current.id, base.id);
      await refresh();
      unconfirmed.current = null;
    } catch (error) {
      setError(error instanceof Error ? error : new Error());
    } finally {
      setSubmitting(false);
    }
  }

  function renderAttempt(attempt: VideoAttempt) {
    return (
      <li key={attempt.submissionId}>
        <p className="chat-brief">{attempt.brief}</p>
        <p className="muted">
          {attempt.materialIds.length
            ? attempt.materialIds
                .map((id) => names.get(id) ?? t("missing"))
                .join(" · ")
            : attempt.format && `${t("noImages")} · ${attempt.format}`}
        </p>
        {attempt.status === "pending" && <p role="status">{t("creating")}</p>}
        {attempt.status === "failed" && (
          <>
            <p role="alert">
              {attempt.failure
                ? i18n.t(attempt.failure.code, {
                    ns: "generation",
                    model: attempt.failure.params?.model ?? "",
                    status: attempt.failure.params?.status ?? "",
                  })
                : attempt.error}
            </p>
            {attempt.canRetry &&
              (attempt.baseVersionId
                ? project.versions.some(
                    ({ id }) => id === attempt.baseVersionId,
                  )
                : attempt.materialIds.every((id) => names.has(id))) && (
                <button
                  type="button"
                  disabled={disabled || hasUnsavedEdit}
                  onClick={() => prepareRetry(attempt)}
                >
                  {t("retry")}
                </button>
              )}
          </>
        )}
        {attempt.status === "succeeded" && <p role="status">{t("done")}</p>}
      </li>
    );
  }

  return (
    <section className="panel project-chat" aria-label={t("assistant")}>
      <h2>{t("assistant")}</h2>
      {latest && <ol className="chat-history">{renderAttempt(latest)}</ol>}
      {project.attempts.length > 1 && (
        <details className="editor-disclosure">
          <summary>{t("previous")}</summary>
          <ol className="chat-history">
            {project.attempts.slice(0, -1).map(renderAttempt)}
          </ol>
        </details>
      )}
      <form onSubmit={submit}>
        {version && (
          <label>
            {t("task")}
            <select
              disabled={disabled}
              value={newVideo ? "new" : "revise"}
              onChange={(event) =>
                setNewVideo(event.currentTarget.value === "new")
              }
            >
              <option value="revise">{t("revise")}</option>
              <option value="new">{t("newVideo")}</option>
            </select>
          </label>
        )}
        {!base && (
          <fieldset disabled={disabled}>
            <label>
              {t("source")}
              <select
                value={graphic ? "graphic" : "images"}
                onChange={(event) =>
                  setSourceMode(
                    event.currentTarget.value === "graphic"
                      ? "graphic"
                      : "images",
                  )
                }
              >
                <option value="graphic">{t("noImages")}</option>
                <option value="images">{t("twoImages")}</option>
              </select>
            </label>
            {graphic && showFormat && (
              <FrameFormatField value={format} change={setFormat} />
            )}
          </fieldset>
        )}
        {base ? (
          <p className="muted">
            {base.materialIds.map((id) => names.get(id)).join(" · ") ||
              base.plan.format ||
              "9:16"}
          </p>
        ) : (
          !graphic && (
            <fieldset disabled={disabled}>
              <legend>{t("chooseImages")}</legend>
              {project.materials.length < 2 && <p>{t("uploadHint2")}</p>}
              {project.materials.map(({ id, name }) => {
                const checked = selected.includes(id);
                return (
                  <label className="chat-material" key={id}>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!checked && selected.length === 2}
                      onChange={() =>
                        setSelected((current) =>
                          checked
                            ? current.filter((item) => item !== id)
                            : [
                                ...current.filter((item) => names.has(item)),
                                id,
                              ],
                        )
                      }
                    />
                    {name}
                  </label>
                );
              })}
            </fieldset>
          )
        )}
        {base && focus && (
          <p className="muted">{t("selected", { name: focus.name })}</p>
        )}
        <BriefInput value={brief} change={setBrief} disabled={disabled} />
        <details className="effect-catalog">
          <summary>{t("examples")}</summary>
          {(base ? !base.materialIds.length : graphic) && <p>{t("idea")}</p>}
          <ul>
            {matchingEffects("", i18n.language).map((effect) => (
              <li key={effect.kind}>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() =>
                    setBrief((value) => appendEffect(value, effect.label))
                  }
                >
                  {effect.label}
                </button>
                <span>{effect.example}</span>
              </li>
            ))}
          </ul>
        </details>
        <p className="muted">
          {base
            ? base.materialIds.length
              ? t("sendAll")
              : t("sendPlan")
            : graphic
              ? t("sendBrief")
              : t("sendImages")}
        </p>
        {hasUnsavedEdit && <p className="muted">{t("saveFirst")}</p>}
        <button
          className="primary"
          type="submit"
          disabled={
            disabled ||
            hasUnsavedEdit ||
            (!base && !graphic && selected.length !== 2) ||
            !brief.trim()
          }
        >
          {base
            ? t("reviseVideo")
            : project.video
              ? t("newVideo")
              : t("create")}
        </button>
      </form>
      {error && <p role="alert">{errorMessage(error)}</p>}
    </section>
  );
}
